const SHELL_CACHE = 'accesspulse-shell-v6';
const DATA_CACHE = 'accesspulse-data-v6';
const ACTIVE_CACHES = new Set([SHELL_CACHE, DATA_CACHE]);

const SHELL_ASSETS = ['/', '/manifest.webmanifest', '/icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('accesspulse-') && !ACTIVE_CACHES.has(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isCacheableApiPath(pathname) {
  return (
    pathname.startsWith('/api/places/') ||
    pathname.startsWith('/api/entrances/') ||
    pathname.startsWith('/api/findings/') ||
    pathname.startsWith('/api/audits/')
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.headers.has('range')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const { pathname } = url;
  if (
    pathname.startsWith('/api/auth/') ||
    pathname.startsWith('/api/live-token') ||
    pathname.startsWith('/api/speak') ||
    pathname === '/api/places/photo' ||
    pathname.startsWith('/api/discover') ||
    pathname.startsWith('/api/assistance-requests') ||
    pathname.endsWith('/visual-discovery') ||
    pathname.startsWith('/media/videos/')
  ) {
    return;
  }

  // Places search list: stale-while-revalidate for instant Home refresh
  if (pathname === '/api/places/search') {
    event.respondWith(
      caches.open(DATA_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const networkFetch = fetch(request)
            .then((response) => {
              if (response.ok) {
                cache.put(request, response.clone()).catch(() => undefined);
              }
              return response;
            })
            .catch(() => cached);
          return cached || networkFetch;
        }),
      ),
    );
    return;
  }

  // Read-only accessibility API data: network-first with offline cache fallback
  if (isCacheableApiPath(pathname)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(DATA_CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then(
            (cached) =>
              cached ||
              new Response(
                JSON.stringify({
                  error: 'Offline — no saved copy available for this item yet.',
                  code: 'OFFLINE_CACHE_MISS',
                }),
                { status: 503, headers: { 'Content-Type': 'application/json' } },
              ),
          ),
        ),
    );
    return;
  }

  // Static hashed assets: cache-first
  if (pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
            }
            return response;
          }),
      ),
    );
    return;
  }

  // Evidence frame thumbnails: stale-while-revalidate
  if (pathname.startsWith('/media/frames/')) {
    event.respondWith(
      caches.open(DATA_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const networkFetch = fetch(request)
            .then((response) => {
              if (response.ok) {
                cache.put(request, response.clone()).catch(() => undefined);
              }
              return response;
            })
            .catch(() => cached);
          return cached || networkFetch;
        }),
      ),
    );
    return;
  }

  // SPA navigation requests: stale-while-revalidate for instant refreshes
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.open(SHELL_CACHE).then((cache) =>
        cache.match('/').then((cached) => {
          const networkFetch = fetch(request)
            .then((response) => {
              if (response.ok) {
                cache.put('/', response.clone()).catch(() => undefined);
              }
              return response;
            })
            .catch(() => cached);
          if (cached) {
            event.waitUntil(networkFetch);
            return cached;
          }
          return networkFetch;
        }),
      ),
    );
  }
});
