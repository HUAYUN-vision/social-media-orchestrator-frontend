/** @vitest-environment node */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { registerServerSink, reportError } from './report-error';

describe('reportError на сервере', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('добавляет стек и не подставляет путь браузера', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('query failed');
    Object.assign(error, { digest: 'srv-1' });

    reportError(error, { method: 'POST', routeType: 'route' });

    const line = vi.mocked(console.error).mock.calls[0]?.[0];
    const report = JSON.parse(String(line)) as Record<string, unknown>;

    expect(report).toMatchObject({
      message: 'query failed',
      digest: 'srv-1',
      method: 'POST',
      routeType: 'route',
    });
    expect(report.stack).toEqual(expect.stringContaining('query failed'));
    expect(report).not.toHaveProperty('path');
  });

  it('передаёт в журнал путь без query и вход без секрета', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const sink = vi.fn();
    registerServerSink(sink);

    reportError(Object.assign(new Error('query failed'), { digest: 'srv-1' }), {
      path: '/ru/orders?token=secret',
      method: 'POST',
      routeType: 'route',
      component: 'OrdersPage',
      functionName: 'loadOrders',
      input: { id: '1', password: 'hunter2' },
    });

    expect(sink).toHaveBeenCalledOnce();
    expect(sink.mock.calls[0]?.[0]).toMatchObject({
      source: 'frontend',
      runtime: 'server',
      message: 'query failed',
      digest: 'srv-1',
      path: '/ru/orders',
      component: 'OrdersPage',
      functionName: 'loadOrders',
      input: { id: '1', password: '[redacted]' },
    });
    registerServerSink(undefined);
  });
});
