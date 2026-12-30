import { randomBytes } from 'node:crypto';

import { z } from 'zod';

import { db, digest } from './database';
import { encrypt } from './secret-box';

const scopes = [
  'instagram_business_basic',
  'instagram_business_content_publish',
  'instagram_business_manage_comments',
  'instagram_business_manage_messages',
];
const callback = '/auth/instagram/callback';

export function instagramConfig() {
  const id = process.env.INSTAGRAM_APP_ID;
  const secret = process.env.INSTAGRAM_APP_SECRET;
  const key = Buffer.from(process.env.INSTAGRAM_TOKEN_KEY ?? '', 'base64');
  return id && secret && key.length === 32 ? { id, secret, key } : null;
}

function accounts() {
  const connection = db();
  connection.exec(`CREATE TABLE IF NOT EXISTS instagram_accounts (
    owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, instagram_id TEXT NOT NULL,
    username TEXT NOT NULL, token BLOB NOT NULL, expires INTEGER NOT NULL,
    PRIMARY KEY(owner, instagram_id))`);
  return connection;
}

export function instagramAccounts(owner: string) {
  return accounts()
    .prepare('SELECT instagram_id AS id, username, expires FROM instagram_accounts WHERE owner = ? ORDER BY username')
    .all(owner)
    .map(({ id, username, expires }) => ({ id, username, expired: Number(expires) <= Date.now() }));
}

export function forgetInstagram(owner: string, id: string) {
  accounts().prepare('DELETE FROM instagram_accounts WHERE owner = ? AND instagram_id = ?').run(owner, id);
}

export function authorizeInstagram(session: string, locale: string, origin: string, id: string) {
  const state = randomBytes(32).toString('base64url');
  db().prepare('DELETE FROM links WHERE expires <= ?').run(Date.now());
  db()
    .prepare('INSERT INTO links(state,session_id,provider,expires) VALUES (?,?,?,?)')
    .run(digest(state), session, 'instagram:' + locale, Date.now() + 600000);
  const url = new URL('https://www.instagram.com/oauth/authorize');
  url.search = new URLSearchParams({
    client_id: id,
    redirect_uri: origin + callback,
    response_type: 'code',
    scope: scopes.join(','),
    state,
    force_authentication: '1',
  }).toString();
  return url.href;
}

export function consumeInstagramState(session: string, state: string) {
  const row = db()
    .prepare(
      "DELETE FROM links WHERE state = ? AND session_id = ? AND expires > ? AND provider IN ('instagram:ru','instagram:en') RETURNING provider",
    )
    .get(digest(state), session, Date.now());
  return row ? String(row.provider).slice('instagram:'.length) : null;
}

async function meta(url: URL | string, init?: RequestInit) {
  const response = await fetch(url, {
    ...init,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error('Instagram request failed');
  return response.json();
}

export async function connectInstagram(owner: string, origin: string, code: string) {
  const settings = instagramConfig();
  if (!settings) throw Error('Instagram unavailable');
  const body = new FormData();
  for (const [name, value] of Object.entries({
    client_id: settings.id,
    client_secret: settings.secret,
    grant_type: 'authorization_code',
    redirect_uri: origin + callback,
    code,
  }))
    body.set(name, value);
  const exchange = await meta('https://api.instagram.com/oauth/access_token', { method: 'POST', body });
  const short = z
    .object({ access_token: z.string().min(1), permissions: z.union([z.string(), z.array(z.string())]) })
    .parse(exchange.data?.[0] ?? exchange);
  const granted = typeof short.permissions === 'string' ? short.permissions.split(/[,\s]+/) : short.permissions;
  if (!scopes.every((scope) => granted.includes(scope))) throw Error('Missing permissions');
  const url = new URL('https://graph.instagram.com/access_token');
  url.search = new URLSearchParams({
    grant_type: 'ig_exchange_token',
    client_secret: settings.secret,
    access_token: short.access_token,
  }).toString();
  const token = z
    .object({ access_token: z.string().min(1), expires_in: z.number().int().positive() })
    .parse(await meta(url));
  const profile = z.object({ id: z.string().regex(/^\d+$/), username: z.string().min(1) }).parse(
    await meta('https://graph.instagram.com/me?fields=id,username', {
      headers: { Authorization: 'Bearer ' + token.access_token },
    }),
  );
  accounts()
    .prepare(
      `INSERT INTO instagram_accounts(owner,instagram_id,username,token,expires) VALUES (?,?,?,?,?)
    ON CONFLICT(owner,instagram_id) DO UPDATE SET username=excluded.username,token=excluded.token,expires=excluded.expires`,
    )
    .run(
      owner,
      profile.id,
      profile.username,
      encrypt(token.access_token, settings.key, owner + ':' + profile.id),
      Date.now() + token.expires_in * 1000,
    );
}
