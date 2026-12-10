import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getBorderAdvanceBalance,
  getBorderAdvanceBalances,
  isBorderAdvanceSettlementAllowed,
} from './border-advance-domain.js';

const transactions = [
  { id: 'advance-1', transaction_type: 'border_advance', amount: 46500 },
  { id: 'expense-1', transaction_type: 'expense', advance_transaction_id: 'advance-1', amount: 30000 },
  { id: 'return-1', transaction_type: 'border_advance_return', advance_transaction_id: 'advance-1', amount: 5000 },
  { id: 'advance-2', transaction_type: 'border_advance', amount: 1000 },
];

test('advance balance subtracts actual expenses and returned cash only', () => {
  assert.deepEqual(getBorderAdvanceBalances(transactions).map((row) => ({
    amount: row.amount,
    expenseSettled: row.expenseSettled,
    returned: row.returned,
    outstanding: row.outstanding,
    isSettled: row.isSettled,
  })), [
    { amount: 46500, expenseSettled: 30000, returned: 5000, outstanding: 11500, isSettled: false },
    { amount: 1000, expenseSettled: 0, returned: 0, outstanding: 1000, isSettled: false },
  ]);
});

test('editing a linked expense restores its amount to the available advance', () => {
  assert.equal(getBorderAdvanceBalance('advance-1', transactions, 'expense-1').outstanding, 41500);
  assert.equal(getBorderAdvanceBalance('advance-1', transactions, 'return-1').outstanding, 16500);
});

test('advance settlements cannot exceed the available amount', () => {
  const balance = getBorderAdvanceBalance('advance-1', transactions);
  assert.equal(isBorderAdvanceSettlementAllowed(11500, balance), true);
  assert.equal(isBorderAdvanceSettlementAllowed(11500.01, balance), false);
  assert.equal(isBorderAdvanceSettlementAllowed(0, balance), false);
  assert.equal(isBorderAdvanceSettlementAllowed(10, null), false);
});
