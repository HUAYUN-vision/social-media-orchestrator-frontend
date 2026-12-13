import type { LoadSnapshot, LocalStateStore } from './types';

const tails = new Map<string, Promise<void>>();

/** Сериализует записи одного ключа, чтобы ответ сервера не затёр более новую локальную запись. */
export function enqueueKey<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = tails.get(key) ?? Promise.resolve();
  const run = previous.then(task, task);
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  tails.set(key, settled);
  void settled.then(() => {
    if (tails.get(key) === settled) tails.delete(key);
  });
  return run;
}

export type LoadLocalFirstOptions<T> = {
  key: string;
  store: LocalStateStore;
  fetchRemote: () => Promise<T>;
  onSnapshot: (snapshot: LoadSnapshot<T>) => void;
  /** false — запрос устарел (другая запись или смена ключа), ответ сервера в хранилище не пишем. */
  isCurrent?: () => boolean;
};

/**
 * Сначала отдаёт локальную копию, затем подменяет её ответом сервера.
 * Успешный ответ записывается в хранилище. Ошибка сети локальную копию не стирает.
 */
export async function loadLocalFirst<T>(options: LoadLocalFirstOptions<T>): Promise<{ error: unknown | null }> {
  const { key, store, fetchRemote, onSnapshot, isCurrent } = options;
  const current = () => isCurrent?.() !== false;

  const local = await store.read<T>(key);
  if (!current()) return { error: null };
  if (local) onSnapshot({ value: local.value, source: 'local', updatedAt: local.updatedAt });

  try {
    const remote = await fetchRemote();
    const saved = await enqueueKey(key, () => (current() ? store.write(key, remote) : Promise.resolve(null)));
    if (!saved || !current()) return { error: null };
    onSnapshot({ value: saved.value, source: 'remote', updatedAt: saved.updatedAt });
    return { error: null };
  } catch (error) {
    return { error: current() ? error : null };
  }
}
