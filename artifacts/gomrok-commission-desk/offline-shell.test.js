import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('./public/sw.js', import.meta.url), 'utf8');
const offlineShell = await readFile(new URL('./offline-shell.js', import.meta.url), 'utf8');
const app = await readFile(new URL('./app.js', import.meta.url), 'utf8');

function loadWorker(
  fetchImpl = async () => ({ ok: true, type: 'basic', clone() { return this; } }),
  workerSource = source,
  initialCaches = {},
  deleteFailures = [],
) {
  const handlers = new Map();
  const scope = 'https://desk.example/app/';
  const normalizeKey = (request) => new URL(request?.url || String(request), scope).href;
  const storage = initialCaches instanceof Map ? initialCaches : new Map();
  const failedCacheDeletes = new Set(deleteFailures);
  const warnings = [];
  let clientsClaimed = false;
  if (!(initialCaches instanceof Map)) {
    for (const [name, values] of Object.entries(initialCaches)) {
      storage.set(name, new Map(Object.entries(values).map(([url, response]) => [
        normalizeKey(url),
        response,
      ])));
    }
  }
  const cacheFor = (name) => {
    if (!storage.has(name)) storage.set(name, new Map());
    const entries = storage.get(name);
    return {
      addAll: async (urls) => {
        const downloaded = await Promise.all(urls.map(async (url) => {
          const response = await fetchImpl(new URL(url, scope).href);
          if (!response.ok) throw new Error(`Failed to cache ${url}`);
          return [normalizeKey(url), response.clone?.() || response];
        }));
        downloaded.forEach(([key, response]) => entries.set(key, response));
      },
      put: async (request, response) => entries.set(normalizeKey(request), response),
      match: async (request) => entries.get(normalizeKey(request)) || null,
    };
  };
  const cacheName = workerSource.match(/const CACHE_NAME = '([^']+)'/)?.[1];
  const cache = cacheFor(cacheName);
  let skipWaitingCalled = false;
  const caches = {
    open: async (name) => cacheFor(name),
    keys: async () => [...storage.keys()],
    delete: async (name) => {
      if (failedCacheDeletes.has(name)) throw new Error(`Storage could not delete ${name}`);
      return storage.delete(name);
    },
    match: async (request) => {
      for (const entries of storage.values()) {
        const response = entries.get(normalizeKey(request));
        if (response) return response;
      }
      return null;
    },
  };
  const self = {
    registration: { scope },
    addEventListener: (name, handler) => handlers.set(name, handler),
    skipWaiting: async () => { skipWaitingCalled = true; },
    clients: { claim: async () => { clientsClaimed = true; } },
  };
  vm.runInNewContext(workerSource, {
    self,
    caches,
    fetch: fetchImpl,
    URL,
    Response,
    console: { warn: (...args) => warnings.push(args) },
  });
  return {
    handlers,
    entries: storage.get(cacheName),
    cache,
    storage,
    warnings,
    get clientsClaimed() { return clientsClaimed; },
    get skipWaitingCalled() { return skipWaitingCalled; },
  };
}

test('service worker caches same-origin app modules and excludes APIs and external URLs', async () => {
  const requested = [];
  const { handlers, entries } = loadWorker(async (url) => {
    requested.push(String(url));
    return { ok: true, type: 'basic', clone() { return { url: String(url) }; } };
  });
  const replies = [];
  let completion;
  handlers.get('message')({
    data: {
      type: 'CACHE_PUBLIC_ASSETS',
      urls: [
        { url: 'https://desk.example/app/assets/main.js', initiatorType: 'script' },
        { url: 'https://desk.example/app/node_modules/.vite/deps/supabase.js', initiatorType: 'script' },
        { url: 'https://desk.example/app/api/private.js', initiatorType: 'script' },
        { url: 'https://ltmqpvkhmwsjlblzwciw.supabase.co/rest/v1/rows.js', initiatorType: 'script' },
        { url: 'https://desk.example/app/assets/report.json', initiatorType: 'fetch' },
      ],
    },
    source: { url: 'https://desk.example/app/index.html' },
    ports: [{ postMessage: (message) => replies.push(message) }],
    waitUntil: (promise) => { completion = promise; },
  });
  await completion;
  assert.equal(requested.length, 2);
  assert.equal(entries.size, 2);
  assert.equal(replies[0].cached, 2);
  assert.equal(replies[0].failed, 0);
});

