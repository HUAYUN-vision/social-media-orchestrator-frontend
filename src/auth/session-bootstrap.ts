import { DB_NAME, STORE_NAME } from '@/shared/lib/local-state/indexed-db';

import { photoDataPattern, profileCookie, providers, sessionKey, signedOut } from './model';

// Стартует до разбора шапки. В общий HTML попадают только константы приложения.
export const sessionBootstrap = `(() => {
  const prefix = '${profileCookie}=';
  const profile = () => document.cookie.split('; ').find(c => c.startsWith(prefix))?.slice(prefix.length);
  const id = profile();
  if (!id || id === '${signedOut}') return;

  const gate = document.createElement('style');
  gate.textContent = 'body { visibility: hidden }';
  document.head.append(gate);
  const timer = setTimeout(() => gate.remove(), 200);
  const preload = window.smoSession = { key: '${sessionKey}' };
  preload.ready = new Promise((resolve) => {
    const request = indexedDB.open('${DB_NAME}');
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = request.onblocked = () => resolve(null);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const read = db.transaction('${STORE_NAME}').objectStore('${STORE_NAME}').get(preload.key);
        read.onsuccess = () => resolve(read.result ?? null);
        read.onerror = () => resolve(null);
      } catch {
        resolve(null);
      } finally {
        db.close();
      }
    };
  }).catch(() => null).then(record => {
    const user = record?.value?.user;
    const valid = provider => ${JSON.stringify(providers)}.includes(provider);
    if (typeof record?.updatedAt === 'number' && Array.isArray(record.value?.providers) &&
        record.value.providers.every(valid) && user?.id === id && profile() === id &&
        typeof user.name === 'string' && valid(user.provider)) {
      preload.record = { value: record.value, updatedAt: record.updatedAt };
    }
    return preload.record ?? null;
  }).finally(() => {
    clearTimeout(timer);
    gate.remove();
  });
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
