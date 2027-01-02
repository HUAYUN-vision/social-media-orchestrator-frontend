import { createWriteStream } from 'node:fs';
import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

import { CustomFile } from 'teleproto/client/methods/uploads';

import { driveRead } from './google-drive';
import { initMedia } from './list-media';

export function initLists(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS content_lists(owner TEXT REFERENCES users(id) ON DELETE CASCADE,name TEXT,PRIMARY KEY(owner,name));
    CREATE TABLE IF NOT EXISTS content_entries(id INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT,name TEXT,position INTEGER NOT NULL,text TEXT NOT NULL,filename TEXT,media BLOB,
    FOREIGN KEY(owner,name) REFERENCES content_lists(owner,name) ON DELETE CASCADE);
    CREATE INDEX IF NOT EXISTS content_order ON content_entries(owner,name,position,id);
    CREATE TABLE IF NOT EXISTS content_uploads(token TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    size INTEGER NOT NULL,received INTEGER NOT NULL DEFAULT 0,updated INTEGER NOT NULL,entry INTEGER UNIQUE REFERENCES content_entries(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS content_parts(token TEXT REFERENCES content_uploads(token) ON DELETE CASCADE,offset INTEGER,data BLOB NOT NULL,PRIMARY KEY(token,offset))`);
  initMedia(db);
}

export function listNames(db: DatabaseSync, owner: string) {
  return db
    .prepare('SELECT name FROM content_lists WHERE owner=? ORDER BY name')
    .all(owner)
    .map((row) => String(row.name));
}

const queues = new Map<string, Promise<void>>();
export async function publishFromLists(
  db: DatabaseSync,
  owner: string,
  template: string,
  remove: boolean,
  publish: (values: Record<string, string>, file?: (Buffer & { name: string }) | CustomFile) => Promise<void>,
) {
  const references = [...template.matchAll(/\[(list\((['"])([a-z][a-z0-9_]{0,47})\2\))\]/g)];
  if (!references.length) return publish({});
  const previous = queues.get(owner);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  queues.set(owner, pending);
  let directory: string | undefined;
  try {
    await previous;
    const values: Record<string, string> = {};
    const selected = new Map<string, number>();
    let file: (Buffer & { name: string }) | CustomFile | undefined;
    for (const name of new Set(references.map((match) => match[3]!))) {
      const row = db
        .prepare('SELECT * FROM content_entries WHERE owner=? AND name=? ORDER BY position,id LIMIT 1')
        .get(owner, name);
      if (!row) throw Error('List is empty or missing');
      selected.set(name, Number(row.id));
      for (const match of references) if (match[3] === name) values[match[1]!] = String(row.text);
      const upload = db.prepare('SELECT token,size FROM content_uploads WHERE entry=?').get(Number(row.id));
      const remote = db.prepare('SELECT drive_id,size FROM drive_media WHERE entry=?').get(Number(row.id));
      if (remote) {
        if (file) throw Error('Only one attachment per message');
        directory = await mkdtemp(join(tmpdir(), 'queue-media-'));
        const path = join(directory, 'media');
        const response = await driveRead(String(remote.drive_id));
        if (!response.ok || !response.body) throw Error('Media unavailable');
        await pipeline(Readable.fromWeb(response.body as WebReadableStream), createWriteStream(path, { mode: 0o600 }));
        file = new CustomFile(String(row.filename), Number(remote.size), path);
      }
      if (upload) {
        if (file) throw Error('Only one attachment per message');
        directory = await mkdtemp(join(tmpdir(), 'queue-media-'));
        const path = join(directory, 'media');
        const handle = await open(path, 'wx', 0o600);
        try {
          let offset = 0;
          while (offset < Number(upload.size)) {
            const part = db
              .prepare('SELECT data FROM content_parts WHERE token=? AND offset=?')
              .get(String(upload.token), offset)?.data;
            if (!(part instanceof Uint8Array) || !part.length) throw Error('Missing media part');
            await handle.writeFile(part);
            offset += part.length;
          }
        } finally {
          await handle.close();
        }
        file = new CustomFile(String(row.filename), Number(upload.size), path);
      }
      if (row.media instanceof Uint8Array) {
        if (file) throw Error('Only one attachment per message');
        file = Object.assign(Buffer.from(row.media), { name: String(row.filename) });
      }
    }
    await publish(values, file);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [name, id] of selected) {
        if (remove) db.prepare('DELETE FROM content_entries WHERE id=?').run(id);
        else
          db.prepare(
            'UPDATE content_entries SET position=(SELECT MAX(position)+1 FROM content_entries WHERE owner=? AND name=?) WHERE id=?',
          ).run(owner, name, id);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    release();
    if (queues.get(owner) === pending) queues.delete(owner);
    if (directory) await rm(directory, { recursive: true, force: true });
  }
}
