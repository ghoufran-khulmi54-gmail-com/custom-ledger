import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCashDrawerPosition,
  calculateDailyLedgerSummary,
  calculatePartnerSettlementBalance,
  getBorderConsumptionEntries,
  groupPartnerSettlementRows,
  isPartnerSettlementAllowed,
} from './daily-ledger-domain.js';

test('cash drawer carries prior AFN closing balance and includes actual remittance receipts', () => {
  const result = calculateCashDrawerPosition({
    date: '2026-11-04',
    currency: 'AFN',
    dailyTransactions: [
      { transaction_type: 'income', amount: 1000, currency: 'AFN', transaction_date: '2026-11-03' },
      { transaction_type: 'expense', amount: 25, currency: 'AFN', payment_source: 'company_cash', transaction_date: '2026-11-03' },
      { transaction_type: 'customer_payment', amount: 100, currency: 'AFN', transaction_date: '2026-11-04' },
      { transaction_type: 'expense', amount: 70, currency: 'AFN', payment_source: 'company_cash', transaction_date: '2026-11-04' },
      { transaction_type: 'expense', amount: 20, currency: 'AFN', payment_source: 'remittance_cash', transaction_date: '2026-11-04' },
      { transaction_type: 'expense', amount: 90, currency: 'AFN', payment_source: 'saraf_deduction', transaction_date: '2026-11-04' },
      { transaction_type: 'partner_settlement', amount: 150, currency: 'AFN', transaction_date: '2026-11-04' },
      { transaction_type: 'partner_draw', amount: 30, currency: 'AFN', payment_source: 'company_cash', transaction_date: '2026-11-04' },
      { transaction_type: 'income', amount: 500, currency: 'AFN', transaction_date: '2026-11-05' },
    ],
    remittanceReceipts: [
      { amount: 200, transaction_date: '2026-11-03' },
      { amount: 50, transaction_date: '2026-11-04' },
      { amount: 700, transaction_date: '2026-11-05' },
    ],
  });

  assert.deepEqual(result, {
    currency: 'AFN',
    openingBalance: 1175,
    inflows: 150,
    outflows: 270,
    closingBalance: 1055,
  });
});

test('cash drawer keeps USD separate and does not count Saraf-paid costs', () => {
  const result = calculateCashDrawerPosition({
    date: '2026-11-04',
    currency: 'USD',
    dailyTransactions: [
      { transaction_type: 'income', amount: 50, currency: 'USD', transaction_date: '2026-11-03' },
      { transaction_type: 'expense', amount: 10, currency: 'USD', transaction_date: '2026-11-04' },
      { transaction_type: 'expense', amount: 80, currency: 'AFN', transaction_date: '2026-11-04' },
      { transaction_type: 'expense', amount: 30, currency: 'USD', payment_source: 'saraf_deduction', transaction_date: '2026-11-04' },
    ],
    remittanceReceipts: [{ amount: 500, transaction_date: '2026-11-04' }],
  });

  assert.deepEqual(result, {
    currency: 'USD',
    openingBalance: 50,
    inflows: 0,
    outflows: 10,
    closingBalance: 40,
  });
});

test('daily totals keep partner settlements separate from operating expenses', () => {
  const totals = calculateDailyLedgerSummary([
    { transaction_type: 'income', amount: 1000 },
    { transaction_type: 'customer_payment', amount: 60 },
    { transaction_type: 'expense', category: 'border_consumption', amount: 120 },
    { transaction_type: 'expense', category: 'other_expense', amount: 80 },
    { transaction_type: 'partner_settlement', amount: 250 },
    { transaction_type: 'partner_draw', amount: 45, payment_source: 'company_cash' },
  ]);

  assert.deepEqual(totals, {
    income: 1060,
    customerPayments: 60,
    expenses: 200,
    cashExpenses: 200,
    sarafPaidExpenses: 0,
    borderConsumption: 120,
    settlements: 250,
    partnerDraws: 45,
    advances: 0,
    advanceReturns: 0,
    cashNet: 565,
  });
});

test('Saraf-paid border costs reduce vehicle costs but not company cash net', () => {
  const totals = calculateDailyLedgerSummary([
    { transaction_type: 'income', amount: 1000 },
    { transaction_type: 'expense', category: 'border_consumption', payment_source: 'saraf_deduction', amount: 200 },
    { transaction_type: 'expense', category: 'border_consumption', payment_source: 'company_cash', amount: 50 },
  ]);

  assert.equal(totals.expenses, 250);
  assert.equal(totals.cashExpenses, 50);
  assert.equal(totals.sarafPaidExpenses, 200);
  assert.equal(totals.borderConsumption, 250);
  assert.equal(totals.cashNet, 950);
});

