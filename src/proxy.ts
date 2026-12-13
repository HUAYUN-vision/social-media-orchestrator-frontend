import { NextResponse, type NextRequest } from 'next/server';
import createMiddleware from 'next-intl/middleware';

import { routing } from './i18n/routing';

const handleI18n = createMiddleware(routing);

export default function proxy(request: NextRequest) {
  // Манифест читает cookie и Accept-Language. Общий кэш по URL отдал бы чужой start_url.
  if (request.nextUrl.pathname === '/manifest.webmanifest') {
    const response = NextResponse.next();
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Vary', 'Cookie, Accept-Language');
    return response;
  }

  return handleI18n(request);
}

export const config = {
  // Пропускаем API, health, иконки, служебные файлы Next.js и всё, что содержит точку (статика).
  // Манифест — исключение: у него точка в имени, но ответ зависит от языка запроса.
  matcher: [
    '/manifest.webmanifest',
    '/((?!api|_next|_vercel|health(?:/|$)|icon(?:/|$)|apple-icon(?:/|$)|apple-touch-icon(?:/|$)|apple-startup(?:/|$)|.*\\..*).*)',
  ],
};
