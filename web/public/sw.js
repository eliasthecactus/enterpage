// enterpage service worker: keeps the app itself available when the server is unreachable.
// It only caches the page shell, built assets, own icons and logos. API data is never served from here:
// the page keeps its own copy of the last config and knows when it is offline.

const CACHE = 'enterpage-v1';
const MAX_ASSETS = 40;
const MAX_ICONS = 300;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

const isHtml = (response) => (response.headers.get('content-type') ?? '').startsWith('text/html');

/** Keeps the cache small: old hashed bundles from earlier deployments are dropped first. */
async function trimAssets(cache) {
  for (const [prefix, max] of [['/assets/', MAX_ASSETS], ['/api/public/icons/', MAX_ICONS]]) {
    const keys = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith(prefix));
    for (const req of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(req);
  }
}

/** `accept` decides which successful answers are kept for offline use. */
async function networkFirst(request, cacheKey, accept = () => true) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && accept(response)) await cache.put(cacheKey ?? request, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(cacheKey ?? request);
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    await trimAssets(cache);
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Pages: always try the server, fall back to the last start page (same index.html for every route).
  if (request.mode === 'navigate') {
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return;
    // Opened directly in a tab, but not the start page: API, health check, files like /opensearch.xml.
    if (url.pathname.startsWith('/api/') || url.pathname === '/healthz' || /\.[^/]+$/.test(url.pathname)) return;
    event.respondWith(networkFirst(request, '/', isHtml));
    return;
  }
  // Built files have a content hash in their name, so a cached copy is always correct.
  // Own icons are addressed by their content hash as well.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/api/public/icons/') || url.pathname === '/favicon.svg') {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (url.pathname.startsWith('/api/public/assets/')) {
    event.respondWith(networkFirst(request));
  }
  // Everything else (API) goes straight to the network.
});