test('a failed optional download does not block cached assets from working offline', async () => {
  let online = true;
  const { handlers, entries } = loadWorker(async (request) => {
    if (!online) throw new TypeError('offline');
    const url = String(request);
    if (url.endsWith('/assets/unavailable.js')) {
      return { ok: false, type: 'basic', clone() { return this; } };
    }
    return {
      ok: true,
      type: 'basic',
      body: url.endsWith('/assets/first.js') ? 'first module' : 'second module',
      clone() { return this; },
    };
  });
  const replies = [];
  let completion;
  handlers.get('message')({
    data: {
      type: 'CACHE_PUBLIC_ASSETS',
      urls: ['first.js', 'unavailable.js', 'second.js'].map((name) => ({
        url: `https://desk.example/app/assets/${name}`,
        initiatorType: 'script',
      })),
    },
    source: { url: 'https://desk.example/app/index.html' },
    ports: [{ postMessage: (message) => replies.push(message) }],
    waitUntil: (promise) => { completion = promise; },
  });
  await completion;

  assert.equal(replies[0].cached, 2);
  assert.equal(replies[0].failed, 1);
  assert.equal(entries.size, 2);

  online = false;
  for (const [name, expectedBody] of [
    ['first.js', 'first module'],
    ['second.js', 'second module'],
  ]) {
    let responsePromise;
    handlers.get('fetch')({
      request: {
        method: 'GET',
        url: `https://desk.example/app/assets/${name}`,
        mode: 'cors',
        headers: new Headers(),
      },
      respondWith: (promise) => { responsePromise = promise; },
    });
    assert.equal((await responsePromise).body, expectedBody);
  }
});

test('service worker serves a cached app module after the network goes offline', async () => {
  const { handlers, cache } = loadWorker(async () => {
    throw new TypeError('offline');
  });
  await cache.put('https://desk.example/app/assets/main.js', { body: 'test bundle' });
  let responsePromise;
  const request = {
    method: 'GET',
    url: 'https://desk.example/app/assets/main.js',
    mode: 'cors',
    headers: new Headers(),
  };
  handlers.get('fetch')({
    request,
    respondWith: (promise) => { responsePromise = promise; },
  });
  assert.deepEqual(await responsePromise, { body: 'test bundle' });
});

test('offline requests prefer the commission desk cache over a conflicting artifact cache', async () => {
  const requestUrl = 'https://desk.example/app/index.html';
  const unrelatedShell = { body: 'another artifact shell' };
  const deskShell = { body: 'commission desk shell' };
  const { handlers, cache } = loadWorker(
    async () => { throw new TypeError('offline'); },
    source,
    {
      'gomrok-tracking-v3': {
        [requestUrl]: unrelatedShell,
      },
    },
  );
  await cache.put(requestUrl, deskShell);

  let responsePromise;
  handlers.get('fetch')({
    request: {
      method: 'GET',
      url: requestUrl,
      mode: 'navigate',
      headers: new Headers(),
    },
    respondWith: (promise) => { responsePromise = promise; },
  });

  assert.equal(await responsePromise, deskShell);
});

test('offline navigation uses the cached route when available and the main shell otherwise', async () => {
  const { handlers, cache } = loadWorker(async () => {
    throw new TypeError('offline');
  });
  const mainShell = { body: 'main app shell' };
  const cachedRoute = { body: 'cached route page' };
  await cache.put('https://desk.example/app/index.html', mainShell);
  await cache.put('https://desk.example/app/partners.html', cachedRoute);

  const requestNavigation = async (url) => {
    let responsePromise;
    handlers.get('fetch')({
      request: {
        method: 'GET',
        url,
        mode: 'navigate',
        headers: new Headers(),
      },
      respondWith: (promise) => { responsePromise = promise; },
    });
    return responsePromise;
  };

  assert.deepEqual(
    await requestNavigation('https://desk.example/app/partners.html'),
    cachedRoute,
    'a navigation cache hit continues to return its own page',
  );
  assert.deepEqual(
    await requestNavigation('https://desk.example/app/reports/monthly'),
    mainShell,
    'an uncached same-origin route falls back to the cached main shell',
  );
});

