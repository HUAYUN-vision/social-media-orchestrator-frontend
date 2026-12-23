import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

import { Secret, TOTP } from 'otpauth';

import { promptPoints, type PromptPoint } from '../model';
import { databasePath, db, digest } from './database';

const promptColumns = {
  login: 'ask_login',
  revoke: 'ask_revoke',
  policy: 'ask_policy',
  methods: 'ask_methods',
} as const;

let localKey: Buffer | undefined;

function encryptionKey() {
  const configured = process.env.AUTH_TOTP_KEY;
  if (configured) {
    const key = Buffer.from(configured, 'base64');
    if (key.length !== 32) throw new Error('Invalid AUTH_TOTP_KEY');
    return key;
  }
  if (localKey) return localKey;
  if (databasePath() === ':memory:') return (localKey = randomBytes(32));
  const file = databasePath() + '.key';
  try {
    writeFileSync(file, randomBytes(32), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  localKey = readFileSync(file);
  return localKey;
}

function encrypt(id: string, secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(id));
  const data = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]);
}

function decrypt(id: string, data: Uint8Array) {
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), data.subarray(0, 12));
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString();
}

export function hasFactor(id: string) {
  return !!db().prepare('SELECT 1 FROM factors WHERE user_id = ? AND pending_session IS NULL').get(id);
}

export function promptsFor(id: string): PromptPoint[] {
  const row = db()
    .prepare(
      `SELECT ask_login, ask_revoke, ask_policy, ask_methods FROM factors
      WHERE user_id = ? AND pending_session IS NULL`,
    )
    .get(id);
  if (!row) return [];
  return promptPoints.filter((point) => Number(row[promptColumns[point]]) === 1);
}

export function asks(id: string, point: PromptPoint) {
  return promptsFor(id).includes(point);
}

export function setPrompt(id: string, point: PromptPoint, enabled: boolean) {
  const value = enabled ? 1 : 0;
  const statement = {
    login: 'UPDATE factors SET ask_login = ? WHERE user_id = ? AND pending_session IS NULL',
    revoke: 'UPDATE factors SET ask_revoke = ? WHERE user_id = ? AND pending_session IS NULL',
    policy: 'UPDATE factors SET ask_policy = ? WHERE user_id = ? AND pending_session IS NULL',
    methods: 'UPDATE factors SET ask_methods = ? WHERE user_id = ? AND pending_session IS NULL',
  }[point];
  return db().prepare(statement).run(value, id).changes === 1;
}

export function prepareFactor(id: string, session: string) {
  if (hasFactor(id)) return null;
  const totp = new TOTP({
    issuer: 'Social Media Orchestrator',
    label: id.slice(0, 8),
    secret: new Secret({ size: 20 }),
  });
  const secret = totp.secret.base32;
  db()
    .prepare(
      `INSERT INTO factors(user_id, secret, pending_session, expires) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET secret = excluded.secret, pending_session = excluded.pending_session,
      expires = excluded.expires`,
    )
    .run(id, encrypt(id, secret), session, Date.now() + 600000);
  return { secret, uri: totp.toString() };
}

// Вызывается внутри той же транзакции, что и защищаемое действие.
// Ошибки проверки возвращаем значением, чтобы счётчик попыток сохранился.
export function checkCode(id: string, code: string, options: { setup?: string; recovery?: boolean } = {}) {
  const row = db().prepare('SELECT * FROM factors WHERE user_id = ?').get(id);
  const now = Date.now();
  if (options.setup) {
    if (row?.pending_session !== options.setup || Number(row.expires) <= now) return 'expired';
  } else if (!row || row.pending_session) {
    return null;
  }
  if (Number(row.retry_at) > now) return 'limited';
  const recovered =
    options.recovery &&
    code.length === 16 &&
    db().prepare('DELETE FROM recovery WHERE user_id = ? AND digest = ?').run(id, digest(code.toLowerCase()))
      .changes === 1;
  if (recovered) {
    db().prepare('UPDATE factors SET failures = 0, retry_at = 0 WHERE user_id = ?').run(id);
    return null;
  }
  const totp = new TOTP({ secret: decrypt(id, row.secret as Uint8Array) });
  const delta = totp.validate({ token: code, timestamp: now, window: 1 });
  const step = Math.floor(now / 30000) + (delta ?? 0);
  if (delta === null || step <= Number(row.last_step)) {
    const limited = Number(row.failures) >= 4;
    db()
      .prepare('UPDATE factors SET failures = ?, retry_at = ? WHERE user_id = ?')
      .run(limited ? 0 : Number(row.failures) + 1, limited ? now + 300000 : 0, id);
    return limited ? 'limited' : 'invalid';
  }
  db().prepare('UPDATE factors SET failures = 0, retry_at = 0, last_step = ? WHERE user_id = ?').run(step, id);
  return null;
}

export function enableFactor(id: string) {
  db().prepare('UPDATE factors SET pending_session = NULL, expires = NULL WHERE user_id = ?').run(id);
  db().prepare('DELETE FROM links WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ?)').run(id);
  const codes = Array.from({ length: 8 }, () => randomBytes(8).toString('hex'));
  const insert = db().prepare('INSERT INTO recovery VALUES (?, ?)');
  for (const code of codes) insert.run(id, digest(code));
  return codes;
}
