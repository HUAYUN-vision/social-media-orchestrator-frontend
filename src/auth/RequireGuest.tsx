'use client';

import { useLocale } from 'next-intl';
import { useEffect, type ReactNode } from 'react';

import { getPathname, useRouter } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { useOnline } from '@/pwa/use-online';
import { RequestProgress } from '@/shared/ui/RequestProgress';

import { useSession } from './SessionProvider';

/** Куда увести вошедшего со страницы входа. Без сети нужен полный адрес: клиентский переход просит RSC и не сходит со страницы. */
export function signedInExit(online: boolean, locale: Locale) {
  if (!online) return { mode: 'document' as const, href: getPathname({ href: '/profile', locale }) };
  return { mode: 'client' as const, href: '/profile' };
}

/** Полная загрузка профиля. После входа cookie сессии уже есть, а состояние вкладки ещё старое. */
export function openProfile(locale: Locale) {
  location.replace(signedInExit(false, locale).href);
}

/** Страница входа только для гостя. HTML остаётся общим: сессию проверяет клиент. */
export function RequireGuest({ children, pending }: { children: ReactNode; pending?: ReactNode }) {
  const { user, restoring } = useSession();
  const locale = useLocale();
  const online = useOnline();
  const router = useRouter();
  const blocked = !restoring && !!user;

  useEffect(() => {
    if (!blocked) return;
    const exit = signedInExit(online, locale);
    if (exit.mode === 'document') location.replace(exit.href);
    else router.replace(exit.href);
  }, [blocked, locale, online, router]);

  if (restoring || blocked)
    return (
      pending ?? (
        <main aria-busy="true">
          <RequestProgress />
        </main>
      )
    );
  return children;
}
