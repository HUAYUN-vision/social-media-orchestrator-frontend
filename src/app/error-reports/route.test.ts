/** @vitest-environment node */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeErrorLog, listErrorEvents } from '@/shared/lib/error-log.server';

import { POST } from './route';

vi.mock('next/server', async () => {
  const actual = await vi.importActual('next/server');
  return {
    ...(typeof actual === 'object' && actual !== null ? actual : {}),
    connection: vi.fn(async () => undefined),
  };
});

const root = mkdtempSync(join(tmpdir(), 'smo-error-route-'));
const previousPath = process.env.ERROR_DB_PATH;
const previousToken = process.env.ERROR_INGEST_TOKEN;

beforeAll(() => {
  process.env.ERROR_DB_PATH = join(root, 'errors.sqlite');
});

beforeEach(() => {
  delete process.env.ERROR_INGEST_TOKEN;
});

afterAll(() => {
  closeErrorLog();
  if (previousPath === undefined) delete process.env.ERROR_DB_PATH;
  else process.env.ERROR_DB_PATH = previousPath;
  if (previousToken === undefined) delete process.env.ERROR_INGEST_TOKEN;
  else process.env.ERROR_INGEST_TOKEN = previousToken;
  rmSync(root, { recursive: true, force: true });
});

function post(body: unknown, headers: Record<string, string> = {}, origin = 'http://localhost:3000') {
  const requestHeaders = new Headers({
    'content-type': 'application/json',
    host: 'localhost:3000',
    ...headers,
  });
  if (origin) requestHeaders.set('origin', origin);
  return new NextRequest('http://localhost:3000/error-reports', {
    method: 'POST',
    headers: requestHeaders,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('POST /error-reports', () => {
  it('сохраняет отчёт браузера и вырезает секрет из входа', async () => {
    const response = await POST(
      post({
        message: 'render failed',
        component: 'ProfileForm',
        functionName: 'save',
        input: { name: 'Ada', token: 'secret' },
        source: 'backend',
      }),
    );

    expect(response.status).toBe(204);
    const row = listErrorEvents().find((event) => event.message === 'render failed');
    expect(row).toMatchObject({
      source: 'frontend',
      runtime: 'browser',
      component: 'ProfileForm',
      functionName: 'save',
      input: { name: 'Ada', token: '[redacted]' },
    });
  });

  it('принимает отчёт бэка с токеном и отклоняет чужой Origin', async () => {
    process.env.ERROR_INGEST_TOKEN = 'ingest-token';
    const denied = await POST(
      post({ message: 'nope', source: 'backend', runtime: 'server' }, { host: 'localhost:3000' }, 'https://evil.test'),
    );
    expect(denied.status).toBe(403);

    const accepted = await POST(
      post(
        {
          message: 'backend failed',
          source: 'backend',
          runtime: 'server',
          origin: 'http',
          component: 'ItemsController',
          functionName: 'create',
        },
        { 'x-error-token': 'ingest-token', 'x-forwarded-for': '10.0.0.8' },
        '',
      ),
    );
    expect(accepted.status).toBe(204);
    expect(listErrorEvents().find((event) => event.message === 'backend failed')).toMatchObject({
      source: 'backend',
      runtime: 'server',
      component: 'ItemsController',
      functionName: 'create',
    });
  });

  it('отклоняет пустое тело и слишком большой отчёт', async () => {
    expect((await POST(post('not-json'))).status).toBe(400);
    expect((await POST(post({ component: 'Alone' }))).status).toBe(400);
    const huge = post({ message: 'x'.repeat(9000) }, { 'content-length': '9000', 'x-forwarded-for': '10.0.0.9' });
    expect((await POST(huge)).status).toBe(413);
    expect((await POST(post({ message: 'я'.repeat(4000) }))).status).toBe(413);
  });
});
