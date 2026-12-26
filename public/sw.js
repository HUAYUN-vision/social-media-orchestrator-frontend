/* global self, caches, fetch, indexedDB */

const PAGES_CACHE = 'template-pages';
const STATIC_CACHE = 'template-static';
const RUNTIME_CACHE = 'template-runtime';
const HASHES_URL = '/asset-hashes.json';
const HASH_DB_NAME = 'template-asset-hashes';
const HASH_STORE = 'manifest';
const HASH_SYNC_THROTTLE_MS = 60_000;
// Держать в синхроне с locales в src/i18n/routing.ts.
const LOCALES = ['ru', 'en'];

let hashSyncInFlight = false;
let lastHashSyncAt = 0;
let lastSwUpdateCheckAt = 0;

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

function isNetworkOnly(url) {
  // /health не кэшируем: закэшированный 200 скрыл бы недоступный процесс.
  // Манифест зависит от языка запроса: кэш по URL отдал бы чужой start_url.
  // Экран запуска iOS забирает сам. Если ответ даёт service worker, Safari картинку отбрасывает.
  return (
    url.pathname.startsWith('/auth/') ||
    url.pathname.startsWith('/api/') ||
    url.pathname === HASHES_URL ||
    url.pathname === '/sw.js' ||
    url.pathname === '/health' ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname.startsWith('/apple-startup/') ||
    url.pathname.startsWith('/apple-touch-icon/') ||
    url.pathname === '/apple-icon' ||
    url.pathname === '/apple-icon.png'
  );
}

function hasLocalePrefix(pathname) {
  const segment = pathname.split('/')[1];
  return LOCALES.includes(segment);
}

// Только общедоступные HTML-оболочки. Все данные пользователя читает SessionProvider.
const PINNED_PAGES = LOCALES.flatMap((locale) => ['/' + locale, '/' + locale + '/login']);
const SHELL_PATHS = [
  ...PINNED_PAGES,
  ...LOCALES.flatMap((locale) =>
    ['/profile', '/profile/security', '/profile/sessions', '/profile/social'].map((path) => '/' + locale + path),
  ),
];
const LAST_LOCALE = '/.offline-locale';

function fetchPage(path, reload) {
  // У HTML нет данных аккаунта. Прогрев другого языка не должен менять NEXT_LOCALE.
  return fetch(path, {
    credentials: 'omit',
    headers: { Accept: 'text/html' },
    cache: reload ? 'reload' : 'default',
  });
}

function isPage(response) {
  return response.status === 200 && !response.redirected && response.headers.get('Content-Type')?.includes('text/html');
}

async function warmPages(reload) {
  const cache = await caches.open(PAGES_CACHE);
  const clients = await self.clients.matchAll({ type: 'window' });
  const paths = new Set(PINNED_PAGES);
  // Разделы профиля загружаем только для открытых или уже посещённых страниц.
  for (const { url } of [...clients, ...(await cache.keys())]) {
    const { pathname } = new URL(url);
    if (SHELL_PATHS.includes(pathname)) paths.add(pathname);
  }
  const results = await Promise.allSettled(
    [...paths].map(async (path) => {
      const response = await fetchPage(path, reload);
      if (!isPage(response)) throw new Error('Page unavailable');
      await cache.put(path, response);
    }),
  );
  return results.every((result) => result.status === 'fulfilled');
}

async function redirectUnprefixedNavigation(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const { pathname } = new URL(request.url);
    if (pathname !== '/' && pathname !== '/login') throw error;
    const cache = await caches.open(PAGES_CACHE);
    const last = await (await cache.match(LAST_LOCALE))?.text();
    const locale = LOCALES.includes(last) ? last : LOCALES[0];
    return Response.redirect(new URL('/' + locale + (pathname === '/' ? '' : pathname), self.location.origin));
  }
}

function isRscRequest(request) {
  return request.headers.get('RSC') === '1' || request.headers.has('Next-Router-State-Tree');
}

function cacheNameFor(request, url) {
  if (request.mode === 'navigate') return SHELL_PATHS.includes(url.pathname) ? PAGES_CACHE : null;
  if (url.pathname.startsWith('/_next/static/')) return STATIC_CACHE;
  if (['image', 'style', 'script', 'font'].includes(request.destination)) return RUNTIME_CACHE;
  return null;
}

function diffAssetHashes(local, remote) {
  const added = [];
  const changed = [];
  const removed = [];

  for (const [filePath, hash] of Object.entries(remote)) {
    const previous = local[filePath];
    if (previous === undefined) added.push(filePath);
    else if (previous !== hash) changed.push(filePath);
  }

  for (const filePath of Object.keys(local)) {
    if (remote[filePath] === undefined) removed.push(filePath);
  }

  return { added, changed, removed };
}

function openHashDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(HASH_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(HASH_STORE)) db.createObjectStore(HASH_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function idbGet(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HASH_STORE, 'readonly');
    const req = tx.objectStore(HASH_STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db, key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HASH_STORE, 'readwrite');
    tx.objectStore(HASH_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function cacheFirst(event, request, cacheName, url) {
  const page = cacheName === PAGES_CACHE;
  const key = page || url.pathname === '/icon' ? url.pathname : request;
  const cache = await caches.open(cacheName).catch(() => null);
  const cached = await cache?.match(key);
  if (cached) return cached;

  const response = page ? await fetchPage(key, false) : await fetch(request);
  const policy = response.headers.get('Cache-Control') || '';
  const cacheable = page
    ? isPage(response)
    : response.status === 200 && !response.redirected && !/private|no-store|no-cache/i.test(policy);
  if (cache && cacheable) {
    event.waitUntil(cache.put(key, response.clone()).catch(() => undefined));
  }
  return response;
}

// Регистрация на странице с тем же адресом новый файл не сравнивает.
// Полная загрузка вызывает проверку отсюда, даже если HTML и бандл ещё из кэша.
function requestServiceWorkerUpdate() {
  const now = Date.now();
  if (now - lastSwUpdateCheckAt < 60_000) return Promise.resolve();
  lastSwUpdateCheckAt = now;
  return self.registration.update().catch(() => undefined);
}

async function syncAssetHashes() {
  const now = Date.now();
  if (hashSyncInFlight || now - lastHashSyncAt < HASH_SYNC_THROTTLE_MS) return;
  hashSyncInFlight = true;
  let db;

  try {
    db = await openHashDb();
    const previous = await idbGet(db, 'snapshot');
    if (previous && now - previous.checkedAt < HASH_SYNC_THROTTLE_MS) return;
    const response = await fetch(HASHES_URL, { cache: 'no-store' });
    if (!response.ok) return;

    const manifest = await response.json();
    if (manifest.version !== 1 || !manifest.buildId || !manifest.files) return;
    const remote = manifest.files;
    const local = previous?.files ?? {};
    const { added, changed, removed } = diffAssetHashes(local, remote);
    const staticCache = await caches.open(STATIC_CACHE);
    const runtimeCache = await caches.open(RUNTIME_CACHE);

    const updated = [...added, ...changed];
    if (previous?.buildId !== manifest.buildId || updated.length || removed.length) {
      // Не удаляем старые чанки до обновления страниц на всех языках.
      // При обрыве связи не записываем новый манифест, чтобы повторить загрузку.
      const results = await Promise.allSettled(
        updated.map(async (filePath) => {
          const assetRequest = new Request(new URL(filePath, self.location.origin), {
            cache: local[filePath] ? 'reload' : 'default',
            credentials: 'omit',
          });
          const assetResponse = await fetch(assetRequest);
          if (!assetResponse.ok || assetResponse.redirected) throw new Error('Asset unavailable');
          const cache = filePath.startsWith('/_next/static/') ? staticCache : runtimeCache;
          await cache.put(assetRequest, assetResponse);
        }),
      );
      if (results.some((result) => result.status === 'rejected') || !(await warmPages(!!previous))) return;
      // Генерируемые изображения (например, /icon и /logo.jpg) не входят в files.
      for (const key of await runtimeCache.keys()) {
        if (!remote[new URL(key.url).pathname]) await runtimeCache.delete(key);
      }
      await runtimeCache.add('/icon').catch(() => undefined);
    }

    // Страница, запустившая обновление, ещё может запрашивать старые чанки.
    for (const filePath of previous?.removed ?? []) {
      if (remote[filePath]) continue;
      const assetRequest = new Request(new URL(filePath, self.location.origin));
      await staticCache.delete(assetRequest);
      await runtimeCache.delete(assetRequest);
    }

    await idbPut(db, 'snapshot', { buildId: manifest.buildId, files: remote, removed, checkedAt: Date.now() });
    lastHashSyncAt = Date.now();
  } catch {
    // Нет сети или IndexedDB — кэш страницы всё равно отдаём.
  } finally {
    db?.close();
    hashSyncInFlight = false;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      const clients = await self.clients.matchAll({ type: 'window' });
      const locale = clients
        .map((client) => new URL(client.url).pathname.split('/')[1])
        .find((value) => LOCALES.includes(value));
      const cache = await caches.open(PAGES_CACHE);
      if (locale) await cache.put(LAST_LOCALE, new Response(locale));
      await syncAssetHashes();
      if (!(await cache.match(PINNED_PAGES[0]))) await warmPages(false);
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (!isSameOrigin(url)) return;
  if (request.mode === 'navigate') event.waitUntil(requestServiceWorkerUpdate());
  if (isNetworkOnly(url) || isRscRequest(request)) return;

  if (request.mode === 'navigate' && !hasLocalePrefix(url.pathname)) {
    event.respondWith(redirectUnprefixedNavigation(request));
    return;
  }

  const cacheName = cacheNameFor(request, url);
  if (!cacheName) return;
  event.respondWith(cacheFirst(event, request, cacheName, url));
  if (request.mode === 'navigate') {
    const locale = url.pathname.split('/')[1];
    event.waitUntil(caches.open(PAGES_CACHE).then((cache) => cache.put(LAST_LOCALE, new Response(locale))));
    event.waitUntil(syncAssetHashes());
  }
});
