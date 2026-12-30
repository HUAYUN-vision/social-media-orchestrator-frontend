// @vitest-environment node
import { expect, it, vi } from 'vitest';

import { activeSession, signIn } from './accounts';
import { db } from './database';
import {
  authorizeInstagram,
  consumeInstagramState,
  connectInstagram,
  forgetInstagram,
  instagramAccounts,
} from './instagram';
import { decrypt } from './secret-box';

it('binds the single-use callback to its session and stores the long-lived grant for its owner', async () => {
  vi.stubEnv('AUTH_DB_PATH', ':memory:');
  vi.stubEnv('INSTAGRAM_APP_ID', 'test');
  vi.stubEnv('INSTAGRAM_APP_SECRET', 'secret');
  const key = Buffer.alloc(32, 1);
  vi.stubEnv('INSTAGRAM_TOKEN_KEY', key.toString('base64'));
  const login = signIn('google', 'ig-test', 'Test');
  if (!('token' in login)) throw Error();
  const session = activeSession(login.token, login.id)!;
  const origin = 'https://app.example';
  const url = new URL(authorizeInstagram(session, 'en', origin, 'test'));
  expect(url.searchParams.get('redirect_uri')).toBe(origin + '/auth/instagram/callback');
  const state = url.searchParams.get('state')!;
  expect(consumeInstagramState('other', state)).toBeNull();
  expect(consumeInstagramState(session, state)).toBe('en');
  expect(consumeInstagramState(session, state)).toBeNull();
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  try {
    fetcher.mockResolvedValueOnce(
      Response.json({ access_token: 'partial', permissions: ['instagram_business_basic'] }),
    );
    await expect(connectInstagram(login.id, origin, 'code')).rejects.toThrow('Missing permissions');
    expect(instagramAccounts(login.id)).toEqual([]);
    fetcher
      .mockResolvedValueOnce(
        Response.json({ data: [{ access_token: 'short', permissions: url.searchParams.get('scope') }] }),
      )
      .mockResolvedValueOnce(Response.json({ access_token: 'long-lived', expires_in: 3600 }))
      .mockResolvedValueOnce(Response.json({ id: '42', username: 'creator' }));
    await connectInstagram(login.id, origin, 'code');
    forgetInstagram('other', '42');
    expect(instagramAccounts(login.id)).toEqual([{ id: '42', username: 'creator', expired: false }]);
    const row = db().prepare('SELECT token FROM instagram_accounts WHERE owner = ?').get(login.id)!;
    expect(decrypt(Buffer.from(row.token as Uint8Array), key, login.id + ':42')).toBe('long-lived');
    forgetInstagram(login.id, '42');
    expect(instagramAccounts(login.id)).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
