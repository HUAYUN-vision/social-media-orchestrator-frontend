/** @vitest-environment node */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { closeErrorLog, errorLogLimits, listErrorEvents, recordError } from './error-log.server';

const root = mkdtempSync(join(tmpdir(), 'smo-error-log-'));
const previousPath = process.env.ERROR_DB_PATH;
const previousLimits = { ...errorLogLimits };

beforeAll(() => {
  process.env.ERROR_DB_PATH = join(root, 'errors.sqlite');
});

afterEach(() => {
  Object.assign(errorLogLimits, previousLimits);
});

afterAll(() => {
  closeErrorLog();
  if (previousPath === undefined) delete process.env.ERROR_DB_PATH;
  else process.env.ERROR_DB_PATH = previousPath;
  rmSync(root, { recursive: true, force: true });
});

describe('recordError', () => {
  it('пишет компонент, функцию и вход без секретов и без query', () => {
    recordError({
      source: 'frontend',
      runtime: 'server',
      origin: 'request',
      message: 'query failed',
      digest: 'digest-a',
      component: 'OrdersPage',
      functionName: 'loadOrders',
      method: 'POST',
      path: '/ru/orders?token=secret',
      routePath: '/[locale]/orders',
      routeType: 'render',
      input: { id: '7', password: 'hunter2' },
      userId: 'user-1',
    });

    const row = listErrorEvents().find((event) => event.digest === 'digest-a');
    expect(row).toMatchObject({
      source: 'frontend',
      runtime: 'server',
      origin: 'request',
      message: 'query failed',
      component: 'OrdersPage',
      functionName: 'loadOrders',
      method: 'POST',
      path: '/ru/orders',
      routePath: '/[locale]/orders',
      routeType: 'render',
      input: { id: '7', password: '[redacted]' },
      userId: 'user-1',
    });
    expect(JSON.stringify(row)).not.toContain('secret');
    expect(JSON.stringify(row)).not.toContain('hunter2');
  });

  it('склеивает повтор с тем же digest и не затирает уже записанный стек', () => {
    recordError({
      source: 'frontend',
      runtime: 'server',
      origin: 'request',
      message: 'merged',
      digest: 'digest-b',
      stack: 'Error: merged\n    at loadOrders (orders.ts:1:1)',
    });
    recordError({
      source: 'frontend',
      runtime: 'browser',
      origin: 'boundary',
      message: 'merged',
      digest: 'digest-b',
      component: 'ErrorPage',
      stack: 'Error: merged\n    at ErrorPage (error.tsx:1:1)',
    });

    const rows = listErrorEvents().filter((event) => event.digest === 'digest-b');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      runtime: 'server',
      component: 'ErrorPage',
      stack: expect.stringContaining('at loadOrders'),
    });
  });

  it('держит в таблице не больше заданного числа строк', () => {
    errorLogLimits.maxRows = 2;
    recordError({ source: 'frontend', runtime: 'server', origin: 'catch', message: 'old-row', functionName: 'a' });
    recordError({ source: 'frontend', runtime: 'server', origin: 'catch', message: 'mid-row', functionName: 'b' });
    recordError({ source: 'frontend', runtime: 'server', origin: 'catch', message: 'new-row', functionName: 'c' });

    const messages = listErrorEvents().map((event) => event.message);
    expect(messages.filter((message) => message === 'old-row')).toHaveLength(0);
    expect(messages).toContain('new-row');
    expect(listErrorEvents().length).toBeLessThanOrEqual(2);
  });
});
