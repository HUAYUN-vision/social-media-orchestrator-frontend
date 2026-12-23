import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { type ErrorEvent, normalizeErrorEvent } from './error-event';

// Журнал лежит отдельно от auth.sqlite, чтобы сессии и коды не оказались в одном файле с текстами ошибок.
// Локально бэкенд пишет в этот же файл, если репозитории лежат рядом.
export const errorDatabasePath = () => process.env.ERROR_DB_PATH || 'data/errors.sqlite';

export const errorLogLimits = {
  maxRows: 2000,
  maxAgeMs: 14 * 24 * 60 * 60 * 1000,
  dedupeMs: 2 * 60 * 1000,
};

const REPEAT_MS = 2000;

let database: DatabaseSync | undefined;
let openedPath: string | undefined;

export type StoredErrorEvent = ErrorEvent & { id: number; createdAt: number };

export function closeErrorLog(): void {
  database?.close();
  database = undefined;
  openedPath = undefined;
}

export function recordError(event: ErrorEvent): void {
  try {
    write(normalizeErrorEvent(event));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(JSON.stringify({ message: 'error log write failed', detail: detail.slice(0, 300) }));
  }
}

export function listErrorEvents(): StoredErrorEvent[] {
  const rows = open()
    .prepare(
      `SELECT id, created_at, source, runtime, origin, name, message, stack, digest, component,
              function_name, method, path, route_path, route_type, status_code, input_json, user_id
       FROM error_events ORDER BY id`,
    )
    .all() as Record<string, string | number | bigint | null>[];
  return rows.map(storedEvent);
}

function open(): DatabaseSync {
  const path = errorDatabasePath();
  if (database && openedPath === path) return database;
  closeErrorLog();
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const connection = new DatabaseSync(path);
  connection.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS error_events (
      id INTEGER PRIMARY KEY,
      created_at INTEGER NOT NULL,
      source TEXT NOT NULL,
      runtime TEXT NOT NULL,
      origin TEXT NOT NULL,
      name TEXT,
      message TEXT NOT NULL,
      stack TEXT,
      digest TEXT,
      component TEXT,
      function_name TEXT,
      method TEXT,
      path TEXT,
      route_path TEXT,
      route_type TEXT,
      status_code INTEGER,
      input_json TEXT,
      user_id TEXT
    );
    CREATE INDEX IF NOT EXISTS error_events_created ON error_events(created_at);
    CREATE INDEX IF NOT EXISTS error_events_digest ON error_events(digest);
  `);
  database = connection;
  openedPath = path;
  return connection;
}

function write(event: ErrorEvent): void {
  const db = open();
  const now = Date.now();
  const inputJson = jsonInput(event.input);
  db.exec('BEGIN IMMEDIATE');
  try {
    const merged = event.digest ? mergeDigest(db, event, inputJson, now) : skipRepeat(db, event, now);
    if (!merged) {
      db.prepare(
        `INSERT INTO error_events (
           created_at, source, runtime, origin, name, message, stack, digest, component, function_name,
           method, path, route_path, route_type, status_code, input_json, user_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        now,
        event.source,
        event.runtime,
        event.origin,
        event.name ?? null,
        event.message,
        event.stack ?? null,
        event.digest ?? null,
        event.component ?? null,
        event.functionName ?? null,
        event.method ?? null,
        event.path ?? null,
        event.routePath ?? null,
        event.routeType ?? null,
        event.statusCode ?? null,
        inputJson,
        event.userId ?? null,
      );
      db.prepare('DELETE FROM error_events WHERE created_at < ?').run(now - errorLogLimits.maxAgeMs);
      db.prepare('DELETE FROM error_events WHERE id NOT IN (SELECT id FROM error_events ORDER BY id DESC LIMIT ?)').run(
        errorLogLimits.maxRows,
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Откатывать нечего, если транзакция не открылась.
    }
    throw error;
  }
}

function mergeDigest(db: DatabaseSync, event: ErrorEvent, inputJson: string | null, now: number): boolean {
  const existing = db
    .prepare('SELECT id FROM error_events WHERE digest = ? AND created_at > ? ORDER BY id DESC LIMIT 1')
    .get(event.digest ?? '', now - errorLogLimits.dedupeMs) as { id: number } | undefined;
  if (!existing) return false;
  db.prepare(
    `UPDATE error_events SET
       stack = COALESCE(stack, ?), component = COALESCE(component, ?), function_name = COALESCE(function_name, ?),
       method = COALESCE(method, ?), path = COALESCE(path, ?), route_path = COALESCE(route_path, ?),
       route_type = COALESCE(route_type, ?), status_code = COALESCE(status_code, ?),
       input_json = COALESCE(input_json, ?), name = COALESCE(name, ?), user_id = COALESCE(user_id, ?)
     WHERE id = ?`,
  ).run(
    event.stack ?? null,
    event.component ?? null,
    event.functionName ?? null,
    event.method ?? null,
    event.path ?? null,
    event.routePath ?? null,
    event.routeType ?? null,
    event.statusCode ?? null,
    inputJson,
    event.name ?? null,
    event.userId ?? null,
    existing.id,
  );
  return true;
}

function skipRepeat(db: DatabaseSync, event: ErrorEvent, now: number): boolean {
  const recent = db
    .prepare(
      `SELECT id FROM error_events
       WHERE message = ? AND ifnull(path, '') = ? AND ifnull(function_name, '') = ? AND created_at > ?
       LIMIT 1`,
    )
    .get(event.message, event.path ?? '', event.functionName ?? '', now - REPEAT_MS) as { id: number } | undefined;
  return recent !== undefined;
}

function jsonInput(input: unknown): string | null {
  if (input === undefined) return null;
  try {
    const json = JSON.stringify(input);
    if (!json) return null;
    if (json.length <= 4000) return json;
    return JSON.stringify({ truncated: true, preview: json.slice(0, 1500) });
  } catch {
    return JSON.stringify({ truncated: true, preview: '[unserializable]' });
  }
}

function text(value: string | number | bigint | null | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function storedEvent(row: Record<string, string | number | bigint | null>): StoredErrorEvent {
  const status = row.status_code;
  let input: unknown;
  if (typeof row.input_json === 'string') {
    try {
      input = JSON.parse(row.input_json) as unknown;
    } catch {
      input = row.input_json;
    }
  }
  return {
    id: Number(row.id),
    createdAt: Number(row.created_at),
    source: row.source === 'backend' ? 'backend' : 'frontend',
    runtime: row.runtime === 'server' ? 'server' : 'browser',
    origin: originOf(row.origin),
    name: text(row.name),
    message: typeof row.message === 'string' ? row.message : 'Unknown error',
    stack: text(row.stack),
    digest: text(row.digest),
    component: text(row.component),
    functionName: text(row.function_name),
    method: text(row.method),
    path: text(row.path),
    routePath: text(row.route_path),
    routeType: text(row.route_type),
    statusCode: typeof status === 'number' ? status : undefined,
    input,
    userId: text(row.user_id),
  };
}

function originOf(value: string | number | bigint | null | undefined): ErrorEvent['origin'] {
  if (
    value === 'boundary' ||
    value === 'request' ||
    value === 'window' ||
    value === 'rejection' ||
    value === 'catch' ||
    value === 'http' ||
    value === 'telegram'
  ) {
    return value;
  }
  return 'catch';
}
