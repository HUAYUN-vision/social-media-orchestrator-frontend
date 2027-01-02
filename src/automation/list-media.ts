import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';

import { driveDelete, driveId, drivePart, driveSession } from './google-drive';

export const quota = 1_000_000_000;
const day = 86400000;
export function initMedia(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS drive_media(token TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    entry INTEGER UNIQUE REFERENCES content_entries(id) ON DELETE CASCADE, drive_id TEXT UNIQUE NOT NULL, session TEXT,
    filename TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, received INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS drive_owner ON drive_media(owner);
    CREATE TABLE IF NOT EXISTS drive_deletions(id TEXT PRIMARY KEY);
    CREATE TRIGGER IF NOT EXISTS unlink_drive_media AFTER DELETE ON drive_media BEGIN
      INSERT OR IGNORE INTO drive_deletions VALUES(OLD.drive_id); END;`);
}
export function usedBytes(db: DatabaseSync, owner: string) {
  return Number(
    db
      .prepare(
        `SELECT (SELECT COALESCE(SUM(size),0) FROM drive_media WHERE owner=?)
    +(SELECT COALESCE(SUM(size),0) FROM content_uploads WHERE owner=?)
    +(SELECT COALESCE(SUM(length(media)),0) FROM content_entries WHERE owner=?) AS used`,
      )
      .get(owner, owner, owner)?.used,
  );
}
export function mediaType(name: string, mime = '') {
  if (
    /^(image\/(jpeg|png|gif|webp|avif|bmp)|audio\/(mpeg|mp4|ogg|wav|webm|flac|aac)|video\/(mp4|webm|ogg|quicktime))$/.test(
      mime,
    )
  )
    return mime;
  const types: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    flac: 'audio/flac',
  };
  return Object.hasOwn(types, name.split('.').pop()!.toLowerCase())
    ? types[name.split('.').pop()!.toLowerCase()]!
    : 'application/octet-stream';
}

export async function reserve(db: DatabaseSync, owner: string, name: string, mime: string, size: number) {
  const token = randomUUID();
  const id = await driveId();
  db.exec('BEGIN IMMEDIATE');
  try {
    const available = Math.max(0, quota - usedBytes(db, owner));
    if (size > available) {
      db.exec('ROLLBACK');
      return { available };
    }
    db.prepare('INSERT INTO drive_media(token,owner,drive_id,filename,mime,size,updated) VALUES(?,?,?,?,?,?,?)').run(
      token,
      owner,
      id,
      name,
      mime,
      size,
      Date.now(),
    );
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  try {
    const session = await driveSession(id, name, mime, size);
    db.prepare('UPDATE drive_media SET session=? WHERE token=?').run(session, token);
    return { token };
  } catch (e) {
    db.prepare('DELETE FROM drive_media WHERE token=?').run(token);
    throw e;
  }
}

// Each legacy file is switched over only after Drive confirms its complete size.
const migrations = new WeakMap<DatabaseSync, Map<number, Promise<void>>>();
export async function migrateEntry(db: DatabaseSync, owner: string, entry: number) {
  let active = migrations.get(db);
  if (!active) {
    active = new Map();
    migrations.set(db, active);
  }
  const pending = active.get(entry);
  if (pending) return pending;
  const row = db
    .prepare(
      `SELECT e.id,e.owner,e.filename,length(e.media) AS blob_size,u.size,u.token
    FROM content_entries e LEFT JOIN content_uploads u ON u.entry=e.id
    WHERE e.owner=? AND e.id=? AND (e.media IS NOT NULL OR u.entry IS NOT NULL)`,
    )
    .get(owner, entry);
  if (!row) return;
  const job = copyLegacy(db, row);
  active.set(entry, job);
  try {
    await job;
  } finally {
    active.delete(entry);
  }
}

async function copyLegacy(db: DatabaseSync, row: Record<string, SQLOutputValue>) {
  const name = String(row.filename),
    size = Number(row.size ?? row.blob_size),
    mime = mediaType(name);
  const id = await driveId();
  const token = randomUUID();
  // Track interrupted migrations for eventual cleanup without charging the owner twice.
  db.prepare('INSERT INTO drive_media(token,owner,drive_id,filename,mime,size,updated) VALUES(?,?,?,?,?,0,?)').run(
    token,
    String(row.owner),
    id,
    name,
    mime,
    Date.now(),
  );
  try {
    const session = await driveSession(id, name, mime, size);
    for (let offset = 0; offset < size;) {
      const part = row.token
        ? db.prepare('SELECT data FROM content_parts WHERE token=? AND offset=?').get(row.token, offset)?.data
        : db.prepare('SELECT substr(media,?,524288) AS data FROM content_entries WHERE id=?').get(offset + 1, row.id!)
            ?.data;
      if (!(part instanceof Uint8Array) || !part.length) throw Error('Missing local media');
      await drivePart(session, id, offset, size, new Uint8Array(part));
      offset += part.length;
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      if (
        !db.prepare('UPDATE drive_media SET entry=?,size=?,received=? WHERE token=?').run(row.id!, size, size, token)
          .changes
      )
        throw Error('Migration expired');
      db.prepare('UPDATE content_entries SET media=NULL WHERE id=?').run(row.id!);
      db.prepare('DELETE FROM content_uploads WHERE entry=?').run(row.id!);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  } catch (e) {
    db.prepare('DELETE FROM drive_media WHERE token=?').run(token);
    throw e;
  }
}
export function maintainMedia(db: DatabaseSync) {
  let running = false;
  async function maintain() {
    if (running) return;
    running = true;
    try {
      const cutoff = Date.now() - day;
      db.prepare('DELETE FROM drive_media WHERE entry IS NULL AND updated<?').run(cutoff);
      db.prepare('DELETE FROM content_uploads WHERE entry IS NULL AND updated<?').run(cutoff);
      if (!process.env.MEDIA_DRIVE_FOLDER_ID) return;
      for (const row of db.prepare('SELECT id FROM drive_deletions LIMIT 100').all()) {
        await driveDelete(String(row.id));
        db.prepare('DELETE FROM drive_deletions WHERE id=?').run(row.id!);
      }
      while (true) {
        const row = db
          .prepare(
            `SELECT e.id,e.owner FROM content_entries e LEFT JOIN content_uploads u ON u.entry=e.id
          WHERE e.media IS NOT NULL OR u.entry IS NOT NULL LIMIT 1`,
          )
          .get();
        if (!row) break;
        await migrateEntry(db, String(row.owner), Number(row.id));
      }
    } catch {
      console.error('Media maintenance failed; will retry');
    } finally {
      running = false;
    }
  }
  void maintain();
  setInterval(() => void maintain(), 60000).unref();
}
