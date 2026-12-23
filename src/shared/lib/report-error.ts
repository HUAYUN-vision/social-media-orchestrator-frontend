import { type ErrorEvent, type ErrorOrigin, normalizeErrorEvent } from './error-event';
import { pathWithoutSearch } from './error-redact';

export type ErrorReportContext = {
  path?: string;
  method?: string;
  routePath?: string;
  routeType?: string;
  component?: string;
  functionName?: string;
  input?: unknown;
  statusCode?: number;
  userId?: string;
  origin?: ErrorOrigin;
};

type ErrorDetails = {
  message: string;
  digest?: string;
  name?: string;
  stack?: string;
};

const SINK = Symbol.for('smo.errorLogSink');
const recentSends = new Map<string, number>();

type ErrorSink = (event: ErrorEvent) => void;

function errorDetails(error: unknown): ErrorDetails {
  if (typeof error === 'string') {
    return { message: error.length > 0 ? error : 'Unknown error' };
  }

  if (typeof error === 'number' || typeof error === 'boolean' || typeof error === 'bigint') {
    return { message: String(error) };
  }

  if (typeof error === 'object' && error !== null) {
    const record = error as {
      message?: unknown;
      digest?: unknown;
      name?: unknown;
      stack?: unknown;
      componentStack?: unknown;
    };
    const message = typeof record.message === 'string' && record.message.length > 0 ? record.message : 'Unknown error';
    const digest = typeof record.digest === 'string' && record.digest.length > 0 ? record.digest : undefined;
    const name = typeof record.name === 'string' && record.name.length > 0 ? record.name : undefined;
    const stack = typeof record.stack === 'string' && record.stack.length > 0 ? record.stack : undefined;
    const componentStack =
      typeof record.componentStack === 'string' && record.componentStack.length > 0 ? record.componentStack : undefined;
    const combined = [stack, componentStack].filter((part) => part !== undefined).join('\n');
    return {
      message,
      digest,
      name,
      stack: combined.length > 0 ? combined : undefined,
    };
  }

  return { message: 'Unknown error' };
}

export function readErrorDigest(error: unknown): string | undefined {
  return errorDetails(error).digest;
}

function browserPath(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.location.pathname;
}

// instrumentation.ts кладёт сюда запись в SQLite. Symbol общий для разных копий модуля в одном процессе.
export function registerServerSink(sink: ErrorSink | undefined): void {
  (globalThis as Record<symbol, ErrorSink | undefined>)[SINK] = sink;
}

function serverSink(): ErrorSink | undefined {
  return (globalThis as Record<symbol, ErrorSink | undefined>)[SINK];
}

// Одна строка JSON: её пишут и серверный onRequestError, и клиентские границы.
// Стек в консоли есть только на сервере. В браузер Next уже отдал урезанное сообщение, а заголовки запроса не логируем.
// Полная запись, включая стек браузера и входные данные без секретов, лежит в data/errors.sqlite.
export function reportError(error: unknown, context: ErrorReportContext = {}): void {
  const details = errorDetails(error);
  const pathSource = context.path ?? browserPath();
  const path = pathSource === undefined ? undefined : pathWithoutSearch(pathSource);
  const consoleStack = typeof window === 'undefined' && error instanceof Error && error.stack ? error.stack : undefined;

  const report: Record<string, string> = { message: details.message };
  if (details.digest !== undefined) report.digest = details.digest;
  if (path !== undefined && path.length > 0) report.path = path;
  if (context.method !== undefined) report.method = context.method;
  if (context.routePath !== undefined) report.routePath = context.routePath;
  if (context.routeType !== undefined) report.routeType = context.routeType;
  if (consoleStack !== undefined) report.stack = consoleStack;

  console.error(JSON.stringify(report));
  if (details.message === 'error log write failed') return;

  const event = normalizeErrorEvent({
    source: 'frontend',
    runtime: typeof window === 'undefined' ? 'server' : 'browser',
    origin: context.origin ?? 'catch',
    name: details.name,
    message: details.message,
    stack: details.stack,
    digest: details.digest,
    component: context.component,
    functionName: context.functionName,
    method: context.method,
    path,
    routePath: context.routePath,
    routeType: context.routeType,
    statusCode: context.statusCode,
    input: context.input,
    userId: context.userId,
  });
  if (recentlySent(event)) return;
  if (typeof window !== 'undefined') {
    sendBrowserReport(event);
    return;
  }
  serverSink()?.(event);
}

function recentlySent(event: ErrorEvent): boolean {
  const key = [event.digest ?? '', event.message, event.path ?? '', event.functionName ?? '', event.origin].join('\0');
  const now = Date.now();
  const previous = recentSends.get(key);
  recentSends.set(key, now);
  if (recentSends.size > 100) {
    for (const [item, at] of recentSends) {
      if (now - at > 10_000) recentSends.delete(item);
    }
  }
  return previous !== undefined && now - previous < 2000;
}

function sendBrowserReport(event: ErrorEvent): void {
  if (typeof fetch !== 'function') return;
  let body = JSON.stringify(event);
  if (body.length > 7000) {
    body = JSON.stringify({ ...event, stack: event.stack?.slice(0, 1500), input: undefined });
  }
  if (body.length > 7000) return;
  void fetch('/error-reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    keepalive: true,
  }).catch(() => undefined);
}
