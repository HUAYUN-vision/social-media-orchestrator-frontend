import { NextResponse } from 'next/server';

import { publicImageCache } from '@/shared/config/cache-headers';
import { renderSocialLogo } from '@/shared/lib/icon';

// Имя с точкой: proxy next-intl не добавляет /ru к адресам со статическим расширением.
// Краулеры соцсетей забирают этот JPEG по абсолютному og:image и не ходят по редиректам локали.
export async function GET() {
  const jpeg = await renderSocialLogo();
  return new NextResponse(Uint8Array.from(jpeg), {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': publicImageCache,
    },
  });
}