test('a newly installed shell replaces the old cache and stays available offline', async () => {
  const oldCacheName = 'gomrok-commission-desk-v16-resilient-offline-shell';
  const newCacheName = source.match(/const CACHE_NAME = '([^']+)'/)?.[1];
  const newWorkerSource = source;
  const oldShell = { body: 'old shell' };
  const unrelatedCacheName = 'gomrok-tracking-v3';
  const unrelatedEntryUrl = 'https://desk.example/tracking/index.html';
  const unrelatedEntry = { body: 'tracking app shell' };
  const fetchCalls = [];
  const fetchOnline = async (url) => {
    fetchCalls.push(String(url));
    return { ok: true, type: 'basic', body: `new shell: ${url}`, clone() { return { ...this }; } };
  };
  const upgraded = loadWorker(fetchOnline, newWorkerSource, {
    [oldCacheName]: { './index.html': oldShell },
    [unrelatedCacheName]: { [unrelatedEntryUrl]: unrelatedEntry },
  });
  let installPromise;
  upgraded.handlers.get('install')({ waitUntil: (promise) => { installPromise = promise; } });
  await installPromise;
  assert.equal(upgraded.skipWaitingCalled, true);
  assert.ok(fetchCalls.length > 0, 'the new worker downloads its complete required shell');

  let activatePromise;
  upgraded.handlers.get('activate')({ waitUntil: (promise) => { activatePromise = promise; } });
  await activatePromise;
  assert.equal(upgraded.storage.has(oldCacheName), false, 'the previous commission desk cache is removed');
  assert.equal(upgraded.storage.has(unrelatedCacheName), true, 'other artifacts’ caches are retained');
  assert.equal(
    upgraded.storage.get(unrelatedCacheName).get(unrelatedEntryUrl),
    unrelatedEntry,
    'entries in the unrelated cache remain available',
  );
  assert.equal(upgraded.storage.has(newCacheName), true);

  const offlineWorker = loadWorker(
    async () => { throw new TypeError('offline'); },
    newWorkerSource,
    upgraded.storage,
  );
  let responsePromise;
  offlineWorker.handlers.get('fetch')({
    request: {
      method: 'GET',
      url: 'https://desk.example/app/index.html',
      mode: 'navigate',
      headers: new Headers(),
    },
    respondWith: (promise) => { responsePromise = promise; },
  });
  assert.match((await responsePromise).body, /^new shell:/);
});

test('a stale cache deletion failure does not block activation or the new offline shell', async () => {
  const oldCacheName = 'gomrok-commission-desk-v16-resilient-offline-shell';
  const otherStaleCacheName = 'gomrok-commission-desk-v15-fast-offline-shell';
  const newCacheName = source.match(/const CACHE_NAME = '([^']+)'/)?.[1];
  const newWorkerSource = source;
  const oldShell = { body: 'old shell' };
  const fetchUpdated = async (url) => ({
    ok: true,
    type: 'basic',
    body: `current shell: ${url}`,
    clone() { return { ...this }; },
  });
  const upgraded = loadWorker(fetchUpdated, newWorkerSource, {
    [oldCacheName]: { './index.html': oldShell },
    [otherStaleCacheName]: { './index.html': { body: 'older shell' } },
  }, [oldCacheName]);

  let installPromise;
  upgraded.handlers.get('install')({ waitUntil: (promise) => { installPromise = promise; } });
  await installPromise;
  assert.equal(upgraded.skipWaitingCalled, true);
  assert.ok(upgraded.storage.has(newCacheName), 'the new shell is installed before activation');

  let activatePromise;
  upgraded.handlers.get('activate')({ waitUntil: (promise) => { activatePromise = promise; } });
  await activatePromise;
  assert.equal(upgraded.clientsClaimed, true, 'the new worker controls pages despite cleanup failure');
  assert.equal(upgraded.storage.has(oldCacheName), true, 'the cache that failed cleanup remains');
  assert.equal(upgraded.storage.has(otherStaleCacheName), false, 'other stale caches are still cleaned up');
  assert.equal(upgraded.storage.has(newCacheName), true, 'the active shell cache is preserved');
  assert.equal(upgraded.warnings.length, 1, 'cleanup failure is reported explicitly');
  assert.ok(upgraded.warnings[0].some((part) => String(part).includes(oldCacheName)));
  assert.match((await upgraded.cache.match('./icon.svg')).body, /^current shell:/);

  const offlineWorker = loadWorker(
    async () => { throw new TypeError('offline'); },
    newWorkerSource,
    upgraded.storage,
  );
  let responsePromise;
  offlineWorker.handlers.get('fetch')({
    request: {
      method: 'GET',
      url: 'https://desk.example/app/index.html',
      mode: 'navigate',
      headers: new Headers(),
    },
    respondWith: (promise) => { responsePromise = promise; },
  });
  assert.match((await responsePromise).body, /^current shell:/);

  let iconResponsePromise;
  offlineWorker.handlers.get('fetch')({
    request: {
      method: 'GET',
      url: 'https://desk.example/app/icon.svg',
      mode: 'no-cors',
      headers: new Headers(),
    },
    respondWith: (promise) => { iconResponsePromise = promise; },
  });
  assert.match((await iconResponsePromise).body, /^current shell:/);
});

