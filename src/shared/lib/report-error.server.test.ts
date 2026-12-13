/** @vitest-environment node */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { reportError } from './report-error';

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
});