test('border expense page only selects existing border cashbook expenses', () => {
  const rows = [
    { id: 'border-today', transaction_type: 'expense', category: 'border_consumption', transaction_date: '2026-10-31', amount: 120 },
    { id: 'other-today', transaction_type: 'expense', category: 'other_expense', transaction_date: '2026-10-31', amount: 30 },
    { id: 'income-today', transaction_type: 'income', category: 'border_consumption', transaction_date: '2026-10-31', amount: 20 },
    { id: 'border-yesterday', transaction_type: 'expense', category: 'border_consumption', transaction_date: '2026-10-30', amount: 80 },
  ];

  assert.deepEqual(getBorderConsumptionEntries(rows).map((row) => row.id), ['border-today', 'border-yesterday']);
  assert.deepEqual(getBorderConsumptionEntries(rows, '2026-10-31').map((row) => row.id), ['border-today']);
  assert.equal(calculateDailyLedgerSummary(rows).expenses, 230);
  assert.equal(calculateDailyLedgerSummary(rows).borderConsumption, 200);
});

test('partner balance subtracts settlements from the recorded profit share', () => {
  const balance = calculatePartnerSettlementBalance(1000, { id: 'p1', share_percent: 42 }, [
    { id: 's1', partner_id: 'p1', transaction_type: 'partner_settlement', amount: 100 },
    { id: 's2', partner_id: 'p2', transaction_type: 'partner_settlement', amount: 50 },
  ]);

  assert.deepEqual(balance, {
    partner: { id: 'p1', share_percent: 42 },
    earned: 420,
    paid: 100,
    drawn: 0,
    outstanding: 320,
  });
});

test('partner personal draws reduce cash and future share but never count as company expenses', () => {
  const totals = calculateDailyLedgerSummary([
    { transaction_type: 'income', amount: 1000 },
    { transaction_type: 'partner_draw', partner_id: 'p1', amount: 200, payment_source: 'company_cash' },
  ]);
  const balance = calculatePartnerSettlementBalance(1000, { id: 'p1', share_percent: 52 }, [
    { transaction_type: 'partner_draw', partner_id: 'p1', amount: 200 },
  ]);

  assert.equal(totals.expenses, 0);
  assert.equal(totals.cashExpenses, 0);
  assert.equal(totals.partnerDraws, 200);
  assert.equal(totals.cashNet, 800);
  assert.equal(balance.earned, 520);
  assert.equal(balance.drawn, 200);
  assert.equal(balance.outstanding, 320);
});

test('a personal draw may exceed current share and remain as an advance against future shares', () => {
  const balance = calculatePartnerSettlementBalance(100, { id: 'p1', share_percent: 52 }, [
    { transaction_type: 'partner_draw', partner_id: 'p1', amount: 80 },
  ]);
  assert.equal(balance.outstanding, -28);
  assert.equal(balance.drawn, 80);
  assert.equal(balance.earned, 52);
});

test('editing a settlement excludes its current amount when checking the available share', () => {
  const transactions = [
    { id: 's1', partner_id: 'p1', transaction_type: 'partner_settlement', amount: 100 },
  ];
  const balance = calculatePartnerSettlementBalance(
    200,
    { id: 'p1', share_percent: 52 },
    transactions,
    's1',
  );

  assert.equal(balance.outstanding, 104);
  assert.equal(isPartnerSettlementAllowed(104, balance), true);
  assert.equal(isPartnerSettlementAllowed(104.01, balance), false);
});

test('a zero or negative profit share does not allow a new partner settlement', () => {
  const balance = calculatePartnerSettlementBalance(-100, { id: 'p1', share_percent: 52 }, []);
  assert.equal(balance.earned, 0);
  assert.equal(isPartnerSettlementAllowed(1, balance), false);
});

test('settlement rows with one payout ID render as a single item with vehicle amounts', () => {
  const rows = groupPartnerSettlementRows([
    {
      id: 'payout-a-car-a',
      payout_group_id: 'payout-a',
      transaction_type: 'partner_settlement',
      partner_id: 'p1',
      vehicle_id: 'car-a',
      amount: 75,
    },
    {
      id: 'payout-a-car-b',
      payout_group_id: 'payout-a',
      transaction_type: 'partner_settlement',
      partner_id: 'p1',
      vehicle_id: 'car-b',
      amount: 25,
    },
    { id: 'income-1', transaction_type: 'income', amount: 10 },
  ]);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].amount, 100);
  assert.equal(rows[0].payout_group_id, 'payout-a');
  assert.deepEqual(rows[0].vehicle_allocations, [
    { vehicle_id: 'car-a', amount: 75 },
    { vehicle_id: 'car-b', amount: 25 },
  ]);
  assert.deepEqual(rows[0]._payout_row_ids, ['payout-a-car-a', 'payout-a-car-b']);
  assert.equal(rows[1].id, 'income-1');
});

test('a single-row payout retains its shared identity and allocation breakdown', () => {
  const [payout] = groupPartnerSettlementRows([{
    id: 'payout-single',
    transaction_type: 'partner_settlement',
    amount: 100,
    vehicle_allocations: [
      { vehicle_id: 'car-a', amount: 75 },
      { vehicle_id: 'car-b', amount: 25 },
    ],
  }]);
  assert.equal(payout.payout_group_id, 'payout-single');
  assert.equal(payout.amount, 100);
  assert.equal(payout.vehicle_allocations.length, 2);
});
