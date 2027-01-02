'use client';

import { useLocale } from 'next-intl';
import { useEffect, type ReactNode } from 'react';

import { getPathname, useRouter } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { useOnline } from '@/pwa/use-online';
import { RequestProgress } from '@/shared/ui/RequestProgress';

import { useSession } from './SessionProvider';

/** Куда увести гостя. Без сети нужен полный адрес: клиентский переход просит RSC и не сходит со страницы. */
export function guestExit(online: boolean, locale: Locale) {
  if (!online) return { mode: 'document' as const, href: getPathname({ href: '/login', locale }) };
  return { mode: 'client' as const, href: '/login' };
}

/** Страницы под /profile только для вошедшего пользователя. */
export function RequireSession({ children }: { children: ReactNode }) {
  const { user, restoring } = useSession();
  const locale = useLocale();
  const online = useOnline();
  const router = useRouter();
  const allowed = restoring || !!user;

  useEffect(() => {
    if (allowed) return;
    const exit = guestExit(online, locale);
    if (exit.mode === 'document') location.replace(exit.href);
    else router.replace(exit.href);
  }, [allowed, locale, online, router]);

  if (!allowed)
    return (
      <main aria-busy="true">
        <RequestProgress />
      </main>
    );
  return children;
}
