import createMiddleware from 'next-intl/middleware';

import { routing } from './i18n/routing';

const handleI18n = createMiddleware(routing);

export default handleI18n;

export const config = {
  // Пропускаем API, health, иконки, служебные файлы Next.js и всё, что содержит точку (статика).
  matcher:
    '/((?!api|_next|_vercel|health(?:/|$)|icon(?:/|$)|apple-icon(?:/|$)|apple-touch-icon(?:/|$)|apple-startup(?:/|$)|.*\\..*).*)',
};
