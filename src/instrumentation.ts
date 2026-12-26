import type { Instrumentation } from 'next';

import { registerServerSink, reportError } from '@/shared/lib/report-error';

// Журнал на node:sqlite. В edge-runtime файла нет, там остаётся только строка в консоли.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'edge') return;
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.TELEGRAM_API_ID) {
    const { startTelegram } = await import('@/auth/server/social');
    startTelegram();
  }
  const { recordError } = await import('@/shared/lib/error-log.server');
  registerServerSink((event) => recordError(event));
}

// Серверные ошибки рендера, route handler, server action и proxy приходят сюда уже с digest.
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  reportError(error, {
    path: request.path,
    method: request.method,
    routePath: context.routePath,
    routeType: context.routeType,
    origin: 'request',
    component: context.routePath,
    input: {
      routerKind: context.routerKind,
      renderSource: context.renderSource,
      revalidateReason: context.revalidateReason,
    },
  });
};
