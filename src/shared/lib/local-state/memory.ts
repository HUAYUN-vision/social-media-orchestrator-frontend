import type { LocalStateStore, StoredRecord } from './types';

/** Память вместо IndexedDB. Для тестов, в браузере не используется. */
export function createMemoryStore(): LocalStateStore {
  const records = new Map<string, StoredRecord<unknown>>();

  return {
    async read<T>(key: string): Promise<StoredRecord<T> | null> {
      const record = records.get(key);
      return record ? (record as StoredRecord<T>) : null;
    },
    async write<T>(key: string, value: T): Promise<StoredRecord<T>> {
      const record = { value, updatedAt: Date.now() };
      records.set(key, record);
      return record;
    },
  };
}
