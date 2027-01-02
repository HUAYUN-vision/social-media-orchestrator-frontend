import type { NextRequest } from 'next/server';
import { z } from 'zod';

import { requireActionCode } from '@/auth/server/action-code';
import { authenticated, failure, json } from '@/auth/server/http';
import { listNames } from '@/automation/content-lists';
import { drivePart, driveRead } from '@/automation/google-drive';
import { quota, usedBytes, mediaType, migrateEntry, reserve } from '@/automation/list-media';
import { store } from '@/automation/runtime';
import { readJson } from '@/shared/lib/read-json.server';

const base = z.object({ owner: z.string(), name: z.string().regex(/^[a-z][a-z0-9_]{0,47}$/) });
const command = z.discriminatedUnion('op', [
  base.extend({
    op: z.literal('upload'),
    size: z.number().int().positive(),
    filename: z.string().min(1).max(255),
    mime: z.string().max(255),
  }),
  base.extend({
    op: z.literal('append'),
    file: z.never().optional(),
    upload: z.object({ token: z.uuid(), name: z.string().min(1).max(255) }).optional(),
    text: z.string().trim().max(4096),
  }),
  base.extend({ op: z.literal('first'), id: z.number().int().positive() }),
  base.extend({ op: z.literal('remove'), id: z.number().int().positive() }),
  base.extend({ op: z.literal('delete') }),
]);
function contents(owner: string) {
  const db = store();
  return json({
    used: usedBytes(db, owner),
    limit: quota,
    names: listNames(db, owner),
    entries: db
      .prepare(
        'SELECT e.name,e.id,e.text,e.filename,m.mime FROM content_entries e LEFT JOIN drive_media m ON m.entry=e.id WHERE e.owner=? ORDER BY e.name,e.position,e.id',
      )
      .all(owner)
      .map((row) => ({ ...row, mime: row.mime ?? mediaType(String(row.filename)) })),
  });
}
export async function GET(req: NextRequest) {
  const auth = authenticated(req);
  if (!auth) return failure('unauthorized');
  if (!req.nextUrl.searchParams.has('media')) return contents(auth.id);
  const id = Number(req.nextUrl.searchParams.get('media'));
  if (!Number.isSafeInteger(id) || id < 1) return new Response(null, { status: 404 });
  await migrateEntry(store(), auth.id, id);
  const entry = store().prepare('SELECT drive_id,mime FROM drive_media WHERE entry=? AND owner=?').get(id, auth.id);
  if (!entry) return new Response(null, { status: 404 });
  const range = req.headers.get('range');
  if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return new Response(null, { status: 416 });
  const r = await driveRead(String(entry.drive_id), range);
  const headers = new Headers({
    'Content-Type': String(entry.mime),
    'Cache-Control': 'private, no-store',
    'Accept-Ranges': 'bytes',
    'Content-Security-Policy': "sandbox; default-src 'none'",
    'X-Content-Type-Options': 'nosniff',
  });
  for (const key of ['content-length', 'content-range']) if (r.headers.has(key)) headers.set(key, r.headers.get(key)!);
  if (!r.ok) return new Response(null, { status: r.status === 416 ? 416 : 502 });
  return new Response(r.body, { status: r.status, headers });
}
export async function POST(req: NextRequest) {
  const auth = authenticated(req);
  if (!auth) return failure('unauthorized');
  const result = command.safeParse(await readJson(req, 32 * 1024));
  if (!result.success || result.data.owner !== auth.id) return failure('invalid');
  const cmd = result.data;
  const denied =
    cmd.op === 'upload' ? null : requireActionCode(req, auth.id, cmd.op === 'delete' ? 'deleteRule' : 'editRule');
  if (denied) return denied;
  const db = store();
  if (cmd.op === 'upload') {
    const reservation = await reserve(db, auth.id, cmd.filename, mediaType(cmd.filename, cmd.mime), cmd.size);
    return 'token' in reservation ? json(reservation) : Response.json(reservation, { status: 413 });
  }
  if (cmd.op === 'append') {
    if (!cmd.text && !cmd.upload) return failure('invalid');
    db.exec('BEGIN IMMEDIATE');
    try {
      if (
        cmd.upload &&
        !db
          .prepare('SELECT 1 FROM drive_media WHERE token=? AND owner=? AND entry IS NULL AND received=size AND size>0')
          .get(cmd.upload.token, auth.id)
      ) {
        db.exec('ROLLBACK');
        return failure('invalid');
      }
      db.prepare('INSERT OR IGNORE INTO content_lists VALUES(?,?)').run(auth.id, cmd.name);
      const inserted = db
        .prepare(
          'INSERT INTO content_entries(owner,name,position,text,filename,media) SELECT ?,?,COALESCE(MAX(position),0)+1,?,?,? FROM content_entries WHERE owner=? AND name=?',
        )
        .run(auth.id, cmd.name, cmd.text, cmd.upload?.name ?? null, null, auth.id, cmd.name);
      if (cmd.upload)
        db.prepare('UPDATE drive_media SET entry=? WHERE token=?').run(inserted.lastInsertRowid, cmd.upload.token);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } else if (cmd.op === 'first')
    db.prepare(
      'UPDATE content_entries SET position=(SELECT MIN(position)-1 FROM content_entries WHERE owner=? AND name=?) WHERE owner=? AND name=? AND id=?',
    ).run(auth.id, cmd.name, auth.id, cmd.name, cmd.id);
  else if (cmd.op === 'remove')
    db.prepare('DELETE FROM content_entries WHERE owner=? AND name=? AND id=?').run(auth.id, cmd.name, cmd.id);
  else db.prepare('DELETE FROM content_lists WHERE owner=? AND name=?').run(auth.id, cmd.name);
  return contents(auth.id);
}

export async function PUT(req: NextRequest) {
  const auth = authenticated(req);
  if (!auth) return failure('unauthorized');
  const token = req.nextUrl.searchParams.get('token') ?? '';
  const offset = Number(req.nextUrl.searchParams.get('offset'));
  const length = Number(req.headers.get('content-length'));
  if (
    !z.uuid().safeParse(token).success ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(length) ||
    length <= 0 ||
    length > 512 * 1024
  )
    return failure('invalid');
  const db = store();
  const reader = req.body?.getReader();
  if (!reader) return failure('invalid');
  const parts: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > length) {
      await reader.cancel();
      return failure('invalid');
    }
    parts.push(value);
  }
  if (total !== length) return failure('invalid');
  const row = db
    .prepare(
      'SELECT drive_id,session,size FROM drive_media WHERE owner=? AND token=? AND entry IS NULL AND session IS NOT NULL AND received=?',
    )
    .get(auth.id, token, offset);
  if (!row || offset + total > Number(row.size)) return failure('invalid');
  await drivePart(
    String(row.session),
    String(row.drive_id),
    offset,
    Number(row.size),
    new Uint8Array(Buffer.concat(parts)),
  );
  const result = db
    .prepare(
      'UPDATE drive_media SET received=?,updated=?,session=CASE WHEN size=? THEN NULL ELSE session END WHERE token=? AND received=?',
    )
    .run(offset + total, Date.now(), offset + total, token, offset);
  return result.changes ? json({ ok: true }) : failure('invalid');
}
export async function DELETE(req: NextRequest) {
  const auth = authenticated(req);
  if (!auth) return failure('unauthorized');
  store()
    .prepare('DELETE FROM drive_media WHERE owner=? AND token=? AND entry IS NULL')
    .run(auth.id, req.nextUrl.searchParams.get('token'));
  return json({ ok: true });
}
