import type { DatabaseSync } from 'node:sqlite';

export function initLists(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS content_lists(owner TEXT REFERENCES users(id) ON DELETE CASCADE,name TEXT,PRIMARY KEY(owner,name));
    CREATE TABLE IF NOT EXISTS content_entries(id INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT,name TEXT,position INTEGER NOT NULL,text TEXT NOT NULL,filename TEXT,media BLOB,
    FOREIGN KEY(owner,name) REFERENCES content_lists(owner,name) ON DELETE CASCADE);
    CREATE INDEX IF NOT EXISTS content_order ON content_entries(owner,name,position,id)`);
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
  publish: (values: Record<string, string>, file?: Buffer & { name: string }) => Promise<void>,
) {
  const references = [...template.matchAll(/\[(list\((['"])([a-z][a-z0-9_]{0,47})\2\))\]/g)];
  if (!references.length) return publish({});
  const previous = queues.get(owner);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  queues.set(owner, pending);
  try {
    await previous;
    const values: Record<string, string> = {};
    const selected = new Map<string, number>();
    let file: (Buffer & { name: string }) | undefined;
    for (const name of new Set(references.map((match) => match[3]!))) {
      const row = db
        .prepare('SELECT * FROM content_entries WHERE owner=? AND name=? ORDER BY position,id LIMIT 1')
        .get(owner, name);
      if (!row) throw Error('List is empty or missing');
      selected.set(name, Number(row.id));
      for (const match of references) if (match[3] === name) values[match[1]!] = String(row.text);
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
  }
}
