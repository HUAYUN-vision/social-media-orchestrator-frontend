// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { initLists } from './content-lists';
import { drivePart } from './google-drive';
import { migrateEntry, quota, reserve, usedBytes } from './list-media';

vi.mock('./google-drive', () => ({
  driveId: async () => randomUUID(),
  driveSession: async () => 'session',
  drivePart: vi.fn(),
}));
let db: DatabaseSync;
beforeEach(() => {
  db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY);INSERT INTO users VALUES('a'),('b')");
  initLists(db);
  db.exec(
    "INSERT INTO content_lists VALUES('a','photos');INSERT INTO content_entries(owner,name,position,text,filename,media) VALUES('a','photos',1,'','photo.jpg',X'1234')",
  );
});
afterEach(() => db.close());
it('reserves the remaining bytes once, counts old media and isolates owners', async () => {
  const results = await Promise.all([1, 2].map(() => reserve(db, 'a', 'movie.mp4', 'video/mp4', quota - 2)));
  expect(results.filter((r) => r.token)).toHaveLength(1);
  expect(results).toContainEqual({ available: 0 });
  expect(usedBytes(db, 'a')).toBe(quota);
  expect(usedBytes(db, 'b')).toBe(0);
  db.exec('DELETE FROM drive_media');
  expect(usedBytes(db, 'a')).toBe(2);
});
it('keeps the original on Drive failure and queues the confirmed copy for deletion when the list is removed', async () => {
  vi.mocked(drivePart).mockRejectedValueOnce(Error('offline'));
  await expect(migrateEntry(db, 'a', 1)).rejects.toThrow('offline');
  expect(db.prepare('SELECT length(media) AS n FROM content_entries').get()?.n).toBe(2);
  await migrateEntry(db, 'a', 1);
  expect(usedBytes(db, 'a')).toBe(2);
  expect(db.prepare('SELECT media FROM content_entries').get()?.media).toBeNull();
  const id = db.prepare('SELECT drive_id FROM drive_media').get()!.drive_id!;
  db.exec('DELETE FROM content_lists');
  expect(usedBytes(db, 'a')).toBe(0);
  expect(db.prepare('SELECT id FROM drive_deletions WHERE id=?').get(id)?.id).toBe(id);
});
