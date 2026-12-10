import { getUserRole } from './access-domain.js';

const KEY = 'gomrok_last_verified_access';
export const OFFLINE_ACCESS_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

// Device-local convenience, NOT server authorization. Every online synchronization
// must reverify Auth before it can send queued data; RLS remains authoritative.
export function rememberVerifiedUser(user, storage = globalThis.localStorage, now = Date.now()) {
  if (getUserRole(user) === 'none') return;
  try {
    storage?.setItem(KEY, JSON.stringify({
      user: { id: user.id, email: user.email, app_metadata: user.app_metadata },
      verifiedAt: now,
    }));
  } catch { /* Online use remains possible when browser storage is unavailable. */ }
}

export function readOfflineUser(storage = globalThis.localStorage, now = Date.now()) {
  try {
    const grant = JSON.parse(storage?.getItem(KEY) || 'null');
    const age = now - grant?.verifiedAt;
    if (!grant?.user?.id || !Number.isFinite(age) || age < 0 ||
        age > OFFLINE_ACCESS_MAX_AGE || getUserRole(grant.user) === 'none') return null;
    return grant.user;
  } catch { return null; }
}

export function forgetOfflineUser(storage = globalThis.localStorage) {
  try { storage?.removeItem(KEY); } catch { /* No financial data is removed. */ }
}

export function isConnectivityError(error) {
  return Boolean(error && (
    error.name === 'AuthRetryableFetchError' || error.name === 'TypeError' ||
    error.status === 0 || /network|failed to fetch|fetch failed|offline/i.test(error.message || '')
  ));
}
