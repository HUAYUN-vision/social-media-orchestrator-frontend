import { pathWithoutSearch, redact, redactString } from './error-redact';

export const errorSources = ['frontend', 'backend'] as const;
export const errorRuntimes = ['browser', 'server'] as const;
export const errorOrigins = ['boundary', 'request', 'window', 'rejection', 'catch', 'http', 'telegram'] as const;

export type ErrorSource = (typeof errorSources)[number];
export type ErrorRuntime = (typeof errorRuntimes)[number];
export type ErrorOrigin = (typeof errorOrigins)[number];

// Поля совпадают с колонками error_events и с телом POST /error-reports.
// Бэкенд пишет в ту же таблицу: имена полей менять только вместе с ним.
export type ErrorEvent = {
  source: ErrorSource;
  runtime: ErrorRuntime;
  origin: ErrorOrigin;
  name?: string;
  message: string;
  stack?: string;
  digest?: string;
  component?: string;
  functionName?: string;
  method?: string;
  path?: string;
  routePath?: string;
  routeType?: string;
  statusCode?: number;
  input?: unknown;
  userId?: string;
};

const SKIP_FRAME = /reportError|normalizeErrorEvent|node:internal|node:sqlite/;

export function functionFromStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  for (const line of stack.split('\n')) {
    const match = /^\s*at\s+(?:async\s+)?(.+?)\s+(?:\(|$)/.exec(line);
    const name = match?.[1]?.trim();
    if (!name || SKIP_FRAME.test(name)) continue;
    if (name.startsWith('http://') || name.startsWith('https://')) continue;
    return clip(redactString(name), 200);
  }
  return undefined;
}

export function normalizeErrorEvent(raw: Partial<ErrorEvent>): ErrorEvent {
  const source: ErrorSource = raw.source === 'backend' ? 'backend' : 'frontend';
  const runtime: ErrorRuntime = raw.runtime === 'server' ? 'server' : 'browser';
  const origin: ErrorOrigin = errorOrigins.includes(raw.origin as ErrorOrigin) ? (raw.origin as ErrorOrigin) : 'catch';
  const stack = clip(typeof raw.stack === 'string' ? redactString(raw.stack) : undefined, 8000);
  const message = clip(
    typeof raw.message === 'string' && raw.message.trim() ? redactString(raw.message.trim()) : undefined,
    2000,
  );
  return {
    source,
    runtime,
    origin,
    message: message ?? 'Unknown error',
    name: clip(typeof raw.name === 'string' ? raw.name : undefined, 200),
    stack,
    digest: clip(typeof raw.digest === 'string' ? raw.digest : undefined, 200),
    component: clip(typeof raw.component === 'string' ? raw.component : undefined, 200),
    functionName:
      clip(typeof raw.functionName === 'string' ? raw.functionName : undefined, 200) ?? functionFromStack(stack),
    method: clip(typeof raw.method === 'string' ? raw.method : undefined, 16),
    path: cleanPath(raw.path),
    routePath: cleanPath(raw.routePath),
    routeType: clip(typeof raw.routeType === 'string' ? raw.routeType : undefined, 40),
    statusCode:
      typeof raw.statusCode === 'number' && raw.statusCode >= 100 && raw.statusCode <= 599
        ? Math.trunc(raw.statusCode)
        : undefined,
    input: raw.input === undefined ? undefined : redact(raw.input),
    userId: typeof raw.userId === 'string' && /^[A-Za-z0-9:_-]{1,64}$/.test(raw.userId) ? raw.userId : undefined,
  };
}

function cleanPath(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  return clip(redactString(pathWithoutSearch(value)), 500);
}

function clip(value: string | undefined, max: number): string | undefined {
  if (!value) return undefined;
  if (value.length <= max) return value;
  return value.slice(0, max) + '…';
}
