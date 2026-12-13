import { describe, expect, it } from 'vitest';

import { createMemoryStore } from './memory';
import { loadLocalFirst } from './sync';
import type { LoadSnapshot } from './types';

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('loadLocalFirst', () => {
  it('сначала отдаёт локальную копию, затем записывает ответ сервера', async () => {
    const store = createMemoryStore();
    await store.write('profile', 'local');
    const remote = deferred<string>();
    const snapshots: LoadSnapshot<string>[] = [];

    const pending = loadLocalFirst({
      key: 'profile',
      store,
      fetchRemote: () => remote.promise,
      onSnapshot: (snapshot) => snapshots.push(snapshot),
    });

    await viWait();
    expect(snapshots.map((snapshot) => snapshot.value)).toEqual(['local']);
    expect(snapshots[0]?.source).toBe('local');

    remote.resolve('server');
    await expect(pending).resolves.toEqual({ error: null });

    expect(snapshots.map((snapshot) => snapshot.source)).toEqual(['local', 'remote']);
    expect(snapshots[1]?.value).toBe('server');
    await expect(store.read<string>('profile')).resolves.toMatchObject({ value: 'server' });
  });

  it('без локальной копии ждёт сервер', async () => {
    const store = createMemoryStore();
    const snapshots: LoadSnapshot<string>[] = [];

    await loadLocalFirst({
      key: 'profile',
      store,
      fetchRemote: () => Promise.resolve('server'),
      onSnapshot: (snapshot) => snapshots.push(snapshot),
    });

    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({ value: 'server', source: 'remote' });
  });

  it('оставляет локальную копию, если сервер недоступен', async () => {
    const store = createMemoryStore();
    await store.write('profile', 'local');
    const snapshots: LoadSnapshot<string>[] = [];

    const result = await loadLocalFirst({
      key: 'profile',
      store,
      fetchRemote: () => Promise.reject(new Error('offline')),
      onSnapshot: (snapshot) => snapshots.push(snapshot),
    });

    expect(result.error).toBeInstanceOf(Error);
    expect(snapshots).toEqual([expect.objectContaining({ value: 'local', source: 'local' })]);
    await expect(store.read<string>('profile')).resolves.toMatchObject({ value: 'local' });
  });

  it('не записывает устаревший ответ сервера поверх более новой локальной записи', async () => {
    const store = createMemoryStore();
    await store.write('profile', 'local');
    const remote = deferred<string>();
    let current = true;

    const pending = loadLocalFirst({
      key: 'profile',
      store,
      fetchRemote: () => remote.promise,
      isCurrent: () => current,
      onSnapshot: () => undefined,
    });

    await viWait();
    current = false;
    await store.write('profile', 'newer');
    remote.resolve('stale-server');
    await pending;

    await expect(store.read<string>('profile')).resolves.toMatchObject({ value: 'newer' });
  });
});

function viWait(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}
