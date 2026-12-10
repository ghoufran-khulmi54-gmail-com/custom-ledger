import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountingBackup, planBackupMerge, validateAccountingData } from './backup-domain.js';
import { DEFAULT_PARTNERS } from './partner-domain.js';
import { hasPermission, getUserRole } from './access-domain.js';
import { mergeSyncedRows, fetchAllRows } from './sync-utils.js';
import { createAdminService } from './admin-service.js';

function emptyState() {
  return { records: [], remittances: [], partners: DEFAULT_PARTNERS.map((row) => ({ ...row })),
    partnerTransactions: [], sarafTransactions: [], dailyTransactions: [], customerInvoices: [], localAuditEvents: [] };
}
const invoice = { id: 'invoice-1', invoice_number: 'INV-1', customer_name: 'Customer', amount: 500,
  invoice_date: '2026-10-30', due_date: null, vehicle_id: null };
const payment = { id: 'payment-1', transaction_type: 'customer_payment', category: 'customer_payment',
  customer_invoice_id: invoice.id, partner_id: null, amount: 150, transaction_date: '2026-10-30' };

test('roles use trusted metadata only, preserve legacy owners, and reject unknown roles', () => {
  const legacy = { app_metadata: { authorized: true } };
  const staff = { app_metadata: { authorized: true, role: 'staff' }, user_metadata: { role: 'admin' } };
  assert.equal(getUserRole(legacy), 'admin');
  for (const permission of ['read', 'write']) assert.equal(hasPermission(staff, permission), true);
  for (const permission of ['delete', 'restore', 'import', 'settle', 'backup']) assert.equal(hasPermission(staff, permission), false);
  assert.equal(getUserRole({ app_metadata: { authorized: true, role: 'owner' } }), 'none');
  assert.equal(hasPermission({ user_metadata: { authorized: true, role: 'admin' } }, 'delete'), false);
});

test('local audit summarizes changes to multi-vehicle payout allocations', () => {
  const state = { user: { id: 'admin-1' }, localAuditEvents: [] };
  const service = createAdminService({
    state,
    storageKeys: {},
    render: () => {},
    saveAllData: () => {},
    recomputeRecords: () => {},
    showToast: () => {},
    syncWithSupabase: () => {},
    escapeHtml: (value) => String(value),
    ensurePermission: () => true,
  });
  const previous = {
    id: 'payout-1',
    transaction_type: 'partner_settlement',
    category: 'partner_settlement',
    partner_id: 'partner-1',
    amount: 100,
    vehicle_id: null,
  };
  const updated = {
    ...previous,
    vehicle_allocations: [
      { vehicle_id: 'vehicle-1', amount: 60 },
      { vehicle_id: 'vehicle-2', amount: 40 },
    ],
  };

  const event = service.createAuditEvent('UPDATE', 'daily_transactions', updated, previous);
  assert.match(event.summary, /vehicle_allocations:/);
  assert.doesNotMatch(event.summary, /\[object Object\]/);
});

test('backups contain only financial fields, never session or user credentials', () => {
  const state = { ...emptyState(), user: { password: 'private', session: 'private' }, access_token: 'private' };
  state.customerInvoices = [{ ...invoice, access_token: 'private' }];
  const backup = createAccountingBackup(state);
  assert.equal(backup.version, 1);
  assert.equal(JSON.stringify(backup).includes('private'), false);
  assert.equal(backup.data.customerInvoices[0].amount, 500);
});

test('restore merges invoice parents and payments without overwriting current data', () => {
  const current = emptyState();
  current.customerInvoices = [{ ...invoice, amount: 600 }];
  const source = { ...emptyState(), customerInvoices: [invoice], dailyTransactions: [payment] };
  const result = planBackupMerge(current, createAccountingBackup(source));
  assert.equal(result.added, 1);
  assert.equal(result.conflicts, 1);
  assert.equal(result.merged.customerInvoices[0].amount, 600);
  assert.equal(result.merged.dailyTransactions[0].customer_invoice_id, invoice.id);
  assert.equal(result.merged.dailyTransactions[0]._pending_sync, true);
  assert.equal(current.dailyTransactions.length, 0);
});

