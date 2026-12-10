import test from 'node:test';
import assert from 'node:assert/strict';
import { isStorageQuotaError, writeStorageAtomically } from './storage-domain.js';

function memoryStorage({ failOnValue } = {}) {
  const values = new Map();
  return {
    values,
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) {
      if (value === failOnValue) {
        const error = new Error('Storage quota exceeded');
        error.name = 'QuotaExceededError';
        throw error;
      }
      values.set(key, String(value));
    },
    removeItem(key) { values.delete(key); },
  };
}

test('quota failure rolls back earlier writes and preserves the previous records', () => {
  const storage = memoryStorage({ failOnValue: 'new-remittances' });
  storage.setItem('records', 'old-records');
  storage.setItem('remittances', 'old-remittances');

  assert.throws(
    () => writeStorageAtomically(storage, { records: 'new-records', remittances: 'new-remittances' }),
    (error) => error.localStorageWriteFailure && error.storageQuotaExceeded,
  );
  assert.equal(storage.getItem('records'), 'old-records');
  assert.equal(storage.getItem('remittances'), 'old-remittances');
});

test('quota failure removes newly created keys during rollback', () => {
  const storage = memoryStorage({ failOnValue: 'too-large' });
  storage.setItem('existing', 'unchanged');

  assert.throws(() => writeStorageAtomically(storage, {
    existing: 'updated',
    newKey: 'too-large',
  }), (error) => error.localStorageWriteFailure);
  assert.equal(storage.getItem('existing'), 'unchanged');
  assert.equal(storage.getItem('newKey'), null);
});

test('identifies browser quota errors and leaves unrelated errors distinct', () => {
  assert.equal(isStorageQuotaError({ name: 'QuotaExceededError' }), true);
  assert.equal(isStorageQuotaError({ code: 22 }), true);
  assert.equal(isStorageQuotaError(new Error('disk full')), true);
  assert.equal(isStorageQuotaError(new Error('permission denied')), false);
});
