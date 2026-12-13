import { describe, expect, it } from 'vitest';

import { securityHeaders } from './security-headers';

function header(dev: boolean, key: string): string {
  const value = securityHeaders({ dev }).find((item) => item.key === key)?.value;
  expect(value).toBeDefined();
  return value ?? '';
}

describe('securityHeaders', () => {
  it('ставит защитные заголовки на каждый ответ', () => {
    const keys = securityHeaders({ dev: false }).map((item) => item.key);

    expect(keys).toEqual([
      'Content-Security-Policy',
      'X-Frame-Options',
      'X-Content-Type-Options',
      'Referrer-Policy',
      'Permissions-Policy',
      'Strict-Transport-Security',
    ]);
    expect(header(false, 'X-Frame-Options')).toBe('DENY');
    expect(header(false, 'X-Content-Type-Options')).toBe('nosniff');
    expect(header(false, 'Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(header(false, 'Strict-Transport-Security')).toBe('max-age=63072000');
    expect(header(false, 'Permissions-Policy')).toContain('camera=()');
    expect(header(false, 'Permissions-Policy')).toContain('microphone=()');
    expect(header(false, 'Permissions-Policy')).toContain('geolocation=()');
  });

  it('разрешает свои скрипты, стили и service worker и запрещает встраивание', () => {
    const policy = header(false, 'Content-Security-Policy');

    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("script-src 'self' 'unsafe-inline'");
    expect(policy).toContain("script-src-attr 'none'");
    expect(policy).toContain("worker-src 'self'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).not.toContain('upgrade-insecure-requests');
    expect(policy).not.toContain("'unsafe-eval'");
  });

  it('в dev добавляет unsafe-eval для отладки React', () => {
    expect(header(true, 'Content-Security-Policy')).toContain("'unsafe-eval'");
  });
});
