import { DB_NAME, STORE_NAME } from '@/shared/lib/local-state/indexed-db';

import {
  accountKeyPrefix,
  photoDataPattern,
  profileCookie,
  promptPoints,
  providers,
  sessionKey,
  signedOut,
} from './model';

// Стартует до разбора шапки. В общий HTML попадают только константы приложения.
export const sessionBootstrap = `(() => {
  const prefix = '${profileCookie}=';
  const profile = () => document.cookie.split('; ').find(c => c.startsWith(prefix))?.slice(prefix.length);
  const id = profile();
  if (!id || id === '${signedOut}') return;

  const gate = document.createElement('style');
  // Фон body остаётся: visibility на самом body прячет его, и статус-бар iOS белеет.
  gate.textContent = 'body > * { visibility: hidden }';
  document.head.append(gate);
  const timer = setTimeout(() => gate.remove(), 200);
  const preload = window.smoSession = { key: '${sessionKey}' };
  const account = window.smoAccount = { key: '${accountKeyPrefix}' + id };
  preload.ready = new Promise((resolve) => {
    const request = indexedDB.open('${DB_NAME}');
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = request.onblocked = () => resolve(null);
    request.onsuccess = () => {
      const db = request.result;
      const read = (key) => new Promise((done) => {
        try {
          const query = db.transaction('${STORE_NAME}').objectStore('${STORE_NAME}').get(key);
          query.onsuccess = () => done(query.result ?? null);
          query.onerror = () => done(null);
        } catch {
          done(null);
        }
      });
      Promise.all([read(preload.key), read(account.key)]).then((found) => {
        db.close();
        resolve(found);
      });
    };
  }).catch(() => null).then((found) => {
    const record = found?.[0] ?? null;
    const stored = found?.[1] ?? null;
    const user = record?.value?.user;
    const valid = (provider) => ${JSON.stringify(providers)}.includes(provider);
    if (typeof record?.updatedAt === 'number' && Array.isArray(record.value?.providers) &&
        record.value.providers.every(valid) && user?.id === id && profile() === id &&
        typeof user.name === 'string' && valid(user.provider)) {
      preload.record = { value: record.value, updatedAt: record.updatedAt };
    }
    const value = stored?.value;
    const sessions = value?.sessions;
    const device = (item) => item && typeof item.id === 'string' && typeof item.current === 'boolean' &&
      (item.device === null || typeof item.device === 'string') && valid(item.provider) &&
      typeof item.created === 'number' && typeof item.seen === 'number';
    const allowed = ${JSON.stringify([...promptPoints])};
    const prompts = value?.prompts;
    const promptsOk = prompts === undefined || (Array.isArray(prompts) && prompts.every((point) => allowed.includes(point)));
    if (typeof stored?.updatedAt === 'number' && profile() === id && typeof value?.protected === 'boolean' &&
        promptsOk && Array.isArray(value.linked) && value.linked.every(valid) && Array.isArray(sessions) &&
        sessions.every(device)) {
      account.record = { value, updatedAt: stored.updatedAt };
    }
    return preload.record ?? null;
  }).finally(() => {
    clearTimeout(timer);
    gate.remove();
  });
  account.ready = preload.ready.then(() => account.record ?? null);
})();`;

// Работает и при потоковой загрузке, когда чтение закончилось раньше разбора ссылки.
export const showInitialAccount = `(() => {
  const label = document.getElementById('initial-account');
  if (!label) return;
  const preload = window.smoSession;
  if (!preload) {
    label.textContent = label.dataset.signIn;
    return;
  }
  preload.ready.then(record => {
    const user = record?.value.user;
    if (user && document.cookie.split('; ').includes('${profileCookie}=' + user.id)) {
      label.dataset.avatar = '';
      if (user.photo && typeof user.photoData === 'string' && ${photoDataPattern}.test(user.photoData)) {
        label.style.backgroundImage = 'url(' + user.photoData + ')';
        label.textContent = '';
        return;
      }
      const words = user.name.trim().split(/\\s+/);
      label.textContent = [words[0], words.length > 1 ? words.at(-1) : '']
        .map(word => Array.from(word || '')[0]).join('').toUpperCase() || '?';
    }
  });
})();`;
