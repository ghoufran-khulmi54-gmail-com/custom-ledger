import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountingBackup, validateAccountingData } from './backup-domain.js';
import { DEFAULT_PARTNERS } from './partner-domain.js';

function makeBackup(draw, overrides = {}) {
  return createAccountingBackup({
    records: [],
    remittances: [],
    partners: DEFAULT_PARTNERS.map((partner) => ({ ...partner })),
    partnerTransactions: [],
    sarafTransactions: [],
    dailyTransactions: [{
      id: 'draw-1',
      transaction_type: 'partner_draw',
      category: 'partner_draw',
      partner_id: DEFAULT_PARTNERS[0].id,
      amount: 100,
      transaction_date: '2026-11-24',
      payment_source: 'company_cash',
      ...draw,
    }],
    customerInvoices: [],
    remittanceReceipts: [],
    localAuditEvents: [],
    ...overrides,
  });
}

test('accounting backup preserves a company-cash personal draw as separate from expenses', () => {
  const backup = makeBackup();
  assert.equal(validateAccountingData(backup.data), true);
  assert.equal(backup.data.dailyTransactions[0].transaction_type, 'partner_draw');
  assert.equal(backup.data.dailyTransactions[0].category, 'partner_draw');
});

test('accounting backup accepts a remittance-funded draw without a vehicle link', () => {
  const backup = makeBackup({
    payment_source: 'remittance_cash',
    funding_remittance_id: 'r-1',
  }, {
    remittances: [{ id: 'r-1', remittance_number: '3' }],
  });

  assert.equal(validateAccountingData(backup.data), true);
});

test('accounting backup rejects draws with invalid partner, source link, or vehicle attribution', () => {
  assert.throws(() => validateAccountingData(makeBackup({
    partner_id: 'missing-partner',
  }).data), /نوع یا پیوند تراکنش روزانه معتبر نیست/);
  assert.throws(() => validateAccountingData(makeBackup({
    payment_source: 'company_cash',
    funding_remittance_id: 'r-1',
  }, { remittances: [{ id: 'r-1' }] }).data), /منبع برداشت با حواله/);
  assert.throws(() => validateAccountingData(makeBackup({
    payment_source: 'remittance_cash',
    funding_remittance_id: 'missing-remittance',
  }).data), /حوالهٔ منبع مصرف پیدا نشد/);
  assert.throws(() => validateAccountingData(makeBackup({
    vehicle_id: 'vehicle-1',
  }).data), /موتر دفتر روزانه پیدا نشد/);
});
