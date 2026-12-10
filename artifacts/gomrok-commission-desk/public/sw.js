const CACHE_NAME = 'gomrok-commission-desk-v18-border-advance-account';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './remittances.html',
  './partners.html',
  './saraf.html',
  './track.html',
  './clearance-tracking-service.js',
  './clearance-tracking-view.js',
  './clearance-tracking-view.css',
  './public-tracking.js',
  './public-tracking.css',
  './login.html',
  './manifest.json',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './icon.svg',
  './favicon.svg',
];
const CACHEABLE_ASSET = /\.(?:m?js|css|woff2?|ttf|otf|svg|png|webp|jpe?g|ico)$/i;

function isPublicAsset(rawUrl, initiatorType) {
  if (!['script', 'link', 'css', 'img'].includes(initiatorType)) return false;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  const scope = new URL(self.registration.scope);
  const isViteDependency = url.pathname.includes('/node_modules/.vite/deps/');
  return url.origin === scope.origin &&
    url.pathname.startsWith(scope.pathname) &&
    CACHEABLE_ASSET.test(url.pathname) &&
    !/\/(?:api|auth|rest|storage|graphql)(?:\/|$)/i.test(url.pathname) &&
    !/\/(?:@vite|@react-refresh)(?:\/|$)/.test(url.pathname) &&
    (!url.pathname.includes('/node_modules/') || isViteDependency);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const staleKeys = keys.filter((key) =>
      key.startsWith('gomrok-commission-desk-') && key !== CACHE_NAME);
    const cleanupResults = await Promise.allSettled(staleKeys.map((key) =>
      Promise.resolve().then(() => caches.delete(key))));
    cleanupResults.forEach((result, index) => {
      if (result.status === 'rejected') {
        console.warn('Could not remove stale commission desk cache:', staleKeys[index], result.reason);
      }
    });
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'CACHE_PUBLIC_ASSETS') return;
  const sourceUrl = event.source?.url;
  if (!sourceUrl) return;
  try {
    const sender = new URL(sourceUrl);
    const scope = new URL(self.registration.scope);
    if (sender.origin !== scope.origin || !sender.pathname.startsWith(scope.pathname)) return;
  } catch {
    return;
  }

  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const candidates = Array.isArray(event.data.urls) ? event.data.urls : [];
    const urls = [...new Set(candidates
      .filter((item) => isPublicAsset(item?.url, item?.initiatorType))
      .map((item) => new URL(item.url).href))].slice(0, 200);
    let cached = 0;
    let failed = 0;
    let nextIndex = 0;
    const workers = Array.from({ length: Math.min(4, urls.length) }, async () => {
      while (nextIndex < urls.length) {
        const url = urls[nextIndex++];
        try {
          if (await cache.match(url)) {
            cached += 1;
            continue;
          }
          const response = await fetch(url, { credentials: 'same-origin' });
          if (!response.ok || response.type !== 'basic') throw new Error('Not a public same-origin response');
          await cache.put(url, response.clone());
          cached += 1;
        } catch {
          failed += 1;
        }
      }
    });
    await Promise.all(workers);
    event.ports?.[0]?.postMessage({ type: 'PUBLIC_ASSETS_CACHED', cached, failed });
  })());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.headers.has('Authorization')) return;
  const url = new URL(event.request.url);
  const scope = new URL(self.registration.scope);
  const isViteDependency = url.pathname.includes('/node_modules/.vite/deps/');
  // Never cache authenticated API/Auth responses, external services, or dev tools.
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname) ||
      /\/(?:api|@vite|@react-refresh)\//.test(url.pathname) ||
      (url.pathname.includes('/node_modules/') && !isViteDependency)) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(event.request);
      if (response.ok && response.type === 'basic') {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(event.request, response.clone());
      }
      return response;
    } catch {
      const cache = await caches.open(CACHE_NAME);
      // CacheStorage.match searches every artifact cache; keep offline replies local.
      const cached = await cache.match(event.request);
      if (cached) return cached;
      if (event.request.mode === 'navigate') {
        return (await cache.match('./index.html')) || Response.error();
      }
      return Response.error();
    }
  })());
});
