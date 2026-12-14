/** @vitest-environment node */

import { cookies, headers } from 'next/headers';
import { connection } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import manifest from './manifest';

vi.mock('next/headers', () => ({
  cookies: vi.fn(),
  headers: vi.fn(),
}));

vi.mock('next/server', async () => {
  const actual = await vi.importActual('next/server');
  return {
    ...(typeof actual === 'object' && actual !== null ? actual : {}),
    connection: vi.fn(async () => undefined),
  };
});

function mockRequest(input: { cookieLocale?: string; acceptLanguage?: string | null }) {
  vi.mocked(cookies).mockResolvedValue({
    get: (name: string) =>
      name === 'NEXT_LOCALE' && input.cookieLocale ? { name, value: input.cookieLocale } : undefined,
  } as Awaited<ReturnType<typeof cookies>>);
  vi.mocked(headers).mockResolvedValue({
    get: (name: string) => (name === 'accept-language' ? (input.acceptLanguage ?? null) : null),
  } as Awaited<ReturnType<typeof headers>>);
}

describe('manifest', () => {
  beforeEach(() => {
    vi.mocked(connection).mockClear();
  });

  it('ставит start_url по языку запроса', async () => {
    mockRequest({ acceptLanguage: 'en-US,en;q=0.9' });
    await expect(manifest()).resolves.toMatchObject({ start_url: '/en', lang: 'en', scope: '/', id: '/' });

    mockRequest({ cookieLocale: 'ru', acceptLanguage: 'en' });
    await expect(manifest()).resolves.toMatchObject({ start_url: '/ru', lang: 'ru' });

    mockRequest({ acceptLanguage: 'de' });
    await expect(manifest()).resolves.toMatchObject({ start_url: '/ru', lang: 'ru' });

    expect(connection).toHaveBeenCalledTimes(3);
  });

  it('даёт 512 и как any, и как maskable, чтобы знак был на splash Android', async () => {
    mockRequest({ acceptLanguage: 'ru' });
    const result = await manifest();
    expect(result.icons).toEqual([
      { src: '/icon/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon/512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ]);
  });
});