test('a failed shell update retries, activates the same version, and works offline', async () => {
  const oldCacheName = 'gomrok-commission-desk-v16-resilient-offline-shell';
  const newCacheName = source.match(/const CACHE_NAME = '([^']+)'/)?.[1];
  const newWorkerSource = source;
  const oldWorkerSource = source.replace(newCacheName, oldCacheName);
  const oldShell = { body: 'old shell' };
  const sharedStorage = new Map([[oldCacheName, new Map([['https://desk.example/app/index.html', oldShell]])]]);
  const oldWorker = loadWorker(async () => { throw new TypeError('offline'); }, oldWorkerSource, sharedStorage);
  let requiredAssetAvailable = false;
  const updateFetch = async (url) => {
    const requestedUrl = String(url);
    if (requestedUrl.endsWith('/partners.html') && !requiredAssetAvailable) {
      throw new TypeError('required shell asset unavailable');
    }
    return {
      ok: true,
      type: 'basic',
      body: `updated shell: ${requestedUrl}`,
      clone() { return { ...this }; },
    };
  };
  const failedWorker = loadWorker(updateFetch, newWorkerSource, sharedStorage);

  let installPromise;
  failedWorker.handlers.get('install')({ waitUntil: (promise) => { installPromise = promise; } });
  await assert.rejects(installPromise, /required shell asset unavailable/);
  assert.equal(failedWorker.skipWaitingCalled, false);
  assert.ok(sharedStorage.has(oldCacheName), 'the active version cache is not deleted');

  let responsePromise;
  oldWorker.handlers.get('fetch')({
    request: {
      method: 'GET',
      url: 'https://desk.example/app/index.html',
      mode: 'navigate',
      headers: new Headers(),
    },
    respondWith: (promise) => { responsePromise = promise; },
  });
  assert.deepEqual(await responsePromise, oldShell);

  // A later registration update check retries the same worker script after
  // the previously unavailable shell file comes back.
  requiredAssetAvailable = true;
  const retriedWorker = loadWorker(updateFetch, newWorkerSource, sharedStorage);
  retriedWorker.handlers.get('install')({ waitUntil: (promise) => { installPromise = promise; } });
  await installPromise;
  assert.equal(retriedWorker.skipWaitingCalled, true);

  let activatePromise;
  retriedWorker.handlers.get('activate')({ waitUntil: (promise) => { activatePromise = promise; } });
  await activatePromise;
  assert.deepEqual([...sharedStorage.keys()], [newCacheName]);

  const offlineUpdatedWorker = loadWorker(
    async () => { throw new TypeError('offline'); },
    newWorkerSource,
    sharedStorage,
  );
  let offlineResponsePromise;
  offlineUpdatedWorker.handlers.get('fetch')({
    request: {
      method: 'GET',
      url: 'https://desk.example/app/partners.html',
      mode: 'navigate',
      headers: new Headers(),
    },
    respondWith: (promise) => { offlineResponsePromise = promise; },
  });
  assert.match((await offlineResponsePromise).body, /^updated shell:/);
});

test('offline cache warming limits parallel downloads', async () => {
  let active = 0;
  let maximum = 0;
  const { handlers } = loadWorker(async (url) => {
    active += 1;
    maximum = Math.max(maximum, active);
    await Promise.resolve();
    active -= 1;
    return { ok: true, type: 'basic', clone() { return { url: String(url) }; } };
  });
  let completion;
  handlers.get('message')({
    data: {
      type: 'CACHE_PUBLIC_ASSETS',
      urls: Array.from({ length: 12 }, (_, index) => ({
        url: `https://desk.example/app/assets/module-${index}.js`,
        initiatorType: 'script',
      })),
    },
    source: { url: 'https://desk.example/app/index.html' },
    ports: [{ postMessage() {} }],
    waitUntil: (promise) => { completion = promise; },
  });
  await completion;
  assert.ok(maximum <= 4, `expected at most four concurrent cache requests; got ${maximum}`);
});

test('offline cache warming waits for idle time after the service worker controls the page', () => {
  assert.match(offlineShell, /requestIdleCallback/);
  assert.match(offlineShell, /addEventListener\('controllerchange', schedulePrime/);
  assert.doesNotMatch(offlineShell, /await prime\(\)/);
});

test('initial server sync does not delay offline-ready UI and listeners', () => {
  const initialize = app.slice(
    app.indexOf('async function initializeApp()'),
    app.indexOf('// Register Service Worker'),
  );
  assert.ok(initialize.indexOf("addEventListener('online'") < initialize.indexOf('const initialSync'));
  assert.match(initialize, /const initialSync = syncWithSupabase\(\)/);
  assert.doesNotMatch(initialize, /render\(\);\s*await syncWithSupabase\(\)/);
});
