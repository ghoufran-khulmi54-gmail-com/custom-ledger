import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLedgerDrilldownHref,
  filterDailyLedgerRows,
  filterRemittanceRows,
  filterSarafLedgerRows,
} from './ledger-drilldown-domain.js';

const vehicles = [
  { id: 'vehicle-1', plate_number: 'P-1', remittance_id: 'remit-1' },
  { id: 'vehicle-2', plate_number: 'P-2', remittance_id: 'remit-2' },
];

test('dashboard ledger links keep currency, linked IDs, and all-date intent', () => {
  const href = buildLedgerDrilldownHref('daily', {
    allDates: true,
    currency: 'USD',
    transactionType: 'expense',
    vehicleId: 'vehicle-1',
    remittanceId: 'remit-1',
  });
  const url = new URL(href, 'https://example.test');
  assert.equal(url.searchParams.get('view'), 'daily');
  assert.equal(url.searchParams.get('allDates'), '1');
  assert.equal(url.searchParams.get('currency'), 'USD');
  assert.equal(url.searchParams.get('transactionType'), 'expense');
  assert.equal(url.searchParams.get('vehicleId'), 'vehicle-1');
  assert.equal(url.searchParams.get('remittanceId'), 'remit-1');
  assert.throws(() => buildLedgerDrilldownHref('history'), /Unsupported ledger view/);
});

test('daily ledger filters honor currency and include vehicle-linked remittance expenses', () => {
  const rows = [
    { id: 'daily-1', transaction_type: 'expense', category: 'other_expense', amount: 10, currency: 'AFN', vehicle_id: 'vehicle-1' },
    { id: 'daily-2', transaction_type: 'expense', category: 'border_consumption', amount: 20, currency: 'USD', vehicle_id: 'vehicle-1' },
    { id: 'daily-3', transaction_type: 'expense', category: 'other_expense', amount: 30, currency: 'USD', funding_remittance_id: 'remit-1' },
    { id: 'daily-4', transaction_type: 'income', category: 'other_expense', amount: 40, currency: 'USD', vehicle_id: 'vehicle-1' },
    { id: 'daily-5', transaction_type: 'expense', category: 'other_expense', amount: 50, currency: 'USD', vehicle_id: 'vehicle-2' },
  ];
  const matched = filterDailyLedgerRows(rows, {
    currency: 'USD',
    transactionType: 'expense',
    remittanceId: 'remit-1',
  }, vehicles);
  assert.deepEqual(matched.map(({ id }) => id), ['daily-2', 'daily-3']);
});

test('daily ledger filters include vehicles nested in a grouped payout', () => {
  const payout = {
    id: 'payout-1',
    transaction_type: 'partner_settlement',
    vehicle_allocations: [
      { vehicle_id: 'vehicle-1', amount: 60 },
      { vehicle_id: 'vehicle-2', amount: 40 },
    ],
  };
  assert.deepEqual(
    filterDailyLedgerRows([payout], { vehicleId: 'vehicle-2' }, vehicles).map(({ id }) => id),
    ['payout-1'],
  );
  assert.deepEqual(
    filterDailyLedgerRows([payout], { remittanceId: 'remit-1' }, vehicles).map(({ id }) => id),
    ['payout-1'],
  );
});

test('Saraf and remittance filters preserve their vehicle and remittance relationships', () => {
  const saraf = [
    { id: 'saraf-1', currency: 'AFN', transaction_type: 'advance', vehicle_id: 'vehicle-1' },
    { id: 'saraf-2', currency: 'USD', transaction_type: 'repayment', remittance_id: 'remit-1' },
    { id: 'saraf-3', currency: 'USD', transaction_type: 'advance', vehicle_id: 'vehicle-2' },
  ];
  assert.deepEqual(
    filterSarafLedgerRows(saraf, { currency: 'USD', remittanceId: 'remit-1' }, vehicles)
      .map(({ id }) => id),
    ['saraf-2'],
  );
  assert.deepEqual(
    filterRemittanceRows([{ id: 'remit-1' }, { id: 'remit-2' }], { vehicleId: 'vehicle-2' }, vehicles)
      .map(({ id }) => id),
    ['remit-2'],
  );
});
