/** @vitest-environment node */

import { connection } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from './route';

vi.mock('next/server', async () => {
  const actual = await vi.importActual('next/server');
  return {
    ...(typeof actual === 'object' && actual !== null ? actual : {}),
    connection: vi.fn(async () => undefined),
  };
});

describe('GET /health', () => {
  beforeEach(() => {
    vi.mocked(connection).mockClear();
  });

  it('отвечает ok и запрещает кэш', async () => {
    const response = await GET();

    expect(connection).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ status: 'ok' });
  });
});
