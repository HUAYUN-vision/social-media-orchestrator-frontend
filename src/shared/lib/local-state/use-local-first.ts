'use client';

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';

import { indexedDbStore } from './indexed-db';
import { enqueueKey, loadLocalFirst } from './sync';
import type { LoadSource, LocalStateStore, StoredRecord } from './types';

export type UseLocalFirstOptions<T> = {
  store?: LocalStateStore;
  /** Чтение, начатое до гидратации. При refresh хранилище читается заново. */
  preload?: { key: string; record?: StoredRecord<T> | null; ready: Promise<StoredRecord<T> | null> };
  /** После локальной записи отправляет значение на сервер. Ответ снова пишется в IndexedDB. */
  pushRemote?: (value: T) => Promise<T>;
};

type RecordState<T> = {
  key: string;
  value: T;
  source: LoadSource;
  updatedAt: number;
};

type PhaseState = {
  key: string;
  pending: boolean;
  syncing: boolean;
  error: unknown;
};

/**
 * Значение сначала берётся из IndexedDB, затем обновляется с сервера.
 * `save` пишет в IndexedDB сразу, не дожидаясь сети.
 * `syncing` остаётся истинным, пока не завершился текущий запрос к серверу.
 */
export function useLocalFirst<T>(
  key: string,
  fetchRemote: (local?: T) => Promise<T>,
  options?: UseLocalFirstOptions<T>,
) {
  const store = options?.store ?? indexedDbStore;
  const fetchRemoteRef = useRef(fetchRemote);
  const pushRemoteRef = useRef(options?.pushRemote);
  const [revision, bump] = useReducer((version: number) => version + 1, 0);
  const requestId = useRef(0);

  useLayoutEffect(() => {
    fetchRemoteRef.current = fetchRemote;
    pushRemoteRef.current = options?.pushRemote;
  }, [fetchRemote, options?.pushRemote]);

  const [preload] = useState(options?.preload);
  const [record, setRecord] = useState<RecordState<T> | null>(() =>
    preload?.key === key && preload.record ? { key, source: 'local', ...preload.record } : null,
  );
  const [phase, setPhase] = useState<PhaseState>({ key: '', pending: true, syncing: true, error: null });
  const refresh = useCallback(() => {
    // Иначе ответ предыдущего запроса успевает погасить индикатор нового.
    requestId.current += 1;
    setPhase((current) => ({ ...current, syncing: true }));
    bump();
  }, []);

  const visible = record?.key === key ? record : null;
  const pending = phase.key !== key || phase.pending;
  const syncing = phase.key !== key || phase.syncing;
  const error = phase.key === key ? phase.error : null;

  useEffect(() => {
    const id = ++requestId.current;
    let active = true;
    const isCurrent = () => active && requestId.current === id;

    void loadLocalFirst({
      key,
      store,
      initialRead: revision === 0 && preload?.key === key ? preload.ready : undefined,
      fetchRemote: (local) => fetchRemoteRef.current(local),
      isCurrent,
      onSnapshot: (snapshot) => {
        if (!isCurrent()) return;
        setRecord({ key, value: snapshot.value, source: snapshot.source, updatedAt: snapshot.updatedAt });
      },
    }).then((result) => {
      if (!isCurrent()) return;
      setPhase({ key, pending: false, syncing: false, error: result.error });
    });
    return () => {
      active = false;
    };
  }, [key, store, revision, preload]);

  const save = useCallback(
    async (next: T) => {
      const id = ++requestId.current;
      const isCurrent = () => requestId.current === id;

      await enqueueKey(key, async () => {
        const saved = await store.write(key, next);
        if (!isCurrent()) return;
        setRecord({ key, value: saved.value, source: 'local', updatedAt: saved.updatedAt });
        setPhase({ key, pending: false, syncing: false, error: null });
      });
      if (!isCurrent()) return;

      const pushRemote = pushRemoteRef.current;
      if (!pushRemote) return;

      setPhase({ key, pending: false, syncing: true, error: null });
      try {
        const remote = await pushRemote(next);
        if (!isCurrent()) return;
        await enqueueKey(key, async () => {
          if (!isCurrent()) return;
          const synced = await store.write(key, remote);
          if (!isCurrent()) return;
          setRecord({ key, value: synced.value, source: 'remote', updatedAt: synced.updatedAt });
          setPhase({ key, pending: false, syncing: false, error: null });
        });
      } catch (caught) {
        if (!isCurrent()) return;
        setPhase({ key, pending: false, syncing: false, error: caught });
      }
    },
    [key, setPhase, store],
  );

  return {
    value: visible?.value,
    source: visible?.source ?? null,
    updatedAt: visible?.updatedAt ?? null,
    error,
    pending,
    syncing,
    save,
    refresh,
  };
}
