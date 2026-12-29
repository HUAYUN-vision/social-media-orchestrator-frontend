// @vitest-environment node
import type { TelegramClient } from 'teleproto';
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
