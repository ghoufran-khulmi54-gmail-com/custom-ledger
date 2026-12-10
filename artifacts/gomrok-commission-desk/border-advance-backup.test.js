import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAccountingData } from './backup-domain.js';
import { DEFAULT_PARTNERS } from './partner-domain.js';

function makeData(dailyTransactions, overrides = {}) {
  return {
    records: [],
    remittances: [],
    partners: DEFAULT_PARTNERS.map((partner) => ({ ...partner })),
    partnerTransactions: [],
    sarafTransactions: [],
    dailyTransactions,
    customerInvoices: [],
    remittanceReceipts: [],
    clearanceTrackingCases: [],
    localAuditEvents: [],
    ...overrides,
  };
}

const advance = {
  id: 'advance-1',
  transaction_type: 'border_advance',
  category: 'border_advance',
  payment_source: 'company_cash',
  advance_recipient: 'مسئول ترخیص',
  amount: 46500,
  transaction_date: '2026-11-24',
};

test('backup validation accepts an advance settled by actual border expense and returned balance', () => {
  const data = makeData([
    advance,
    {
      id: 'expense-1',
      transaction_type: 'expense',
      category: 'border_consumption',
      payment_source: 'border_advance',
      advance_transaction_id: 'advance-1',
      amount: 30000,
      transaction_date: '2026-11-24',
    },
    {
      id: 'return-1',
      transaction_type: 'border_advance_return',
      category: 'border_advance_return',
      advance_transaction_id: 'advance-1',
      amount: 16500,
      transaction_date: '2026-11-24',
    },
  ]);
  assert.equal(validateAccountingData(data), true);
});

test('backup validation rejects settlements that exceed a border advance', () => {
  const data = makeData([
    advance,
    {
      id: 'expense-1',
      transaction_type: 'expense',
      category: 'border_consumption',
      payment_source: 'border_advance',
      advance_transaction_id: 'advance-1',
      amount: 46501,
      transaction_date: '2026-11-24',
    },
  ]);
  assert.throws(() => validateAccountingData(data), /تصفیه و برگشت از مبلغ پیش‌پرداخت بیشتر می‌شود/);
});

test('backup validation requires remittance-funded advances to link a vehicle from that remittance', () => {
  const data = makeData([{
    ...advance,
    payment_source: 'remittance_cash',
    vehicle_id: 'vehicle-1',
    funding_remittance_id: 'remittance-1',
  }], {
    remittances: [{ id: 'remittance-1', remittance_number: '3' }],
    records: [{
      id: 'vehicle-1',
      plate_number: 'BLH464',
      customer_name: 'مشتری',
      remittance_id: 'remittance-1',
    }],
  });
  assert.equal(validateAccountingData(data), true);
  data.records[0].remittance_id = null;
  assert.throws(() => validateAccountingData(data), /همان حواله/);
});
