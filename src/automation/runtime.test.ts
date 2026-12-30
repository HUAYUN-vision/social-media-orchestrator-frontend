// @vitest-environment node
import bigInt from 'big-integer';
import { Api, type TelegramClient, utils } from 'teleproto';
import type { NewMessageEvent } from 'teleproto/events/NewMessage';
import { expect, it, vi } from 'vitest';

import type { Rule } from './model';
import { attachAutomations, store } from './runtime';

it('executes each action once on concurrent updates and schedule ticks', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-05T09:00:00Z'));
  vi.stubEnv('AUTH_DB_PATH', ':memory:');
  try {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test');
    const bot = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', bot);
    const db = store();
    db.prepare('INSERT INTO users(id,provider,subject,name) VALUES(?,?,?,?)').run('owner', 'google', 'test', 'User');
    const rule: Rule = {
      name: 'test',
      enabled: true,
      account: '1',
      trigger: 'message',
      scope: 'selected',
      include: ['-2'],
      exclude: [],
      keywords: 'hi',
      whole: true,
      time: '09:00',
      zone: 'UTC',
      weekdays: true,
      actions: [
        { kind: 'reply', text: '[message.text]', target: '' },
        { kind: 'notify', text: 'chosen', target: '', recipient: '42' },
        { kind: 'notify', text: 'legacy', target: '99' },
      ],
    };
    const insert = db.prepare('INSERT INTO automations VALUES(?,?,?,?)');
    insert.run('event', 'owner', '1', JSON.stringify(rule));
    insert.run(
      'scheduled',
      'owner',
      '1',
      JSON.stringify({ ...rule, trigger: 'schedule', actions: [{ kind: 'send', text: '[date()]', target: '-2' }] }),
    );
    const addEventHandler = vi.fn(),
      sendMessage = vi.fn();
    attachAutomations(
      'owner',
      '1',
      {
        connected: true,
        addEventHandler,
        sendMessage,
        getInputEntity: vi.fn().mockResolvedValue('peer'),
      } as unknown as TelegramClient,
      () => true,
    );
    const listener = addEventHandler.mock.calls[0]![0] as (e: NewMessageEvent) => Promise<void>;
    const reply = vi.fn();
    const event = {
      chatId: -2,
      getChat: async () => undefined,
      message: { id: 5, date: 1, message: 'Hi!', getSender: async () => undefined },
      reply,
    } as unknown as NewMessageEvent;
    await Promise.all([listener(event), listener(event)]);
    await vi.advanceTimersByTimeAsync(20000);
    expect(reply).toHaveBeenCalledExactlyOnceWith({ message: 'Hi!', parseMode: false });
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith('peer', { message: '2026-01-05', parseMode: false });
    expect(bot.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([
      { chat_id: '42', text: 'chosen' },
      { chat_id: '1', text: 'legacy' },
    ]);
    expect(db.prepare("SELECT count(*) AS n FROM automation_runs WHERE status='ok'").get()?.n).toBe(4);
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

it('waits from the newest DM, repeats and stops on a personal reaction or reply', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  vi.stubEnv('AUTH_DB_PATH', ':memory:');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', '123:token');
  const bot = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal('fetch', bot);
  try {
    const db = store();
    db.prepare('INSERT INTO users(id,provider,subject,name) VALUES(?,?,?,?)').run('dm-owner', 'google', 'dm', 'User');
    const rule: Rule = {
      name: 'remind',
      account: '9',
      enabled: true,
      trigger: 'reminder',
      scope: 'private',
      include: [],
      exclude: [],
      keywords: '',
      whole: false,
      time: '09:00',
      zone: 'UTC',
      weekdays: false,
      delayMinutes: 1,
      repeatMinutes: 2,
      actions: [{ kind: 'notify', target: '', text: '[message.id]' }],
    };
    db.prepare('INSERT INTO automations VALUES(?,?,?,?)').run('dm-rule', 'dm-owner', '9', JSON.stringify(rule));
    const addEventHandler = vi.fn();
    const message = {
      id: 1,
      date: 0,
      out: false,
      reactions: { results: [{} as { chosenOrder?: number }] },
      getChat: async () => undefined,
      getSender: async () => undefined,
    };
    const getMessages = vi.fn(async () => [message]);
    attachAutomations(
      'dm-owner',
      '9',
      { connected: true, addEventHandler, getInputEntity: async () => 1, getMessages } as unknown as TelegramClient,
      () => true,
    );
    const incoming = addEventHandler.mock.calls[1]![0];
    const receive = () => incoming({ chatId: 10, isPrivate: true, message });
    await receive();
    await vi.advanceTimersByTimeAsync(30000);
    Object.assign(message, { id: 2, date: 30 });
    await receive();
    await vi.advanceTimersByTimeAsync(50000);
    expect(bot).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10000);
    expect(bot).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120000);
    expect(bot).toHaveBeenCalledTimes(2);
    message.reactions.results = [{ chosenOrder: 0 }];
    await vi.advanceTimersByTimeAsync(120000);
    expect(bot).toHaveBeenCalledTimes(2);
    expect(db.prepare('SELECT * FROM reminder_waits WHERE rule=?').get('dm-rule')).toBeUndefined();
    Object.assign(message, { id: 3, date: 330, reactions: { results: [] } });
    await receive();
    Object.assign(message, { id: 4, out: true });
    await vi.advanceTimersByTimeAsync(60000);
    expect(bot).toHaveBeenCalledTimes(2);
    expect(db.prepare('SELECT * FROM reminder_waits WHERE rule=?').get('dm-rule')).toBeUndefined();
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

it('tracks comments separately under the selected channel and closes only the answered comment', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  vi.stubEnv('AUTH_DB_PATH', ':memory:');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', '123:token');
  const bot = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal('fetch', bot);
  try {
    const db = store();
    db.prepare('INSERT INTO users(id,provider,subject,name) VALUES(?,?,?,?)').run(
      'channel-owner',
      'google',
      'comments',
      'User',
    );
    const channel = new Api.PeerChannel({ channelId: bigInt(42) });
    const group = new Api.PeerChannel({ channelId: bigInt(12) });
    const chat = utils.getPeerId(group);
    const rule: Rule = {
      name: 'comments',
      account: '99',
      enabled: true,
      trigger: 'reminder',
      scope: 'selected',
      include: [utils.getPeerId(channel)],
      exclude: [],
      keywords: '',
      whole: false,
      time: '09:00',
      zone: 'UTC',
      weekdays: false,
      delayMinutes: 1,
      repeatMinutes: 2,
      actions: [{ kind: 'notify', target: '', text: '[message.id]' }],
    };
    db.prepare('INSERT INTO automations VALUES(?,?,?,?)').run('comments', 'channel-owner', '99', JSON.stringify(rule));
    const addEventHandler = vi.fn();
    const getMessages = vi.fn(async (_peer, { ids: [id] }) =>
      id < 10
        ? [{ fromId: id === 1 ? channel : group, fwdFrom: { channelPost: 100 } }]
        : [{ id, getChat: async () => undefined, getSender: async () => undefined }],
    );
    attachAutomations(
      'channel-owner',
      '99',
      {
        connected: true,
        addEventHandler,
        getInputEntity: async () => group,
        getMessages,
        iterMessages: () => [{ id: 20, out: true, replyToMsgId: 11 }],
      } as unknown as TelegramClient,
      () => true,
    );
    const incoming = addEventHandler.mock.calls[1]![0];
    for (const [id, root] of [
      [11, 1],
      [12, 1],
      [13, 2],
    ] as const) {
      await incoming({
        chatId: chat,
        isPrivate: false,
        message: { id, peerId: group, date: 0, replyTo: new Api.MessageReplyHeader({ replyToMsgId: root }) },
      });
    }
    await vi.advanceTimersByTimeAsync(60000);
    expect(bot).toHaveBeenCalledTimes(1);
    expect(JSON.parse(bot.mock.calls[0]![1].body).text).toBe('12');
    const reaction = addEventHandler.mock.calls[3]![0];
    reaction({ peer: group, msgId: 12, reactions: { results: [{ chosenOrder: 0 }] } });
    await vi.advanceTimersByTimeAsync(120000);
    expect(bot).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});
