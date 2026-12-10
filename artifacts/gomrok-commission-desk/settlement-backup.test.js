import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountingBackup, validateAccountingData } from './backup-domain.js';
import { DEFAULT_PARTNERS } from './partner-domain.js';

function settlementBackup({ paymentSource = 'remittance_cash', fundingRemittanceId = 'r-1' } = {}) {
  return createAccountingBackup({
    records: [{
      id: 'v-1',
      plate_number: 'TEST-1',
      customer_name: 'Fixture',
      remittance_id: 'r-1',
    }],
    remittances: [{ id: 'r-1' }],
    partners: DEFAULT_PARTNERS.map((partner) => ({ ...partner })),
    partnerTransactions: [],
    sarafTransactions: [],
    dailyTransactions: [{
      id: 'expense-1',
      amount: 10,
      transaction_type: 'expense',
      category: 'border_consumption',
      transaction_date: '2026-10-30',
      vehicle_id: 'v-1',
      funding_remittance_id: fundingRemittanceId,
      payment_source: paymentSource,
    }],
    customerInvoices: [],
    remittanceReceipts: [],
    localAuditEvents: [],
  }).data;
}

test('backup validation keeps expense source aligned with remittance links', () => {
  assert.equal(validateAccountingData(settlementBackup({ paymentSource: 'remittance_cash' })), true);
  assert.throws(
    () => validateAccountingData(settlementBackup({ paymentSource: 'company_cash' })),
    /منبع پرداخت مصرف با حوالهٔ مرتبط/,
  );
  assert.throws(
    () => validateAccountingData(settlementBackup({ paymentSource: 'saraf_deduction', fundingRemittanceId: null })),
    /منبع پرداخت مصرف با حوالهٔ مرتبط/,
  );
});

test('backup preserves an existing payout allocated across vehicles without changing its total', () => {
  const backup = createAccountingBackup({
    records: [
      { id: 'v-1', plate_number: 'TEST-1', customer_name: 'First', remittance_id: 'r-1' },
      { id: 'v-2', plate_number: 'TEST-2', customer_name: 'Second', remittance_id: 'r-1' },
    ],
    remittances: [{ id: 'r-1' }],
    partners: DEFAULT_PARTNERS.map((partner) => ({ ...partner })),
    partnerTransactions: [],
    sarafTransactions: [],
    dailyTransactions: [{
      id: 'old-payout',
      amount: 100,
      transaction_type: 'partner_settlement',
      category: 'partner_settlement',
      payout_group_id: 'old-payout',
      partner_id: DEFAULT_PARTNERS[0].id,
      transaction_date: '2026-10-30',
      vehicle_allocations: [
        { vehicle_id: 'v-1', amount: 60 },
        { vehicle_id: 'v-2', amount: 40 },
      ],
    }],
    customerInvoices: [],
    remittanceReceipts: [],
    localAuditEvents: [],
  });

  assert.equal(validateAccountingData(backup.data), true);
  assert.equal(backup.data.dailyTransactions[0].amount, 100);
  assert.equal(backup.data.dailyTransactions[0].payout_group_id, 'old-payout');
  assert.equal(backup.data.dailyTransactions[0].vehicle_allocations.length, 2);
});

test('backup rejects multi-vehicle payout allocations that do not equal the existing payout', () => {
  const backup = createAccountingBackup({
    records: [
      { id: 'v-1', plate_number: 'TEST-1', customer_name: 'First', remittance_id: 'r-1' },
      { id: 'v-2', plate_number: 'TEST-2', customer_name: 'Second', remittance_id: 'r-1' },
    ],
    remittances: [{ id: 'r-1' }],
    partners: DEFAULT_PARTNERS.map((partner) => ({ ...partner })),
    partnerTransactions: [],
    sarafTransactions: [],
    dailyTransactions: [{
      id: 'old-payout',
      amount: 100,
      transaction_type: 'partner_settlement',
      category: 'partner_settlement',
      partner_id: DEFAULT_PARTNERS[0].id,
      transaction_date: '2026-10-30',
      vehicle_allocations: [
        { vehicle_id: 'v-1', amount: 60 },
        { vehicle_id: 'v-2', amount: 30 },
      ],
    }],
    customerInvoices: [],
    remittanceReceipts: [],
    localAuditEvents: [],
  });

  assert.throws(() => validateAccountingData(backup.data), /جمع پیوندهای موتر/);
});
