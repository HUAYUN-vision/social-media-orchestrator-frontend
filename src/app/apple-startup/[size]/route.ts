import { NextResponse } from 'next/server';

import { parseAppleStartupSize } from '@/shared/config/apple-splash';
import { publicImageCache } from '@/shared/config/cache-headers';
import { renderAppleStartupImage } from '@/shared/lib/icon';

export async function GET(_request: Request, context: RouteContext<'/apple-startup/[size]'>) {
  const { size } = await context.params;
  const parsed = parseAppleStartupSize(size);
  if (parsed === null) {
    return NextResponse.json({ error: 'Unsupported startup image size' }, { status: 400 });
  }

  const png = await renderAppleStartupImage(parsed.width, parsed.height);
  return new NextResponse(Uint8Array.from(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': publicImageCache,
    },
  });
}