test('restore preview summarizes grouped payout totals and each vehicle allocation', () => {
  const firstVehicle = {
    id: 'vehicle-a', plate_number: 'PLATE-A', customer_name: 'Customer A',
    remittance_id: 'remittance-a', truck_commission: 100,
  };
  const secondVehicle = {
    id: 'vehicle-b', plate_number: 'PLATE-B', customer_name: 'Customer B',
    remittance_id: 'remittance-a', truck_commission: 100,
  };
  const backup = createAccountingBackup({
    ...emptyState(),
    remittances: [{ id: 'remittance-a', remittance_number: 'R-1', total_amount: 200 }],
    records: [firstVehicle, secondVehicle],
    dailyTransactions: [{
      id: 'payout-a',
      payout_group_id: 'payout-group-a',
      transaction_type: 'partner_settlement',
      category: 'partner_settlement',
      partner_id: DEFAULT_PARTNERS[0].id,
      vehicle_id: null,
      vehicle_allocations: [
        { vehicle_id: firstVehicle.id, amount: 3 },
        { vehicle_id: secondVehicle.id, amount: 3 },
      ],
      amount: 6,
      transaction_date: '2026-11-14',
      description: 'Grouped payout',
    }],
  });
  const preview = planBackupMerge(emptyState(), backup);
  assert.deepEqual(preview.payoutSplits, [{
    id: 'payout-group-a',
    description: 'Grouped payout',
    transactionDate: '2026-11-14',
    partnerName: DEFAULT_PARTNERS[0].name,
    amount: 6,
    allocations: [
      { vehicleId: 'vehicle-a', amount: 3, vehicleLabel: 'PLATE-A' },
      { vehicleId: 'vehicle-b', amount: 3, vehicleLabel: 'PLATE-B' },
    ],
  }]);
});

test('restore does not resurrect an entry in the current deletion journal or replay archived deletes', () => {
  const source = { ...emptyState(), customerInvoices: [invoice], pendingRecordDeletes: ['remote-record'] };
  const current = { ...emptyState(), pendingCustomerInvoiceDeletes: [invoice.id] };
  const result = planBackupMerge(current, createAccountingBackup(source));
  assert.equal(result.added, 0);
  assert.equal(result.conflicts, 1);
  assert.equal(result.merged.customerInvoices.length, 0);
  assert.equal(current.pendingRecordDeletes, undefined);
});

test('opt-in recovery restores backed-up rows and clears only the current device delete journals', () => {
  const source = { ...emptyState(), customerInvoices: [invoice], dailyTransactions: [payment],
    pendingRecordDeletes: ['archive-delete-is-never-replayed'] };
  const current = { ...emptyState(), pendingCustomerInvoiceDeletes: [invoice.id],
    pendingDailyTransactionDeletes: [payment.id], pendingRecordDeletes: ['not-in-backup'] };
  const result = planBackupMerge(current, createAccountingBackup(source), { restorePendingDeletes: true });

  assert.equal(result.added, 2);
  assert.equal(result.restored, 2);
  assert.equal(result.conflicts, 0);
  assert.equal(result.cancelledDeleteCount, 3);
  assert.equal(result.counts.customerInvoices.restored, 1);
  assert.equal(result.counts.dailyTransactions.restored, 1);
  assert.equal(result.merged.customerInvoices[0]._pending_sync, true);
  assert.equal(result.merged.dailyTransactions[0]._pending_sync, true);
  const remoteInvoice = mergeSyncedRows([{ id: invoice.id, amount: 450, sync_revision: 4 }],
    result.merged.customerInvoices);
  assert.equal(remoteInvoice[0].amount, invoice.amount);
  assert.equal(remoteInvoice[0]._sync_conflict.remoteRow.amount, 450);
  assert.deepEqual(result.pendingDeletes, {
    pendingRecordDeletes: [],
    pendingRemittanceDeletes: [],
    pendingPartnerTransactionDeletes: [],
    pendingSarafTransactionDeletes: [],
    pendingDailyTransactionDeletes: [],
    pendingCustomerInvoiceDeletes: [],
    pendingRemittanceReceiptDeletes: [],
  });
  assert.deepEqual(current.pendingCustomerInvoiceDeletes, [invoice.id]);
  assert.deepEqual(current.pendingDailyTransactionDeletes, [payment.id]);
  assert.deepEqual(current.pendingRecordDeletes, ['not-in-backup']);
});

