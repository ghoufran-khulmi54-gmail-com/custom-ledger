import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSyncedRows, uploadQueuedRow } from './sync-utils.js';

function memoryStorage() {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, String(value)),
  };
}

test('offline new row remains queued after a failed insert and clears after a successful retry', async () => {
  const storage = memoryStorage();
  const pending = {
    id: 'offline-fixture-only',
    transaction_type: 'border_expense',
    amount: 1234,
    _pending_sync: true,
  };

  storage.setItem('gomrok_daily_transactions', JSON.stringify([pending]));
  const restored = JSON.parse(storage.getItem('gomrok_daily_transactions'));
  const afterFailedAttempt = mergeSyncedRows([], restored);
  assert.equal(afterFailedAttempt.length, 1);
  assert.equal(afterFailedAttempt[0]._pending_sync, true);
  assert.equal(afterFailedAttempt[0].id, 'offline-fixture-only');

  const row = afterFailedAttempt[0];
  const responses = [
    { data: null, error: new Error('test network failure') },
    { data: { ...pending, amount: '1234', sync_revision: 1 }, error: null },
  ];
  const calls = [];
  const testClient = {
    from: (table) => ({
      insert: (payload) => {
        calls.push({ table, payload });
        return { select: () => ({ single: async () => responses.shift() }) };
      },
    }),
  };
  const payload = { transaction_type: 'border_expense', amount: 1234 };
  let saves = 0;
  const persist = () => {
    saves += 1;
    storage.setItem('gomrok_daily_transactions', JSON.stringify([row]));
  };

  const failed = await uploadQueuedRow(testClient, 'daily_transactions', payload, row, { persist });
  assert.ok(failed.error);
  assert.equal(row._pending_sync, true);
  assert.equal(saves, 0);

  const retried = await uploadQueuedRow(testClient, 'daily_transactions', payload, row, {
    normalize: (data) => ({ amount: Number(data.amount) || 0 }),
    persist,
  });
  assert.equal(retried.error, null);
  assert.equal(row._pending_sync, false);
  assert.equal(row.amount, 1234);
  assert.equal(saves, 1);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].table, 'daily_transactions');
  assert.equal(calls[0].payload.amount, 1234);
  assert.equal(row._sync_base_revision, 1);

  const afterRetry = mergeSyncedRows(
    [{ ...row }],
    JSON.parse(storage.getItem('gomrok_daily_transactions')),
  );
  assert.equal(afterRetry.length, 1);
  assert.equal(afterRetry[0]._pending_sync, false);
});
