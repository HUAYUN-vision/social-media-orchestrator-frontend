import { connection, NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { errorOrigins, errorRuntimes, errorSources, normalizeErrorEvent } from '@/shared/lib/error-event';
import { recordError } from '@/shared/lib/error-log.server';

const noStore = { 'Cache-Control': 'private, no-store' };
const MAX_BODY = 8000;
const LIMIT = 30;
const WINDOW_MS = 60_000;

const hits = new Map<string, { count: number; reset: number }>();

const bodySchema = z.object({
  source: z.enum(errorSources).optional(),
  runtime: z.enum(errorRuntimes).optional(),
  origin: z.enum(errorOrigins).optional(),
  name: z.string().optional(),
  message: z.string().optional(),
  stack: z.string().optional(),
  digest: z.string().optional(),
  component: z.string().optional(),
  functionName: z.string().optional(),
  method: z.string().optional(),
  path: z.string().optional(),
  routePath: z.string().optional(),
  routeType: z.string().optional(),
  statusCode: z.number().optional(),
  input: z.unknown().optional(),
  userId: z.string().optional(),
});

// Браузер шлёт ошибки сюда же. Бэкенд может прислать свою запись с x-error-token.
// Чужой сайт не пишет в журнал: Origin должен совпасть с Host, запрос без Origin в production требует токен.
export async function POST(request: NextRequest) {
  await connection();
  if (!authorized(request)) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403, headers: noStore });
  }
  if (tooLarge(request.headers.get('content-length'))) {
    return NextResponse.json({ message: 'Payload too large' }, { status: 413, headers: noStore });
  }
  if (limited(clientIp(request))) {
    return NextResponse.json({ message: 'Too many errors' }, { status: 429, headers: noStore });
  }

  const text = await request.text();
  if (text.length > MAX_BODY) {
    return NextResponse.json({ message: 'Payload too large' }, { status: 413, headers: noStore });
  }

  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch {
    return NextResponse.json({ message: 'Invalid error report' }, { status: 400, headers: noStore });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success || !parsed.data.message) {
    return NextResponse.json({ message: 'Invalid error report' }, { status: 400, headers: noStore });
  }

  const backend = parsed.data.source === 'backend' && tokenOk(request);
  recordError(
    normalizeErrorEvent({
      ...parsed.data,
      source: backend ? 'backend' : 'frontend',
      runtime: backend && parsed.data.runtime === 'server' ? 'server' : 'browser',
    }),
  );
  return new NextResponse(null, { status: 204, headers: noStore });
}

function authorized(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (origin) {
    const host = request.headers.get('host');
    if (!host) return false;
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return tokenOk(request);
}

function tokenOk(request: NextRequest): boolean {
  const configured = process.env.ERROR_INGEST_TOKEN;
  if (configured) return request.headers.get('x-error-token') === configured;
  // Браузер всегда шлёт Origin, поэтому без токена он не может назваться бэком.
  // В production запрос без Origin отклоняется выше, если токен не задан.
  return process.env.NODE_ENV !== 'production' && !request.headers.get('origin');
}

function tooLarge(length: string | null): boolean {
  if (!length) return false;
  const size = Number(length);
  return Number.isFinite(size) && size > MAX_BODY;
}

function clientIp(request: NextRequest): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'local';
}

function limited(ip: string): boolean {
  const now = Date.now();
  const slot = hits.get(ip);
  if (!slot || now > slot.reset) {
    if (hits.size > 1000) hits.clear();
    hits.set(ip, { count: 1, reset: now + WINDOW_MS });
    return false;
  }
  slot.count += 1;
  return slot.count > LIMIT;
}
