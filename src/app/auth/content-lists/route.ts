import type { NextRequest } from 'next/server';
import { z } from 'zod';

import { requireActionCode } from '@/auth/server/action-code';
import { authenticated, failure, json } from '@/auth/server/http';
import { listNames } from '@/automation/content-lists';
import { store } from '@/automation/runtime';
import { readJson } from '@/shared/lib/read-json.server';

const base = z.object({ owner: z.string(), name: z.string().regex(/^[a-z][a-z0-9_]{0,47}$/) });
const command = z.discriminatedUnion('op', [
  base.extend({
    op: z.literal('append'),
    text: z.string().trim().max(4096),
    file: z.object({ name: z.string().min(1).max(255), data: z.base64().min(1).max(6990508) }).optional(),
  }),
  base.extend({ op: z.literal('first'), id: z.number().int().positive() }),
  base.extend({ op: z.literal('remove'), id: z.number().int().positive() }),
  base.extend({ op: z.literal('delete') }),
]);
function contents(owner: string) {
  const db = store();
  return json({
    names: listNames(db, owner),
    entries: db
      .prepare('SELECT name,id,text,filename FROM content_entries WHERE owner=? ORDER BY name,position,id')
      .all(owner),
  });
}
export async function GET(req: NextRequest) {
  const auth = authenticated(req);
  return auth ? contents(auth.id) : failure('unauthorized');
}
export async function POST(req: NextRequest) {
  const auth = authenticated(req);
  if (!auth) return failure('unauthorized');
  const result = command.safeParse(await readJson(req, 7 * 1024 * 1024));
  if (!result.success || result.data.owner !== auth.id) return failure('invalid');
  const cmd = result.data;
  const denied = requireActionCode(req, auth.id, cmd.op === 'delete' ? 'deleteRule' : 'editRule');
  if (denied) return denied;
  const db = store();
  if (cmd.op === 'append') {
    if (!cmd.text && !cmd.file) return failure('invalid');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('INSERT OR IGNORE INTO content_lists VALUES(?,?)').run(auth.id, cmd.name);
      db.prepare(
        'INSERT INTO content_entries(owner,name,position,text,filename,media) SELECT ?,?,COALESCE(MAX(position),0)+1,?,?,? FROM content_entries WHERE owner=? AND name=?',
      ).run(
        auth.id,
        cmd.name,
        cmd.text,
        cmd.file?.name ?? null,
        cmd.file ? Buffer.from(cmd.file.data, 'base64') : null,
        auth.id,
        cmd.name,
      );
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
