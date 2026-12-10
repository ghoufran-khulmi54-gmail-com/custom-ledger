import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { rememberVerifiedUser } from './offline-access.js';

async function loadAuth(t, client) {
  const original = {
    window: Object.getOwnPropertyDescriptor(globalThis, 'window'),
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
    localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
    client: Object.getOwnPropertyDescriptor(globalThis, '__authTestClient'),
  };
  const redirects = [];
  Object.defineProperty(globalThis, 'window', {
    configurable: true, writable: true, value: { location: { replace: (path) => redirects.push(path) } },
  });
  Object.defineProperty(globalThis, '__authTestClient', { configurable: true, writable: true, value: client });
  t.after(() => {
      for (const [key, value] of [
        ['window', original.window],
        ['navigator', original.navigator],
        ['localStorage', original.localStorage],
        ['__authTestClient', original.client],
      ]) {
      if (value === undefined) delete globalThis[key];
      else Object.defineProperty(globalThis, key, value);
    }
  });
  const source = (await readFile(new URL('./auth.js', import.meta.url), 'utf8'))
    .replace('import { supabase } from "./supabase-client.js";', 'const supabase = globalThis.__authTestClient;')
    .replace("'./access-domain.js'", JSON.stringify(new URL('./access-domain.js', import.meta.url).href))
    .replace("'./offline-access.js'", JSON.stringify(new URL('./offline-access.js', import.meta.url).href));
  const module = await import(`data:text/javascript;base64,${Buffer.from(`${source}\n// ${crypto.randomUUID()}`).toString('base64')}`);
  return { module, redirects };
}

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

test('missing Auth session data redirects to login instead of throwing a TypeError', async (t) => {
  const { module, redirects } = await loadAuth(t, { auth: { getSession: async () => ({ data: null, error: null }) } });
  assert.equal(await module.requireAuthorizedUser(), null);
  assert.deepEqual(redirects, ['./login.html']);
});

test('missing verified user data signs out and denies access', async (t) => {
  let signouts = 0;
  const { module, redirects } = await loadAuth(t, { auth: {
    getSession: async () => ({ data: { session: {} } }),
    getUser: async () => ({ data: null, error: null }),
    signOut: async () => { signouts += 1; },
  } });
  assert.equal(await module.requireAuthorizedUser(), null);
  assert.equal(signouts, 1);
  assert.deepEqual(redirects, ['./login.html?reason=unauthorized']);
});

test('successful password response still requires a verified authorized user', async (t) => {
  let signouts = 0;
  const { module } = await loadAuth(t, { auth: {
    signInWithPassword: async () => ({ data: { session: {} }, error: null }),
    getUser: async () => ({ data: null, error: null }),
    signOut: async () => { signouts += 1; },
  } });
  await assert.rejects(module.signInWithPassword('fixture@example.invalid', 'not-a-real-password'), /not authorized/);
  assert.equal(signouts, 1);
});

test('verified staff account can enter without gaining admin permissions', async (t) => {
  const user = { id: 'fixture', app_metadata: { authorized: true, role: 'staff' } };
  const { module, redirects } = await loadAuth(t, { auth: {
    getSession: async () => ({ data: { session: {} } }),
    getUser: async () => ({ data: { user } }),
  } });
  assert.equal(await module.requireAuthorizedUser(), user);
  assert.deepEqual(redirects, []);
});

test('offline access uses only a recently verified authorized user cached on this device', async (t) => {
  const storage = memoryStorage();
  const user = { id: 'offline-fixture', app_metadata: { authorized: true, role: 'staff' } };
  rememberVerifiedUser(user, storage);
  const { module, redirects } = await loadAuth(t, { auth: {} });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: { onLine: false } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: storage });

  assert.deepEqual(await module.requireAuthorizedUser(), user);
  assert.deepEqual(redirects, []);
});
