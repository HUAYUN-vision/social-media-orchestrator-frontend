'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';

import { readErrorDigest, reportError } from '@/shared/lib/report-error';
import { ErrorScreen } from '@/shared/ui/ErrorScreen';

// error.tsx обязан быть клиентским: retry() повторно запрашивает сегмент.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('Error');
  const digest = readErrorDigest(error);

  useEffect(() => {
    reportError(error, { origin: 'boundary', component: 'ErrorPage' });
  }, [error]);

  return (
    <ErrorScreen
      title={t('title')}
      reference={digest === undefined ? undefined : t('reference', { digest })}
      retryLabel={t('retry')}
      onRetry={retry}
    />
  );
}
