import type { MetadataRoute } from 'next';
import { cookies, headers } from 'next/headers';
import { connection } from 'next/server';

import { localizePath } from '@/i18n/paths';
import { resolveRequestLocale } from '@/i18n/request-locale';
import { publicEnv } from '@/shared/config/env';

// scope и id остаются `/`, чтобы /ru и /en были одним приложением, а не двумя.
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  await connection();

  const headerStore = await headers();
  const cookieStore = await cookies();
  const locale = resolveRequestLocale({
    // Имя cookie next-intl по умолчанию. См. localeDetection в routing.ts.
    cookieLocale: cookieStore.get('NEXT_LOCALE')?.value,
    acceptLanguage: headerStore.get('accept-language'),
  });
  const name = publicEnv.NEXT_PUBLIC_APP_NAME;

  return {
    name,
    short_name: name,
    description: name,
    id: '/',
    start_url: localizePath('/', locale),
    scope: '/',
    lang: locale,
    display: 'standalone',
    background_color: '#0a0a0a',
    theme_color: '#0a0a0a',
    icons: [
      { src: '/icon/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      // Android берёт на splash ближайшую к 512 иконку с purpose any. Одного maskable мало: тогда знак не рисуется.
      { src: '/icon/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon/512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