test('invalid restore cannot import an overpayment or missing parent', () => {
  const state = { ...emptyState(), customerInvoices: [invoice], dailyTransactions: [{ ...payment, amount: 501 }] };
  assert.throws(() => planBackupMerge(emptyState(), createAccountingBackup(state)), /پرداخت مشتری/);
  state.dailyTransactions = [payment];
  state.customerInvoices = [];
  assert.throws(() => validateAccountingData(state), /پیوند/);
});

test('backup validation rejects duplicate invoice numbers and altered partner shares', () => {
  const state = { ...emptyState(), customerInvoices: [invoice, { ...invoice, id: 'other' }] };
  assert.throws(() => validateAccountingData(state), /تکراری/);
  state.customerInvoices = [];
  state.partners[0].share_percent = 60;
  assert.throws(() => validateAccountingData(state), /درصد/);
});

test('backup validation accepts general expenses funded by a remittance without a vehicle', () => {
  const state = {
    ...emptyState(),
    remittances: [{ id: 'remittance-1' }],
    dailyTransactions: [{
      id: 'expense-1',
      transaction_type: 'expense',
      category: 'other_expense',
      amount: 500,
      transaction_date: '2026-11-01',
      vehicle_id: null,
      funding_remittance_id: 'remittance-1',
      partner_id: null,
      customer_invoice_id: null,
    }],
  };
  assert.equal(validateAccountingData(state), true);
});

test('backup validation rejects funding links to a different vehicle remittance', () => {
  const state = {
    ...emptyState(),
    remittances: [{ id: 'remittance-1' }, { id: 'remittance-2' }],
    records: [{
      id: 'vehicle-1',
      plate_number: 'TEST-1',
      customer_name: 'Test customer',
      remittance_id: 'remittance-2',
    }],
    dailyTransactions: [{
      id: 'expense-1',
      transaction_type: 'expense',
      category: 'other_expense',
      amount: 500,
      transaction_date: '2026-11-01',
      vehicle_id: 'vehicle-1',
      funding_remittance_id: 'remittance-1',
      partner_id: null,
      customer_invoice_id: null,
    }],
  };
  assert.throws(() => validateAccountingData(state), /همان حواله/);
});

test('restore refuses unsupported formats and secret-bearing JSON', () => {
  assert.throws(() => planBackupMerge(emptyState(), { format: 'other', version: 1, data: {} }), /قالب/);
  const backup = createAccountingBackup(emptyState());
  backup.session = 'must-not-be-accepted';
  assert.throws(() => planBackupMerge(emptyState(), backup), /غیرمجاز/);
});

test('remote edits are preserved as conflicts while new local rows stay queued', () => {
  const rows = mergeSyncedRows([{ id: 'same', amount: 10, sync_revision: 2 }], [
    { id: 'same', amount: 20, _sync_base_revision: 1, _pending_sync: true },
    { id: 'remote-deleted', _pending_sync: false },
    { id: 'offline-new', _pending_sync: true },
    { id: 'queued-delete', _pending_sync: true },
  ], ['queued-delete']);
  assert.deepEqual(rows.map((row) => row.id), ['same', 'offline-new']);
  assert.equal(rows[0].amount, 20);
  assert.equal(rows[0]._sync_conflict.remoteRow.amount, 10);
  assert.equal(rows[0]._sync_conflict.remoteRow.sync_revision, 2);
  assert.equal(rows[0]._pending_sync, true);
});

test('shared table reads fetch beyond the Data API response limit', async () => {
  const data = Array.from({ length: 501 }, (_, id) => ({ id: String(id) }));
  const ranges = [];
  const client = { from: () => ({ select: () => ({ order: () => ({
    range: async (start, end) => { ranges.push([start, end]); return { data: data.slice(start, end + 1), error: null }; },
  }) }) }) };
  assert.equal((await fetchAllRows(client, 'customer_invoices')).length, 501);
  assert.deepEqual(ranges, [[0, 499], [500, 999]]);
});
