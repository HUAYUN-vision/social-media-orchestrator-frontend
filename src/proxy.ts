import { NextResponse, type NextRequest } from 'next/server';
import createMiddleware from 'next-intl/middleware';

import { routing } from './i18n/routing';
import { shellDocumentCache } from './shared/config/cache-headers';

const handleI18n = createMiddleware(routing);
// У этих страниц общий HTML. Сессию и данные профиля браузер получает отдельно.
const shells = new Set(
  routing.locales.flatMap((locale) =>
    ['', '/login', '/profile', '/profile/security', '/profile/sessions', '/profile/social'].map(
      (path) => '/' + locale + path,
    ),
  ),
);

export default function proxy(request: NextRequest) {
  // Манифест читает cookie и Accept-Language. Общий кэш по URL отдал бы чужой start_url.
  if (request.nextUrl.pathname === '/manifest.webmanifest') {
    const response = NextResponse.next();
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Vary', 'Cookie, Accept-Language');
    return response;
  }

  const response = handleI18n(request);
  // В dev Next всё равно ставит no-store на документ, чтобы не залипали правки.
  // private: ответ может выставить cookie NEXT_LOCALE, общий кэш её раздавать не должен.
  if (
    process.env.NODE_ENV !== 'development' &&
    request.method === 'GET' &&
    response.ok &&
    shells.has(request.nextUrl.pathname) &&
    !request.nextUrl.search &&
    request.headers.get('accept')?.includes('text/html')
  ) {
    response.headers.set('Cache-Control', shellDocumentCache);
  }
  return response;
}

export const config = {
  // Пропускаем API, health, журнал ошибок, иконки, служебные файлы Next.js и всё, что содержит точку (статика).
  // Манифест — исключение: у него точка в имени, но ответ зависит от языка запроса.
  matcher: [
    '/manifest.webmanifest',
    '/((?!api|auth(?:/|$)|_next|_vercel|health(?:/|$)|error-reports(?:/|$)|icon(?:/|$)|apple-icon(?:/|$)|apple-touch-icon(?:/|$)|apple-startup(?:/|$)|.*\\..*).*)',
  ],
};
