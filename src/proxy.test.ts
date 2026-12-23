// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, expect, it, vi } from 'vitest';

import proxy, { config } from './proxy';

afterEach(() => {
  vi.unstubAllEnvs();
});

function document(path: string, accept = 'text/html') {
  return new NextRequest('http://localhost' + path, { headers: { accept } });
}

it('держит HTML оболочки в кэше браузера месяц', () => {
  vi.stubEnv('NODE_ENV', 'production');
  const response = proxy(document('/ru'));
  expect(response.headers.get('Cache-Control')).toBe('private, max-age=2592000, stale-while-revalidate=2592000');
  expect(proxy(document('/en/login')).headers.get('Cache-Control')).toBe(
    'private, max-age=2592000, stale-while-revalidate=2592000',
  );
});

it('не прогоняет журнал ошибок через middleware локали', () => {
  expect(config.matcher.join('\n')).toContain('error-reports');
});

it('не кэширует HTML в dev, RSC и чужие адреса', () => {
  vi.stubEnv('NODE_ENV', 'development');
  expect(proxy(document('/ru')).headers.get('Cache-Control')).toBeNull();
  vi.stubEnv('NODE_ENV', 'production');
  expect(proxy(document('/ru', 'text/x-component')).headers.get('Cache-Control')).toBeNull();
  expect(proxy(document('/ru?q=1')).headers.get('Cache-Control')).toBeNull();
  expect(proxy(document('/ru/unknown')).headers.get('Cache-Control')).toBeNull();
});
