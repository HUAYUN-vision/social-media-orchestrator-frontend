'use client';

import { useEffect } from 'react';

import { readErrorDigest, reportError } from '@/shared/lib/report-error';
import { themeBootstrap } from '@/shared/theme/theme';
import { ErrorScreen } from '@/shared/ui/ErrorScreen';

import './globals.css';

// Граница корневого layout. next-intl здесь недоступен: провайдер локали живёт в layout и мог упасть вместе с ним.
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = readErrorDigest(error);

  useEffect(() => {
    reportError(error, { origin: 'boundary', component: 'GlobalError' });
  }, [error]);

  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
        <title>Что-то пошло не так / Something went wrong</title>
      </head>
      <body>
        <ErrorScreen
          title="Что-то пошло не так"
          description="Something went wrong"
          descriptionLang="en"
          reference={digest === undefined ? undefined : `Код / Reference: ${digest}`}
          retryLabel="Попробовать снова / Try again"
          onRetry={retry}
        />
      </body>
    </html>
  );
}
