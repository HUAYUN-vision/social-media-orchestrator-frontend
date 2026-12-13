import type { Instrumentation } from 'next';

import { reportError } from '@/shared/lib/report-error';

// Серверные ошибки рендера, route handler, server action и proxy приходят сюда уже с digest.
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  reportError(error, {
    path: request.path,
    method: request.method,
    routePath: context.routePath,
    routeType: context.routeType,
  });
};
