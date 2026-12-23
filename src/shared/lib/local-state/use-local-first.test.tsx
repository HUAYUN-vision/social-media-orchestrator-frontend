import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createMemoryStore } from './memory';
import { useLocalFirst } from './use-local-first';

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useLocalFirst', () => {
  it('показывает локальное значение до ответа сервера и затем заменяет его', async () => {
    const store = createMemoryStore();
    await store.write('profile', 'local');
    const remote = deferred<string>();

    const { result } = renderHook(() =>
      useLocalFirst('profile', () => remote.promise, {
        store,
      }),
    );

    await waitFor(() => expect(result.current.value).toBe('local'));
    expect(result.current.source).toBe('local');
    expect(result.current.pending).toBe(true);
    expect(result.current.syncing).toBe(true);

    await act(async () => {
      remote.resolve('server');
    });

    await waitFor(() => expect(result.current.value).toBe('server'));
    expect(result.current.source).toBe('remote');
    expect(result.current.pending).toBe(false);
    expect(result.current.syncing).toBe(false);
    expect(result.current.error).toBeNull();
    await expect(store.read<string>('profile')).resolves.toMatchObject({ value: 'server' });
  });

  it('save пишет в хранилище сразу и не даёт старому ответу сервера затереть запись', async () => {
    const store = createMemoryStore();
    await store.write('profile', 'local');
    const remote = deferred<string>();

    const { result } = renderHook(() =>
      useLocalFirst('profile', () => remote.promise, {
        store,
      }),
    );

    await waitFor(() => expect(result.current.value).toBe('local'));

    await act(async () => {
      await result.current.save('typed');
    });

    expect(result.current.value).toBe('typed');
    expect(result.current.source).toBe('local');
    await expect(store.read<string>('profile')).resolves.toMatchObject({ value: 'typed' });

    await act(async () => {
      remote.resolve('stale-server');
      await remote.promise;
    });

    expect(result.current.value).toBe('typed');
    await expect(store.read<string>('profile')).resolves.toMatchObject({ value: 'typed' });
  });

  it('после save отправляет значение на сервер и сохраняет ответ', async () => {
    const store = createMemoryStore();
    const remote = deferred<string>();
    const pushed: string[] = [];

    const { result } = renderHook(() =>
      useLocalFirst('profile', () => remote.promise, {
        store,
        pushRemote: async (value) => {
          pushed.push(value);
          return `${value}-from-server`;
        },
      }),
    );

    await act(async () => {
      remote.resolve('server');
    });
    await waitFor(() => expect(result.current.pending).toBe(false));

    await act(async () => {
      await result.current.save('typed');
    });

    expect(pushed).toEqual(['typed']);
    expect(result.current.value).toBe('typed-from-server');
    expect(result.current.source).toBe('remote');
    await expect(store.read<string>('profile')).resolves.toMatchObject({ value: 'typed-from-server' });
  });

  it('повторный запрос держит индикатор синхронизации, не стирая текущее значение', async () => {
    const store = createMemoryStore();
    await store.write('profile', 'local');
    let attempt = 0;
    const second = deferred<string>();

    const { result } = renderHook(() =>
      useLocalFirst('profile', () => {
        attempt += 1;
        return attempt === 1 ? Promise.resolve('server') : second.promise;
      }),
    );

    await waitFor(() => expect(result.current.syncing).toBe(false));
    expect(result.current.value).toBe('server');

    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.syncing).toBe(true));
    expect(result.current.value).toBe('server');

    await act(async () => {
      second.resolve('fresh');
    });
    await waitFor(() => expect(result.current.value).toBe('fresh'));
    expect(result.current.syncing).toBe(false);
  });
});
