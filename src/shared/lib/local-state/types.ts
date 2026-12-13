export type StoredRecord<T> = {
  value: T;
  updatedAt: number;
};

/** Хранилище одной записи по строковому ключу. Браузерная реализация — IndexedDB. */
export type LocalStateStore = {
  read<T>(key: string): Promise<StoredRecord<T> | null>;
  write<T>(key: string, value: T): Promise<StoredRecord<T>>;
};

export type LoadSource = 'local' | 'remote';

export type LoadSnapshot<T> = {
  value: T;
  source: LoadSource;
  updatedAt: number;
};
