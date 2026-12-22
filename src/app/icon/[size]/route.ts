import { NextResponse } from 'next/server';

import { publicImageCache } from '@/shared/config/cache-headers';
import { parseIconSize, renderAppIcon } from '@/shared/lib/icon';

export async function GET(_request: Request, context: RouteContext<'/icon/[size]'>) {
  const { size } = await context.params;
  const parsed = parseIconSize(size);
  if (parsed === null) {
    return NextResponse.json({ error: 'Unsupported icon size' }, { status: 400 });
  }

  const png = await renderAppIcon(parsed);
  return new NextResponse(Uint8Array.from(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': publicImageCache,
    },
  });
}
