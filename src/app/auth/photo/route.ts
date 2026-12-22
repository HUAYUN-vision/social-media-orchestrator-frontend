import type { NextRequest } from 'next/server';

import { noStore } from '@/auth/server/config';
import { db } from '@/auth/server/database';
import { authenticated, failure } from '@/auth/server/http';
import { versionedPrivateImageCache } from '@/shared/config/cache-headers';

export function GET(request: NextRequest) {
  const auth = authenticated(request);
  if (!auth) return failure('unauthorized');
  const row = db()
    .prepare('SELECT image FROM photos WHERE user_id = ? AND version = ?')
    .get(auth.id, request.nextUrl.searchParams.get('v'));
  if (!(row?.image instanceof Uint8Array)) return new Response(null, { status: 404, headers: noStore });
  return new Response(new Uint8Array(row.image), {
    headers: {
      'Cache-Control': versionedPrivateImageCache,
      'Content-Type': 'image/webp',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
