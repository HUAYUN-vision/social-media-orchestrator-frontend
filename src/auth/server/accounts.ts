import { randomBytes, randomUUID } from 'node:crypto';

import type { Account, DeviceSession, Provider, User } from '../model';
import { db, digest, sessionSeconds, transaction } from './database';
import { asks, checkCode, hasFactor, promptsFor } from './factors';

export { sessionSeconds };

function issueSession(id: string, provider: Provider, device: string | null) {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  db().prepare('DELETE FROM sessions WHERE expires <= ?').run(now);
  db()
    .prepare('INSERT INTO sessions (id, digest, user_id, provider, device, seen, expires) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(randomBytes(16).toString('hex'), digest(token), id, provider, device, now, now + sessionSeconds * 1000);
  return { id, token };
}

export function signIn(provider: Provider, subject: string, name: string, device: string | null = null) {
  return transaction(() => {
    const identity = db()
      .prepare('SELECT user_id FROM identities WHERE provider = ? AND subject = ?')
      .get(provider, subject);
    const id = identity ? String(identity.user_id) : randomUUID();
    if (!identity) {
      db()
        .prepare('INSERT INTO users (id, provider, subject, name) VALUES (?, ?, ?, ?)')
        .run(id, provider, subject, name);
      db().prepare('INSERT INTO identities VALUES (?, ?, ?)').run(provider, subject, id);
    }
    if (!hasFactor(id)) {
      if (identity) db().prepare('UPDATE users SET name = ? WHERE id = ? AND provider = ?').run(name, id, provider);
      return issueSession(id, provider, device);
    }
    if (!asks(id, 'login')) return issueSession(id, provider, device);
    const challenge = randomBytes(32).toString('base64url');
    db().prepare('DELETE FROM challenges WHERE expires <= ?').run(Date.now());
    db()
      .prepare('INSERT INTO challenges VALUES (?, ?, ?, ?)')
      .run(digest(challenge), id, provider, Date.now() + 300000);
    return { id, challenge };
  });
}

export function verifyLogin(challenge: string, code: string, device: string | null) {
  return transaction(() => {
    const row = db()
      .prepare('SELECT * FROM challenges WHERE digest = ? AND expires > ?')
      .get(digest(challenge), Date.now());
    if (!row || typeof row.user_id !== 'string' || !hasFactor(row.user_id)) return { error: 'expired' };
    const error = checkCode(row.user_id, code, { recovery: true });
    if (error) return { error };
    db().prepare('DELETE FROM challenges WHERE digest = ?').run(digest(challenge));
    return issueSession(row.user_id, row.provider as Provider, device);
  });
}

export function currentUser(token?: string, cachedPhoto: string | null = null): User | null {
  if (!token) return null;
  const hash = digest(token);
  const user = db()
    .prepare(
      `
    SELECT u.id, s.provider, coalesce(u.display_name, u.name) AS name, p.version AS photo, s.seen,
      CASE WHEN p.version IS NOT ? THEN p.image END AS image
    FROM users u JOIN sessions s ON u.id = s.user_id LEFT JOIN photos p ON u.id = p.user_id
    WHERE s.digest = ? AND s.expires > ?
  `,
    )
    .get(cachedPhoto, hash, Date.now());
  if (!user) return null;
  if (Number(user.seen) < Date.now() - 60000) {
    db().prepare('UPDATE sessions SET seen = ? WHERE digest = ?').run(Date.now(), hash);
  }
  return {
    id: String(user.id),
    provider: user.provider as Provider,
    name: String(user.name),
    ...(user.photo && { photo: String(user.photo) }),
    ...(user.image instanceof Uint8Array && {
      photoData: 'data:image/webp;base64,' + Buffer.from(user.image).toString('base64'),
    }),
  };
}

export function activeSession(token: string, userId: string, detectDevice?: () => string | null) {
  const row = db()
    .prepare('SELECT id, device FROM sessions WHERE digest = ? AND user_id = ? AND expires > ?')
    .get(digest(token), userId, Date.now());
  if (typeof row?.id !== 'string') return null;
  if (row.device === null && detectDevice) {
    const device = detectDevice();
    if (device) db().prepare('UPDATE sessions SET device = ? WHERE id = ? AND device IS NULL').run(device, row.id);
  }
  return row.id;
}

export function account(id: string, session: string): Account {
  const sessions = db()
    .prepare(
      `SELECT id, provider, device, seen, expires - ? AS created FROM sessions
    WHERE user_id = ? AND expires > ? ORDER BY id = ? DESC, seen DESC`,
    )
    .all(sessionSeconds * 1000, id, Date.now(), session);
  return {
    linked: db()
      .prepare('SELECT provider FROM identities WHERE user_id = ?')
      .all(id)
      .map((row) => row.provider as Provider),
    protected: hasFactor(id),
    prompts: promptsFor(id),
    sessions: sessions.map((row) => ({ ...row, current: row.id === session }) as DeviceSession),
  };
}

export function finishLink(token: string, userId: string, state: string, provider: Provider, subject: string) {
  return transaction(() => {
    const ticket = db()
      .prepare('DELETE FROM links WHERE state = ? AND provider = ? AND expires > ? RETURNING session_id')
      .get(state, provider, Date.now());
    if (!ticket || ticket.session_id !== activeSession(token, userId)) return 'failed';
    const result = db()
      .prepare('INSERT INTO identities VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
      .run(provider, subject, userId);
    return result.changes ? 'linked' : 'conflict';
  });
}

export function revoke(token?: string) {
  if (token) db().prepare('DELETE FROM sessions WHERE digest = ?').run(digest(token));
}
