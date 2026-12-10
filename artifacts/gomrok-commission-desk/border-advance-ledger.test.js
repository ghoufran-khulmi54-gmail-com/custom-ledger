import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCashDrawerPosition,
  calculateDailyLedgerSummary,
} from './daily-ledger-domain.js';
import { calculateRemittanceCashPosition } from './remittance-cash-domain.js';

const rows = [
  { id: 'advance', transaction_type: 'border_advance', amount: 46500, currency: 'AFN', transaction_date: '2026-11-24', payment_source: 'company_cash' },
  { id: 'spent', transaction_type: 'expense', category: 'border_consumption', amount: 30000, currency: 'AFN', transaction_date: '2026-11-24', payment_source: 'border_advance', advance_transaction_id: 'advance' },
  { id: 'return', transaction_type: 'border_advance_return', amount: 10000, currency: 'AFN', transaction_date: '2026-11-24', advance_transaction_id: 'advance' },
  { id: 'income', transaction_type: 'income', amount: 2000, currency: 'AFN', transaction_date: '2026-11-24' },
  { id: 'payout', transaction_type: 'partner_settlement', amount: 1000, currency: 'AFN', transaction_date: '2026-11-24' },
];

test('advances leave profit until expenses are settled and affect cash only once', () => {
  const summary = calculateDailyLedgerSummary(rows);
  assert.equal(summary.expenses, 30000);
  assert.equal(summary.cashExpenses, 0);
  assert.equal(summary.advances, 46500);
  assert.equal(summary.advanceReturns, 10000);
  assert.equal(summary.cashNet, -35500);

  const drawer = calculateCashDrawerPosition({
    dailyTransactions: rows,
    date: '2026-11-24',
    currency: 'AFN',
  });
  assert.equal(drawer.inflows, 12000);
  assert.equal(drawer.outflows, 47500);
  assert.equal(drawer.closingBalance, -35500);
});

test('a remittance-funded advance reduces available remittance cash once', () => {
  const position = calculateRemittanceCashPosition('rem-1', 60000, [
    {
      transaction_type: 'border_advance',
      funding_remittance_id: 'rem-1',
      payment_source: 'remittance_cash',
      amount: 15000,
    },
    {
      transaction_type: 'expense',
      payment_source: 'border_advance',
      advance_transaction_id: 'adv-1',
      amount: 12000,
    },
  ], [], [{ remittance_id: 'rem-1', amount: 60000 }]);
  assert.equal(position.fundedExpensesPaid, 15000);
  assert.equal(position.availableCash, 45000);
});
