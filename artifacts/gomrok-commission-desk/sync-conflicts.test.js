import test from 'node:test';
import assert from 'node:assert/strict';
import { hasSyncedParent, mergeSyncedRows, normalizeSyncDate, uploadQueuedRow } from './sync-utils.js';

test('sync converts stored Shamsi dates to ISO and rejects invalid dates', () => {
  assert.equal(normalizeSyncDate('2026-11-04'), '2026-11-04');
  assert.equal(normalizeSyncDate('۱۴۰۵/۰۸/۱۳'), '2026-11-04');
  assert.throws(() => normalizeSyncDate('۱۴۰۵/۱۳/۴۰'), { code: 'INVALID_DATE' });
});

test('linked rows sync only after their parent is confirmed on the server', () => {
  const id = 'f0000000-0000-4000-8000-000000000001';
  assert.equal(hasSyncedParent([{ id, _pending_sync: false }], id), true);
  assert.equal(hasSyncedParent([{ id, _pending_sync: true }], id), false);
  assert.equal(hasSyncedParent([{ id, _pending_sync: false, _sync_conflict: {} }], id), false);
  assert.equal(hasSyncedParent([], id), false);
  assert.equal(hasSyncedParent([{ id: 'local-parent', _pending_sync: false }], 'local-parent'), false);
});

function createRevisionClient(seed) {
  const rows = new Map(seed.map((row) => [row.id, structuredClone(row)]));
  const calls = [];
  return {
    rows,
    calls,
    from(table) {
      return {
        update(payload) {
          const filters = {};
          calls.push({ method: 'update', table, payload: structuredClone(payload), filters });
          const query = {
            eq(key, value) {
              filters[key] = value;
              return query;
            },
            select() {
              return {
                maybeSingle: async () => {
                  const current = rows.get(filters.id);
                  if (!current || Number(current.sync_revision) !== Number(filters.sync_revision)) {
                    return { data: null, error: null };
                  }
                  const updated = { ...current, ...payload };
                  rows.set(updated.id, updated);
                  return { data: structuredClone(updated), error: null };
                },
              };
            },
          };
          return query;
        },
        insert(payload) {
          calls.push({ method: 'insert', table, payload: structuredClone(payload) });
          return {
            select() {
              return {
                single: async () => {
                  if (rows.has(payload.id)) {
                    return { data: null, error: { code: '23505', message: 'duplicate key' } };
                  }
                  const inserted = { ...payload, sync_revision: 1 };
                  rows.set(inserted.id, inserted);
                  return { data: structuredClone(inserted), error: null };
                },
              };
            },
          };
        },
        select() {
          const filters = {};
          const query = {
            eq(key, value) {
              filters[key] = value;
              return query;
            },
            maybeSingle: async () => ({
              data: rows.has(filters.id) ? structuredClone(rows.get(filters.id)) : null,
              error: null,
            }),
          };
          return query;
        },
      };
    },
  };
}

