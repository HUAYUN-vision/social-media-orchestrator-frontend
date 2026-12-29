// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, expect, it, vi } from 'vitest';

import type * as http from '@/auth/server/http';
import { store } from '@/automation/runtime';

import { POST } from './route';

vi.mock('@/auth/server/http', async (original) => ({
  ...(await original<typeof http>()),
  authenticated: () => ({ id: 'owner', session: 'session' }),
}));
vi.mock('@/auth/server/social', () => ({
  connectedAccount: () => ({}),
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
