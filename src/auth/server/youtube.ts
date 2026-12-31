import { randomBytes } from 'node:crypto';

import { z } from 'zod';

import { credentials } from './config';
import { db, digest } from './database';
import { encrypt } from './secret-box';

const scope = 'https://www.googleapis.com/auth/youtube.readonly';
const callback = '/auth/youtube/callback';

export function youtubeConfig() {
  const client = credentials('google');
  const key = Buffer.from(process.env.YOUTUBE_TOKEN_KEY ?? '', 'base64');
  return client && key.length === 32 ? { ...client, key } : null;
}

function accounts() {
  const connection = db();
  connection.exec(`CREATE TABLE IF NOT EXISTS youtube_accounts (
    owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, youtube_id TEXT NOT NULL,
    username TEXT NOT NULL, refresh_token BLOB NOT NULL,
    PRIMARY KEY(owner, youtube_id))`);
  return connection;
}

export function youtubeAccounts(owner: string) {
  return accounts()
    .prepare('SELECT youtube_id AS id, username FROM youtube_accounts WHERE owner = ? ORDER BY username')
    .all(owner);
}

export function forgetYouTube(owner: string, id: string) {
  accounts().prepare('DELETE FROM youtube_accounts WHERE owner = ? AND youtube_id = ?').run(owner, id);
}

export function authorizeYouTube(session: string, locale: string, origin: string, id: string) {
  const state = randomBytes(32).toString('base64url');
  db().prepare('DELETE FROM links WHERE expires <= ?').run(Date.now());
  db()
    .prepare('INSERT INTO links(state,session_id,provider,expires) VALUES (?,?,?,?)')
    .run(digest(state), session, 'youtube:' + locale, Date.now() + 600000);
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: id,
    redirect_uri: origin + callback,
    response_type: 'code',
    scope,
    access_type: 'offline',
    prompt: 'select_account consent',
    state,
  }).toString();
  return url.href;
}

export function consumeYouTubeState(session: string, state: string) {
  const row = db()
    .prepare(
      "DELETE FROM links WHERE state = ? AND session_id = ? AND expires > ? AND provider IN ('youtube:ru','youtube:en') RETURNING provider",
    )
    .get(digest(state), session, Date.now());
  return row ? String(row.provider).slice('youtube:'.length) : null;
}

async function google(url: URL | string, init?: RequestInit) {
  const response = await fetch(url, {
    ...init,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error('YouTube request failed');
  return response.json();
}

export async function connectYouTube(owner: string, origin: string, code: string) {
  const config = youtubeConfig();
  if (!config) throw Error('YouTube unavailable');
  const token = z
    .object({
      access_token: z.string().min(1),
      refresh_token: z.string().min(1),
      scope: z.string(),
    })
    .parse(
      await google('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({
          code,
          client_id: config.id,
          client_secret: config.secret,
          redirect_uri: origin + callback,
          grant_type: 'authorization_code',
        }),
      }),
    );
  if (!token.scope.split(' ').includes(scope)) throw Error('Missing permission');
  const channels = z
    .object({
      items: z.array(z.object({ id: z.string().min(1), snippet: z.object({ title: z.string().min(1) }) })),
    })
    .parse(
      await google('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
        headers: { Authorization: 'Bearer ' + token.access_token },
      }),
    );
  const channel = channels.items[0];
  if (!channel) throw Error('No YouTube channel');
  accounts()
    .prepare(
      `INSERT INTO youtube_accounts(owner,youtube_id,username,refresh_token) VALUES (?,?,?,?)
    ON CONFLICT(owner,youtube_id) DO UPDATE SET username=excluded.username,refresh_token=excluded.refresh_token`,
    )
    .run(owner, channel.id, channel.snippet.title, encrypt(token.refresh_token, config.key, owner + ':' + channel.id));
}
