import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { sessionBootstrap, showInitialAccount } from '@/auth/session-bootstrap';
import { SessionProvider } from '@/auth/SessionProvider';
import { routing } from '@/i18n/routing';
import { resolveSiteOrigin } from '@/shared/config/site-origin';
import { socialMetadata } from '@/shared/config/social-metadata';
import { Header } from '@/shared/ui/Header';

import { AppleLaunchHead } from '../apple-launch-head';
import '../globals.css';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0a0a0a' },
  ],
};

export async function generateMetadata({ params }: LayoutProps<'/[locale]'>): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};

  const t = await getTranslations({ locale, namespace: 'Metadata' });
  const title = t('title');
  const headerList = await headers();
  const origin = resolveSiteOrigin({
    siteUrl: process.env.SITE_URL,
    host: headerList.get('host'),
    forwardedProto: headerList.get('x-forwarded-proto'),
  });

  return {
    title: { default: title, template: `%s | ${title}` },
    description: t('description'),
    // Манифест, capable и splash стоят в AppleLaunchHead. Отсюда они стримятся в body,
    // и iOS не показывает экран запуска.
    ...socialMetadata({
      origin,
      locale,
      title,
      description: t('description'),
      locales: routing.locales,
    }),
  };
}

/** Cache Components иначе не даёт читать Host в generateMetadata у статической страницы. */
async function SocialPreviewMarker() {
  await connection();
  return null;
}

export default async function LocaleLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();

  const t = await getTranslations({ locale, namespace: 'Metadata' });

  return (
    <html lang={locale}>
      <AppleLaunchHead title={t('title')} />
      <body>
        <script dangerouslySetInnerHTML={{ __html: sessionBootstrap }} />
        <Suspense fallback={null}>
          <SocialPreviewMarker />
        </Suspense>
        <NextIntlClientProvider>
          <SessionProvider>
            <Header />
            <script dangerouslySetInnerHTML={{ __html: showInitialAccount }} />
            {children}
          </SessionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