test('two devices editing revision 1 cannot overwrite each other; a deliberate local choice becomes revision 3', async () => {
  const client = createRevisionClient([
    { id: 'vehicle-1', amount: 100, notes: 'original', sync_revision: 1 },
  ]);
  const deviceA = {
    id: 'vehicle-1', amount: 120, notes: 'A edit', updated_at: '2026-11-02T10:00:00.000Z',
    _sync_base_revision: 1, _pending_sync: true,
  };
  const deviceB = {
    id: 'vehicle-1', amount: 80, notes: 'B edit', updated_at: '2026-11-02T10:01:00.000Z',
    _sync_base_revision: 1, _pending_sync: true,
  };

  const savedB = await uploadQueuedRow(client, 'truck_commissions', {
    id: deviceB.id, amount: deviceB.amount, notes: deviceB.notes, updated_at: deviceB.updated_at,
  }, deviceB);
  assert.equal(savedB.error, null);
  assert.equal(deviceB._sync_base_revision, 2);
  assert.equal(deviceB._pending_sync, false);

  const staleA = await uploadQueuedRow(client, 'truck_commissions', {
    id: deviceA.id, amount: deviceA.amount, notes: deviceA.notes, updated_at: deviceA.updated_at,
  }, deviceA);
  assert.equal(staleA.conflict, true);
  assert.equal(deviceA.amount, 120);
  assert.equal(deviceA._pending_sync, true);
  assert.equal(deviceA._sync_conflict.remoteRow.amount, 80);
  assert.equal(client.rows.get('vehicle-1').amount, 80);
  assert.equal(client.rows.get('vehicle-1').sync_revision, 2);
  assert.equal(client.calls.every((call) => call.method !== 'upsert'), true);

  // The operator explicitly chooses the local version using the shown server
  // revision as the new base; the next atomic write advances it to revision 3.
  deviceA._sync_base_revision = deviceA._sync_conflict.remoteRow.sync_revision;
  delete deviceA._sync_conflict;
  const deliberateChoice = await uploadQueuedRow(client, 'truck_commissions', {
    id: deviceA.id, amount: deviceA.amount, notes: deviceA.notes, updated_at: deviceA.updated_at,
  }, deviceA);
  assert.equal(deliberateChoice.error, null);
  assert.equal(deviceA._pending_sync, false);
  assert.equal(deviceA._sync_base_revision, 3);
  assert.equal(client.rows.get('vehicle-1').amount, 120);
  assert.equal(client.rows.get('vehicle-1').sync_revision, 3);
});

test('offline edits retain both snapshots after refresh and remotely deleted rows are not resurrected silently', () => {
  const conflicted = mergeSyncedRows(
    [{ id: 'ledger-1', amount: 90, sync_revision: 4 }],
    [{ id: 'ledger-1', amount: 100, _sync_base_revision: 3, _pending_sync: true }],
  );
  assert.equal(conflicted[0].amount, 100);
  assert.equal(conflicted[0]._sync_conflict.remoteRow.amount, 90);
  assert.equal(conflicted[0]._pending_sync, true);
  const afterReload = mergeSyncedRows(
    [{ id: 'ledger-1', amount: 90, sync_revision: 4 }],
    JSON.parse(JSON.stringify(conflicted)),
  );
  assert.equal(afterReload[0].amount, 100);
  assert.equal(afterReload[0]._sync_conflict.remoteRow.amount, 90);

  const deleted = mergeSyncedRows([], [
    { id: 'ledger-deleted', amount: 100, _sync_base_revision: 2, _pending_sync: true },
  ]);
  assert.equal(deleted.length, 1);
  assert.equal(deleted[0]._sync_conflict.reason, 'remote_deleted');
  assert.equal(deleted[0]._sync_conflict.remoteRow, null);
});

test('new offline entries still insert without needing a server revision', async () => {
  const client = createRevisionClient([]);
  const row = { id: 'offline-new', amount: 25, _pending_sync: true };
  const result = await uploadQueuedRow(client, 'daily_transactions', {
    id: row.id, amount: row.amount,
  }, row);
  assert.equal(result.error, null);
  assert.equal(row._sync_base_revision, 1);
  assert.equal(row._pending_sync, false);
  assert.equal(client.calls[0].method, 'insert');
});

test('an empty insert response cannot replace a local amount with zero', async () => {
  const client = {
    from() {
      return {
        insert() {
          return {
            select() {
              return { single: async () => ({ data: [], error: null }) };
            },
          };
        },
      };
    },
  };
  const row = { id: 'offline-personal-entry', amount: 120, _pending_sync: true };

  const result = await uploadQueuedRow(client, 'partner_transactions', { amount: 120 }, row);

  assert.ok(result.error);
  assert.equal(row.amount, 120);
  assert.equal(row._pending_sync, true);
  assert.equal(row._sync_base_revision, undefined);
});
