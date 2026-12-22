import { randomUUID } from 'node:crypto';

import type { NextRequest } from 'next/server';
import sharp from 'sharp';

import { activeSession, currentUser } from '@/auth/server/accounts';
import { db, transaction } from '@/auth/server/database';
import { authenticated, failure, json } from '@/auth/server/http';

const maxPhoto = 5 * 1024 * 1024;

async function readForm(request: NextRequest) {
  const type = request.headers.get('content-type');
  if (!request.body || !type?.startsWith('multipart/form-data')) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxPhoto + 16384) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new Response(Buffer.concat(chunks), { headers: { 'content-type': type } }).formData();
}

async function resize(file: File) {
  if (!file.size || file.size > maxPhoto) return null;
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = bytes.toString('ascii', 0, 4);
  if (
    !(bytes[0] === 255 && bytes[1] === 216) &&
    !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
    !(type === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
  )
    return null;
  return sharp(bytes, { limitInputPixels: 25000000 }).autoOrient().resize(256, 256).webp().toBuffer();
}

export async function POST(request: NextRequest) {
  const auth = authenticated(request);
  if (!auth) return failure('unauthorized');
  const data = await readForm(request).catch(() => null);
  if (!data) return failure('badPhoto');
  if (data.get('id') !== auth.id) return failure('unauthorized');
  const name = data.get('name');
  if (typeof name !== 'string' || !name.trim() || name.length > 100) return failure('badName');
  const file = data.get('photo');
  const photo = file instanceof File ? await resize(file).catch(() => null) : undefined;
  if (photo === null) return failure('badPhoto');
  return transaction(() => {
    const { id, token, session } = auth;
    if (activeSession(token, id) !== session) return failure('unauthorized');
    db().prepare('UPDATE users SET display_name = ? WHERE id = ?').run(name.trim(), id);
    if (photo) {
      db().prepare('INSERT OR REPLACE INTO photos VALUES (?, ?, ?)').run(id, randomUUID(), photo);
    } else if (data.get('remove') === 'true') {
      db().prepare('DELETE FROM photos WHERE user_id = ?').run(id);
    }
    return json({ user: currentUser(token) });
  });
}
