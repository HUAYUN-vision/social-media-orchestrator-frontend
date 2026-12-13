export type ErrorReportContext = {
  path?: string;
  method?: string;
  routePath?: string;
  routeType?: string;
};

type ErrorDetails = {
  message: string;
  digest?: string;
};

function errorDetails(error: unknown): ErrorDetails {
  if (typeof error === 'string') {
    return { message: error.length > 0 ? error : 'Unknown error' };
  }

  if (typeof error === 'number' || typeof error === 'boolean' || typeof error === 'bigint') {
    return { message: String(error) };
  }

  if (typeof error === 'object' && error !== null) {
    const record = error as { message?: unknown; digest?: unknown };
    const message = typeof record.message === 'string' && record.message.length > 0 ? record.message : 'Unknown error';
    const digest = typeof record.digest === 'string' && record.digest.length > 0 ? record.digest : undefined;
    return digest === undefined ? { message } : { message, digest };
  }

  return { message: 'Unknown error' };
}

export function readErrorDigest(error: unknown): string | undefined {
  return errorDetails(error).digest;
}

// В query бывают токены. В лог и на экран попадает только путь.
function pathWithoutSearch(path: string): string {
  const query = path.indexOf('?');
  const hash = path.indexOf('#');
  let end = path.length;
  if (query !== -1) end = Math.min(end, query);
  if (hash !== -1) end = Math.min(end, hash);
  return path.slice(0, end);
}

function browserPath(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.location.pathname;
}

// Одна строка JSON: её пишут и серверный onRequestError, и клиентские границы.
// Стек есть только на сервере. В браузер Next уже отдал урезанное сообщение, а заголовки запроса не логируем.
export function reportError(error: unknown, context: ErrorReportContext = {}): void {
  const details = errorDetails(error);
  const pathSource = context.path ?? browserPath();
  const path = pathSource === undefined ? undefined : pathWithoutSearch(pathSource);
  const stack = typeof window === 'undefined' && error instanceof Error && error.stack ? error.stack : undefined;

  const report: Record<string, string> = { message: details.message };
  if (details.digest !== undefined) report.digest = details.digest;
  if (path !== undefined && path.length > 0) report.path = path;
  if (context.method !== undefined) report.method = context.method;
  if (context.routePath !== undefined) report.routePath = context.routePath;
  if (context.routeType !== undefined) report.routeType = context.routeType;
  if (stack !== undefined) report.stack = stack;

  console.error(JSON.stringify(report));
}
