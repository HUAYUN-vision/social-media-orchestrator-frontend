import { NextResponse } from 'next/server';

import { parseAppleTouchIconSize } from '@/shared/config/apple-splash';
import { publicImageCache } from '@/shared/config/cache-headers';
import { renderAppleTouchIcon } from '@/shared/lib/icon';

export async function GET(_request: Request, context: RouteContext<'/apple-touch-icon/[size]'>) {
  const { size } = await context.params;
  const parsed = parseAppleTouchIconSize(size);
  if (parsed === null) {
    return NextResponse.json({ error: 'Unsupported Apple touch icon size' }, { status: 400 });
  }

  const png = await renderAppleTouchIcon(parsed);
  return new NextResponse(Uint8Array.from(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': publicImageCache,
    },
  });
}
