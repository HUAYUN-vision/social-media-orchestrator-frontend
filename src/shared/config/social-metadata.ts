import type { Metadata } from 'next';

import { SOCIAL_LOGO_SIZE } from '@/shared/lib/icon';

export const SOCIAL_LOGO_PATH = '/logo.jpg';

function openGraphLocale(locale: string): string {
  if (locale === 'ru') return 'ru_RU';
  if (locale === 'en') return 'en_US';
  return locale;
}

/** Карточка ссылки: квадратный логотип, не широкий баннер. */
export function socialMetadata(input: {
  origin: URL;
  locale: string;
  title: string;
  description: string;
  locales: readonly string[];
}): Pick<Metadata, 'metadataBase' | 'openGraph' | 'twitter'> {
  const imageUrl = new URL(SOCIAL_LOGO_PATH, input.origin);
  const image = {
    url: imageUrl,
    ...(input.origin.protocol === 'https:' ? { secureUrl: imageUrl } : {}),
    type: 'image/jpeg' as const,
    width: SOCIAL_LOGO_SIZE,
    height: SOCIAL_LOGO_SIZE,
    alt: input.title,
  };

  return {
    metadataBase: input.origin,
    openGraph: {
      type: 'website',
      siteName: input.title,
      title: input.title,
      description: input.description,
      locale: openGraphLocale(input.locale),
      alternateLocale: input.locales.filter((item) => item !== input.locale).map(openGraphLocale),
      url: './',
      images: [image],
    },
    twitter: {
      card: 'summary',
      title: input.title,
      description: input.description,
      images: [image],
    },
  };
}
