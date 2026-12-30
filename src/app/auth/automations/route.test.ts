// @vitest-environment node
import bigInt from 'big-integer';
import { NextRequest } from 'next/server';
import { Api } from 'teleproto';
import { afterEach, expect, it, vi } from 'vitest';

import type * as http from '@/auth/server/http';
import { store } from '@/automation/runtime';

import { POST } from './route';

vi.mock('@/auth/server/http', async (original) => ({
  ...(await original<typeof http>()),
  authenticated: () => ({ id: 'owner', session: 'session' }),
}));
const telegram = vi.hoisted(() => ({
  getEntity: vi.fn(),
  getInputEntity: vi.fn(),
  iterMessages: vi.fn(),
  sendMessage: vi.fn(),
}));
vi.mock('@/auth/server/social', () => ({
  connectedAccount: (owner: string, account: string) => (owner === 'owner' && account === '1' ? telegram : undefined),
  status: () => ({ accounts: [{ telegramId: '1' }] }),
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('checks Telegram before inserting or updating a rule, including paused drafts', async () => {
  vi.stubEnv('AUTH_DB_PATH', ':memory:');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test');
  let ready = false;
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('getMe')) return Response.json({ result: { username: 'testbot' } });
    return ready
      ? Response.json({ ok: true })
      : Response.json({ description: 'Bad Request: chat not found' }, { status: 400 });
  });
  const db = store();
  db.prepare('INSERT INTO users(id,provider,subject,name) VALUES(?,?,?,?)').run('owner', 'google', 'test', 'User');
  const rule = {
    name: 'original',
    account: '1',
    enabled: false,
    trigger: 'message',
    scope: 'all',
    keywords: '',
    whole: false,
    include: [],
    exclude: [],
    time: '09:00',
    zone: 'UTC',
    weekdays: false,
    actions: [{ kind: 'notify', target: '', text: 'Hi' }],
  };
  const save = (id?: string) =>
    POST(
      new NextRequest('https://example.test/auth/automations', {
        method: 'POST',
        body: JSON.stringify({ op: 'save', owner: 'owner', rule, id }),
      }),
    );
  const rejected = await save();
  expect(rejected.status).toBe(422);
  expect(await rejected.json()).toMatchObject({ field: 'actions.0.recipient', status: 'unavailable' });
  const stored = db.prepare('SELECT id,body FROM automations WHERE owner=?');
  expect(stored.get('owner')).toBeUndefined();
  ready = true;
  expect((await save()).ok).toBe(true);
  const original = stored.get('owner')!;
  ready = false;
  rule.name = 'changed';
  expect((await save(String(original.id))).status).toBe(422);
  expect(stored.get('owner')).toEqual(original);
});

it('previews an unsaved filter against incoming history without executing actions or storing runs', async () => {
  vi.stubEnv('AUTH_DB_PATH', ':memory:');
  const db = store();
  const before = db.prepare('SELECT count(*) AS n FROM automation_runs').get();
  const sender = new Api.User({ id: bigInt(7), firstName: 'Alice' });
  const peer = new Api.PeerUser({ userId: sender.id });
  telegram.getEntity.mockResolvedValue(sender);
  telegram.getInputEntity.mockResolvedValue(peer);
  telegram.iterMessages.mockReturnValue(
    ['Цена', 'цена тест', 'Тариф', 'цена', 'Цена'].map((text, index) =>
      Object.assign(
        new Api.Message({ id: 10 - index, date: 110 - index * 2, peerId: peer, message: text, out: index === 3 }),
        { getSender: async () => sender },
      ),
    ),
  );
  const rule = {
    zone: 'UTC',
    account: '1',
    trigger: 'message',
    scope: 'private',
    include: [],
    exclude: [],
    keywords: 'цена, тариф',
    excludeKeywords: 'тест',
    whole: true,
  };
  const request = (account: string) =>
    POST(
      new NextRequest('https://example.test/auth/automations', {
        method: 'POST',
        body: JSON.stringify({
          op: 'history',
          owner: 'owner',
          rule: { ...rule, account },
          source: '7',
          start: 103,
          end: 111,
        }),
      }),
    );
  expect((await request('2')).status).toBe(503);
  expect(telegram.iterMessages).not.toHaveBeenCalled();
  const response = await request('1');
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    scanned: 4,
    matched: 2,
    truncated: false,
    examples: [
      { id: 10, text: 'Цена', values: { 'sender.name': 'Alice', 'message.text': 'Цена' } },
      { id: 8, text: 'Тариф' },
    ],
  });
  expect(telegram.sendMessage).not.toHaveBeenCalled();
  expect(db.prepare('SELECT count(*) AS n FROM automation_runs').get()).toEqual(before);
});
