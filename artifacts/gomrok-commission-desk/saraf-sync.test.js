import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSyncedRowsPreservingLocal } from './sync-utils.js';

test('unsupported Saraf currency rows stay local and do not overwrite the server version', () => {
  const merged = mergeSyncedRowsPreservingLocal(
    [
      { id: 'legacy-usd', amount: 80, sync_revision: 4 },
      { id: 'afn', amount: 120, sync_revision: 2 },
    ],
    [
      { id: 'legacy-usd', amount: 80, currency: 'USD', _pending_sync: false, _sync_base_revision: 4 },
      { id: 'legacy-local', amount: 25, currency: 'USD', _pending_sync: false },
      { id: 'afn', amount: 120, currency: 'AFN', _pending_sync: false, _sync_base_revision: 2 },
    ],
    [],
    (row) => Boolean(row.currency && row.currency !== 'AFN'),
  );

  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.filter((row) => row.currency === 'USD').map((row) => [row.id, row._pending_sync]),
    [['legacy-usd', true], ['legacy-local', true]],
  );
  assert.equal(merged.find((row) => row.id === 'legacy-usd').amount, 80);
  assert.equal(merged.find((row) => row.id === 'afn')._pending_sync, false);
});

test('deleted unsupported Saraf currency rows are not restored by the local-only merge', () => {
  const merged = mergeSyncedRowsPreservingLocal(
    [{ id: 'deleted-usd', amount: 80, sync_revision: 4 }],
    [{ id: 'deleted-usd', amount: 80, currency: 'USD', _pending_sync: false }],
    ['deleted-usd'],
    (row) => Boolean(row.currency && row.currency !== 'AFN'),
  );

  assert.deepEqual(merged, []);
});
