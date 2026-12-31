import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const sessionSeconds = 30 * 24 * 60 * 60;
export const databasePath = () => process.env.AUTH_DB_PATH || 'data/auth.sqlite';

let database: DatabaseSync | undefined;

export function db() {
  if (database) return database;
  const path = databasePath();
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const connection = new DatabaseSync(path);
  try {
    connection.exec(`
      PRAGMA busy_timeout = 3000;
      PRAGMA journal_mode = WAL;
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, provider TEXT NOT NULL, subject TEXT NOT NULL, name TEXT NOT NULL,
        UNIQUE(provider, subject)
      );
      CREATE TABLE IF NOT EXISTS sessions (
        digest TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
    `);
    if (connection.prepare('PRAGMA user_version').get()?.user_version === 0) {
      connection.exec(`
        ALTER TABLE users ADD COLUMN display_name TEXT;
        CREATE TABLE photos (
          user_id TEXT PRIMARY KEY REFERENCES users(id), version TEXT NOT NULL, image BLOB NOT NULL
        );
        CREATE TABLE identities (
          provider TEXT NOT NULL, subject TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id),
          PRIMARY KEY(provider, subject), UNIQUE(user_id, provider)
        );
        INSERT INTO identities SELECT provider, subject, id FROM users;
        ALTER TABLE sessions ADD COLUMN id TEXT;
        ALTER TABLE sessions ADD COLUMN provider TEXT;
        ALTER TABLE sessions ADD COLUMN device TEXT;
        ALTER TABLE sessions ADD COLUMN seen INTEGER;
        UPDATE sessions SET id = lower(hex(randomblob(16))), seen = expires - ${sessionSeconds * 1000},
          provider = (SELECT provider FROM users WHERE users.id = sessions.user_id);
        CREATE UNIQUE INDEX session_id ON sessions(id);
        CREATE INDEX user_sessions ON sessions(user_id);
        CREATE TABLE factors (
          user_id TEXT PRIMARY KEY REFERENCES users(id), secret BLOB NOT NULL,
          pending_session TEXT, expires INTEGER, last_step INTEGER,
          failures INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0,
          ask_login INTEGER NOT NULL DEFAULT 1, ask_revoke INTEGER NOT NULL DEFAULT 1,
          ask_policy INTEGER NOT NULL DEFAULT 1, ask_methods INTEGER NOT NULL DEFAULT 1
        );
        CREATE TABLE recovery (
          user_id TEXT NOT NULL REFERENCES factors(user_id) ON DELETE CASCADE,
          digest TEXT NOT NULL, PRIMARY KEY(user_id, digest)
        );
        CREATE TABLE challenges (
          digest TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES factors(user_id) ON DELETE CASCADE,
          provider TEXT NOT NULL, expires INTEGER NOT NULL
        );
        CREATE TABLE links (
          state TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
          provider TEXT NOT NULL, expires INTEGER NOT NULL
        );
        PRAGMA user_version = 2;
      `);
    }
    if (Number(connection.prepare('PRAGMA user_version').get()?.user_version) === 1) {
      connection.exec(`
        ALTER TABLE factors ADD COLUMN ask_login INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE factors ADD COLUMN ask_revoke INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE factors ADD COLUMN ask_policy INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE factors ADD COLUMN ask_methods INTEGER NOT NULL DEFAULT 1;
        PRAGMA user_version = 2;
      `);
    }
    if (connection.prepare('PRAGMA user_version').get()?.user_version === 2) {
      connection.exec(`
        ALTER TABLE factors ADD COLUMN ask_social_accounts INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE factors ADD COLUMN ask_create_rule INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE factors ADD COLUMN ask_edit_rule INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE factors ADD COLUMN ask_delete_rule INTEGER NOT NULL DEFAULT 1;
        PRAGMA user_version = 3;
      `);
    }
    if (Number(connection.prepare('PRAGMA user_version').get()?.user_version) === 3) {
      connection.exec(`
        CREATE TABLE IF NOT EXISTS youtube_accounts (
          owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, youtube_id TEXT NOT NULL,
          username TEXT NOT NULL, refresh_token BLOB NOT NULL, PRIMARY KEY(owner, youtube_id)
        );
        ALTER TABLE youtube_accounts ADD COLUMN granted_scope TEXT NOT NULL DEFAULT '';
        PRAGMA user_version = 4;
      `);
    }
    connection.exec('COMMIT');
    database = connection;
    return connection;
  } catch (error) {
    connection.close();
    throw error;
  }
}

export function transaction<T>(work: () => T): T {
  const database = db();
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

export function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
