/* global self, caches, fetch, indexedDB */

const PAGES_CACHE = 'template-pages';
const STATIC_CACHE = 'template-static';
const RUNTIME_CACHE = 'template-runtime';
const HASHES_URL = '/asset-hashes.json';
const HASH_DB_NAME = 'template-asset-hashes';
const HASH_STORE = 'manifest';
const HASH_SYNC_THROTTLE_MS = 10_000;
// Держать в синхроне с locales в src/i18n/routing.ts.
const LOCALES = ['ru', 'en'];

let hashSyncInFlight = false;
let lastHashSyncAt = 0;

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

function isNetworkOnly(url) {
  // /health не кэшируем: закэшированный 200 скрыл бы недоступный процесс.
  // Манифест зависит от языка запроса: кэш по URL отдал бы чужой start_url.
  // Экран запуска iOS забирает сам. Если ответ даёт service worker, Safari картинку отбрасывает.
  return (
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

// `/` и прочие адреса без /ru|/en должны дойти до proxy и редиректнуть. Кэш такой навигации не отдаём.
async function redirectUnprefixedNavigation(request) {
  try {
    const cache = await caches.open(PAGES_CACHE);
    await cache.delete(request);
  } catch {
    // Кэш недоступен — редирект всё равно должен дойти до сети.
  }
  return fetch(request);
}

function isRscRequest(request) {
  return request.headers.get('RSC') === '1' || request.headers.has('Next-Router-State-Tree');
}

function cacheNameFor(request, url) {
  if (request.mode === 'navigate') return PAGES_CACHE;
  if (
    url.pathname.startsWith('/_next/static/') ||
    request.destination === 'style' ||
    request.destination === 'script' ||
    request.destination === 'font'
  ) {
    return STATIC_CACHE;
  }
  return RUNTIME_CACHE;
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

async function staleWhileRevalidate(event, request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const networkPromise = fetch(request)
    .then((response) => {
      if (response.ok) void cache.put(request, response.clone());
      return response;
    })
    .catch((error) => {
      if (cached) return cached;
      throw error;
    });

  event.waitUntil(networkPromise.then(() => undefined).catch(() => undefined));
  if (cached) return cached;
  return networkPromise;
}

async function syncAssetHashes() {
  const now = Date.now();
  if (hashSyncInFlight || now - lastHashSyncAt < HASH_SYNC_THROTTLE_MS) return;
  hashSyncInFlight = true;

  try {
    const response = await fetch(HASHES_URL, { cache: 'no-store' });
    if (!response.ok) return;

    const manifest = await response.json();
    const remote = manifest && typeof manifest.files === 'object' && manifest.files ? manifest.files : {};
    const db = await openHashDb();
    const stored = await idbGet(db, 'files');
    const local = stored && typeof stored === 'object' ? stored : {};
    const { added, changed, removed } = diffAssetHashes(local, remote);
    const staticCache = await caches.open(STATIC_CACHE);
    const runtimeCache = await caches.open(RUNTIME_CACHE);

    for (const filePath of [...added, ...changed]) {
      const assetRequest = new Request(new URL(filePath, self.location.origin), { cache: 'reload' });
      try {
        const assetResponse = await fetch(assetRequest);
        if (!assetResponse.ok) continue;
        const cache = filePath.startsWith('/_next/static/') ? staticCache : runtimeCache;
        await cache.put(assetRequest, assetResponse);
      } catch {
        // Офлайн или отдельный файл недоступен — остальное всё равно обновляем.
      }
    }

    for (const filePath of removed) {
      const assetRequest = new Request(new URL(filePath, self.location.origin));
      await staticCache.delete(assetRequest);
      await runtimeCache.delete(assetRequest);
    }

    await idbPut(db, 'files', remote);
    lastHashSyncAt = Date.now();
  } catch {
    // Нет сети или IndexedDB — кэш страницы всё равно отдаём.
  } finally {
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
      await syncAssetHashes();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (!isSameOrigin(url) || isNetworkOnly(url) || isRscRequest(request)) return;

  if (request.mode === 'navigate' && !hasLocalePrefix(url.pathname)) {
    event.respondWith(redirectUnprefixedNavigation(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(event, request, cacheNameFor(request, url)));
  if (request.mode === 'navigate') event.waitUntil(syncAssetHashes());
});
