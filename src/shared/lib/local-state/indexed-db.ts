import type { LocalStateStore, StoredRecord } from './types';

export const DB_NAME = 'template-state';
export const STORE_NAME = 'records';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB недоступен'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        if (dbPromise === opening) dbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        if (dbPromise === opening) dbPromise = null;
      };
      resolve(db);
    };
    request.onblocked = () => reject(new Error('IndexedDB заблокирован'));
    request.onerror = () => reject(request.error ?? new Error('Не удалось открыть IndexedDB'));
  });

  dbPromise = opening;
  void opening.catch(() => {
    if (dbPromise === opening) dbPromise = null;
  });
  return opening;
}

function isStoredRecord(value: unknown): value is StoredRecord<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'value' in value &&
    'updatedAt' in value &&
    typeof value.updatedAt === 'number'
  );
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Ошибка IndexedDB'));
  });
}

async function read<T>(key: string): Promise<StoredRecord<T> | null> {
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, 'readonly');
  const stored = await requestToPromise(tx.objectStore(STORE_NAME).get(key));
  return isStoredRecord(stored) ? (stored as StoredRecord<T>) : null;
}

async function write<T>(key: string, value: T): Promise<StoredRecord<T>> {
  const db = await openDb();
  const record: StoredRecord<T> = { value, updatedAt: Date.now() };
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Ошибка записи IndexedDB'));
    tx.objectStore(STORE_NAME).put(record, key);
  });
  return record;
}

/** База `template-state`, отдельно от хешей service worker. */
export const indexedDbStore: LocalStateStore = { read, write };
