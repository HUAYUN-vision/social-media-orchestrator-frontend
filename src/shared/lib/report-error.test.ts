import { afterEach, describe, expect, it, vi } from 'vitest';

import { readErrorDigest, reportError } from './report-error';

function loggedReport(): Record<string, unknown> {
  const line = vi.mocked(console.error).mock.calls[0]?.[0];
  expect(typeof line).toBe('string');
  return JSON.parse(String(line)) as Record<string, unknown>;
}

describe('reportError', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('пишет сообщение, digest и путь без query', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('database password leaked');
    Object.assign(error, { digest: 'abc123' });

    reportError(error, {
      path: '/ru/orders?token=secret#row',
      method: 'GET',
      routePath: '/[locale]/orders',
      routeType: 'render',
    });

    expect(loggedReport()).toEqual({
      message: 'database password leaked',
      digest: 'abc123',
      path: '/ru/orders',
      method: 'GET',
      routePath: '/[locale]/orders',
      routeType: 'render',
    });
    expect(JSON.stringify(loggedReport())).not.toContain('secret');
    expect(loggedReport()).not.toHaveProperty('stack');
  });

  it('без явного пути берёт pathname браузера', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    window.history.pushState({}, '', '/en/catalog?q=1');

    reportError(new Error('failed to render'));

    expect(loggedReport()).toMatchObject({
      message: 'failed to render',
      path: '/en/catalog',
    });
  });

  it('не выдумывает digest и сообщение для пустого значения', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    reportError('');
    expect(loggedReport()).toMatchObject({ message: 'Unknown error' });
    expect(loggedReport()).not.toHaveProperty('digest');

    vi.mocked(console.error).mockClear();
    reportError({ message: 'broken', digest: '' });
    expect(loggedReport()).toEqual(expect.objectContaining({ message: 'broken' }));
    expect(loggedReport()).not.toHaveProperty('digest');
  });
});

describe('readErrorDigest', () => {
  it('читает digest только как непустую строку', () => {
    const error = new Error('boom');
    Object.assign(error, { digest: 'digest-1' });

    expect(readErrorDigest(error)).toBe('digest-1');
    expect(readErrorDigest(new Error('boom'))).toBeUndefined();
    expect(readErrorDigest('boom')).toBeUndefined();
    expect(readErrorDigest(null)).toBeUndefined();
  });
});
