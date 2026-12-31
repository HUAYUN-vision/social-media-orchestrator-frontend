// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { activeSession, signIn } from './accounts';
import { db } from './database';
import { decrypt } from './secret-box';
import { authorizeYouTube, connectYouTube, consumeYouTubeState, forgetYouTube, youtubeAccounts } from './youtube';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('links the selected channel to the session owner and keeps its offline credential private', async () => {
  vi.stubEnv('AUTH_DB_PATH', ':memory:');
  vi.stubEnv('GOOGLE_CLIENT_ID', 'client');
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'secret');
  const key = Buffer.alloc(32, 7);
  vi.stubEnv('YOUTUBE_TOKEN_KEY', key.toString('base64'));
  const login = signIn('google', 'yt-test', 'Owner');
  if (!('token' in login)) throw Error();
  const session = activeSession(login.token, login.id)!;
  const origin = 'https://app.example';
  const url = new URL(authorizeYouTube(session, 'ru', origin, 'client'));
  expect(url.searchParams.get('redirect_uri')).toBe(origin + '/auth/youtube/callback');
  expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/youtube.force-ssl');
  const state = url.searchParams.get('state')!;
  expect(consumeYouTubeState('other', state)).toBeNull();
  expect(consumeYouTubeState(session, state)).toBe('ru');
  expect(consumeYouTubeState(session, state)).toBeNull();

  const token = { access_token: 'short', refresh_token: 'offline', scope: url.searchParams.get('scope') };
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  fetcher.mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(Response.json({ items: [] }));
  await expect(connectYouTube(login.id, origin, 'code')).rejects.toThrow();
  expect(youtubeAccounts(login.id)).toEqual([]);
  fetcher
    .mockResolvedValueOnce(Response.json(token))
    .mockResolvedValueOnce(Response.json({ items: [{ id: 'channel', snippet: { title: 'Creator' } }] }));
  await connectYouTube(login.id, origin, 'code');
  forgetYouTube('other', 'channel');
  expect(youtubeAccounts(login.id)).toEqual([{ id: 'channel', username: 'Creator', needsConsent: false }]);
  fetcher.mockResolvedValueOnce(Response.json({ ...token, scope: 'https://www.googleapis.com/auth/youtube.readonly' }));
  await expect(connectYouTube(login.id, origin, 'code')).rejects.toThrow('Missing permission');
  db().prepare("UPDATE youtube_accounts SET granted_scope='' WHERE owner=?").run(login.id);
  expect(youtubeAccounts(login.id)[0]?.needsConsent).toBe(true);
  const row = db().prepare('SELECT refresh_token FROM youtube_accounts WHERE owner = ?').get(login.id)!;
  expect(decrypt(Buffer.from(row.refresh_token as Uint8Array), key, login.id + ':channel')).toBe('offline');
  forgetYouTube(login.id, 'channel');
  expect(youtubeAccounts(login.id)).toEqual([]);
});
