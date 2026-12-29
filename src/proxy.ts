import { NextResponse, type NextRequest } from 'next/server';
import createMiddleware from 'next-intl/middleware';

import { telegramInitBootstrap } from '@/auth/telegram-webapp';

import { resolveRequestLocale } from './i18n/request-locale';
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

function hasLocalePrefix(pathname: string) {
  return routing.locales.some((locale) => pathname === '/' + locale || pathname.startsWith('/' + locale + '/'));
}

// 307 с `/` на `/ru` обрывает #tgWebAppData в WebView Telegram. Страница забирает хеш и уходит сама.
function launchBridge(request: NextRequest) {
  if (request.method !== 'GET') return null;
  const accept = request.headers.get('accept') ?? '';
  const destination = request.headers.get('sec-fetch-dest');
  // RSC шлёт dest=empty. Документ миниаппа — text/html, иногда без этого заголовка.
  const document = destination === 'document' || (destination !== 'empty' && accept.includes('text/html'));
  if (!document) return null;
  const { pathname } = request.nextUrl;
  if (hasLocalePrefix(pathname) || !/^\/[A-Za-z0-9/_-]*$/.test(pathname)) return null;
  const locale = resolveRequestLocale({
    cookieLocale: request.cookies.get('NEXT_LOCALE')?.value,
    acceptLanguage: request.headers.get('accept-language'),
  });
  const target = '/' + locale + (pathname === '/' ? '' : pathname);
  const html =
    '<!doctype html><meta charset="utf-8"><script>' +
    telegramInitBootstrap +
    'location.replace(' +
    JSON.stringify(target) +
    '+location.search+location.hash)</script><noscript><meta http-equiv="refresh" content="0;url=' +
    target +
    '"></noscript>';
  const response = new NextResponse(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    },
  });
  response.cookies.set('NEXT_LOCALE', locale, { path: '/', sameSite: 'lax' });
  return response;
}

export default function proxy(request: NextRequest) {
  // Манифест читает cookie и Accept-Language. Общий кэш по URL отдал бы чужой start_url.
  if (request.nextUrl.pathname === '/manifest.webmanifest') {
    const response = NextResponse.next();
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Vary', 'Cookie, Accept-Language');
    return response;
  }

  const bridge = launchBridge(request);
  if (bridge) return bridge;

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
