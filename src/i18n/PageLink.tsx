'use client';

import { useLocale } from 'next-intl';
import type { ComponentProps } from 'react';

import { useOnline } from '@/pwa/use-online';

import { getPathname, Link } from './navigation';
import type { Locale } from './routing';

type Props = ComponentProps<'a'> & { href: string; locale?: Locale };

/** Без сети сразу запрашиваем HTML из service worker, пропуская RSC-навигацию. */
export function PageLink({ href, locale, ...props }: Props) {
  const current = useLocale();
  const online = useOnline();
  if (!online) return <a {...props} href={getPathname({ href, locale: locale ?? current })} />;
  return <Link {...props} href={href} locale={locale} />;
}
