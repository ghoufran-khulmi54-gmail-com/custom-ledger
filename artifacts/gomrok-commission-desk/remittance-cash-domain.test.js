import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRemittanceCashPositionIndex,
  calculateRemittanceCashPosition,
  calculateRemittanceCashPeriodReports,
} from './remittance-cash-domain.js';
import { getCurrentPeriods } from './partner-domain.js';

test('remittance cash balance subtracts every expense funded by that remittance', () => {
  const dailyTransactions = [
    { transaction_type: 'expense', category: 'border_consumption', funding_remittance_id: 'r-1049', amount: 25000 },
    { transaction_type: 'expense', category: 'border_consumption', funding_remittance_id: 'r-other', amount: 9000 },
    { transaction_type: 'expense', category: 'other_expense', funding_remittance_id: 'r-1049', amount: 5000 },
    { transaction_type: 'expense', category: 'border_consumption', amount: 200660 },
    { transaction_type: 'income', category: 'daily_income', funding_remittance_id: 'r-1049', amount: 7000 },
  ];
  const sarafTransactions = [
    { transaction_type: 'repayment', remittance_id: 'r-1049', amount: 315660 },
    { transaction_type: 'repayment', remittance_id: 'r-other', amount: 1000 },
  ];

  assert.deepEqual(calculateRemittanceCashPosition(
    'r-1049',
    617530,
    dailyTransactions,
    sarafTransactions,
  ), {
    grossAmount: 617530,
    sarafDeduction: 315660,
    cashAfterSaraf: 301870,
    receivedFromSaraf: 0,
    outstandingFromSaraf: null,
    receiptStatus: 'not_recorded',
    fundedExpensesPaid: 30000,
    fundedPartnerDrawsPaid: 0,
    availableCash: null,
  });

  const index = createRemittanceCashPositionIndex(
    dailyTransactions,
    sarafTransactions,
    [{ remittance_id: 'r-1049', amount: 100000 }],
  );
  assert.equal(index.get('r-1049', 617530).availableCash, 70000);
  assert.equal(index.get('r-other', 9000).cashAfterSaraf, 8000);
});

test('cash expenses paid directly by Saraf do not reduce remittance cash twice', () => {
  const position = calculateRemittanceCashPosition('r-1', 1000, [
    { transaction_type: 'expense', funding_remittance_id: 'r-1', payment_source: 'saraf_deduction', amount: 120 },
    { transaction_type: 'expense', funding_remittance_id: 'r-1', payment_source: 'remittance_cash', amount: 30 },
  ], [
    { transaction_type: 'repayment', remittance_id: 'r-1', amount: 120 },
  ]);

  assert.equal(position.cashAfterSaraf, 880);
  assert.equal(position.fundedExpensesPaid, 30);
  assert.equal(position.fundedPartnerDrawsPaid, 0);
  assert.equal(position.availableCash, null);
});

test('recorded remittance receipts expose amount received and remaining balance', () => {
  const position = calculateRemittanceCashPosition('r-1', 1000, [
    { transaction_type: 'expense', funding_remittance_id: 'r-1', payment_source: 'remittance_cash', amount: 50 },
    { transaction_type: 'partner_draw', funding_remittance_id: 'r-1', payment_source: 'remittance_cash', amount: 25 },
  ], [
    { transaction_type: 'repayment', remittance_id: 'r-1', amount: 200 },
  ], [
    { remittance_id: 'r-1', amount: 500 },
    { remittance_id: 'other', amount: 400 },
  ]);

  assert.equal(position.receivedFromSaraf, 500);
  assert.equal(position.outstandingFromSaraf, 300);
  assert.equal(position.receiptStatus, 'recorded');
  assert.equal(position.fundedExpensesPaid, 50);
  assert.equal(position.fundedPartnerDrawsPaid, 25);
  assert.equal(position.availableCash, 425);
});

test('remittance cash balance can show overspending instead of hiding it', () => {
  const result = calculateRemittanceCashPosition('r-1', 100, [
    { transaction_type: 'expense', category: 'other_expense', funding_remittance_id: 'r-1', amount: 125 },
  ], [], [{ remittance_id: 'r-1', amount: 100 }]);

  assert.equal(result.availableCash, -25);
});

test('weekly and Persian monthly reports separate period activity from each current balance', () => {
  const periods = getCurrentPeriods(new Date(2026, 9, 30, 12));
  const reports = calculateRemittanceCashPeriodReports({
    periods,
    remittances: [{ id: 'r-1', remittance_number: 'R-1', remittance_date: '۱۴۰۵/۰۸/۰۸' }],
    records: [{
      id: 'truck-1',
      remittance_id: 'r-1',
      remittance: 100,
      total_expenses: 0,
      net_profit: 100,
    }],
    dailyTransactions: [
      {
        transaction_type: 'expense', category: 'border_consumption',
        funding_remittance_id: 'r-1', transaction_date: '۱۴۰۵/۰۸/۰۹', amount: 20,
      },
      {
        transaction_type: 'expense', category: 'border_consumption',
        funding_remittance_id: 'r-1', transaction_date: '۱۴۰۵/۰۸/۱۱', amount: 30,
      },
      {
        transaction_type: 'expense', category: 'other_expense',
        funding_remittance_id: 'r-1', transaction_date: '۱۴۰۵/۰۸/۱۲', amount: 7,
      },
      {
        transaction_type: 'partner_draw', category: 'partner_draw',
        payment_source: 'remittance_cash', funding_remittance_id: 'r-1',
        transaction_date: '۱۴۰۵/۰۸/۰۸', amount: 8,
      },
    ],
    sarafTransactions: [
      { transaction_type: 'repayment', remittance_id: 'r-1', transaction_date: '۱۴۰۵/۰۸/۰۸', amount: 10 },
      { transaction_type: 'repayment', remittance_id: 'r-1', transaction_date: '۱۴۰۵/۰۸/۱۰', amount: 5 },
    ],
    remittanceReceipts: [
      { remittance_id: 'r-1', transaction_date: '۱۴۰۵/۰۸/۰۸', amount: 85 },
    ],
  });
  const [week, month] = reports;

  assert.equal(week.totals.received, 85);
  assert.equal(week.totals.sarafDeduction, 10);
  assert.equal(week.totals.borderConsumption, 0);
  assert.equal(week.rows[0].partnerDraws, 8);
  assert.equal(week.totals.partnerDraws, 8);
  assert.equal(week.rows[0].currentAvailableCash, 20);
  assert.equal(month.totals.received, 85);
  assert.equal(month.totals.sarafDeduction, 15);
  assert.equal(month.totals.borderConsumption, 50);
  assert.equal(month.rows[0].partnerDraws, 8);
  assert.equal(month.totals.partnerDraws, 8);
  assert.equal(month.rows[0].currentAvailableCash, 20);
  assert.equal('currentAvailableCash' in week.totals, false);
  assert.equal('currentAvailableCash' in month.totals, false);
});

test('period report includes a remittance when only its linked payment falls in range', () => {
  const periods = getCurrentPeriods(new Date(2026, 9, 30, 12));
  const [week] = calculateRemittanceCashPeriodReports({
    periods,
    remittances: [{ id: 'old-remittance', remittance_number: 'OLD', remittance_date: '2026-09-01' }],
    records: [{ id: 'old-truck', remittance_id: 'old-remittance', remittance: 100 }],
    sarafTransactions: [
      { transaction_type: 'repayment', remittance_id: 'old-remittance', transaction_date: '2026-10-25', amount: 10 },
    ],
  });

  assert.equal(week.rows.length, 1);
  assert.equal(week.rows[0].received, 0);
  assert.equal(week.rows[0].sarafDeduction, 10);
});

test('custom Shamsi period reports selected activity with each remittance current balance', () => {
  const [report] = calculateRemittanceCashPeriodReports({
    period: {
      start: new Date('2026-10-20T00:00:00.000Z'),
      end: new Date('2026-10-30T00:00:00.000Z'),
      label: 'بازه انتخابی',
    },
    remittances: [
      { id: 'r-current', remittance_number: 'R-1', remittance_date: '2026-10-21' },
      { id: 'r-outside', remittance_number: 'R-2', remittance_date: '2026-10-01' },
    ],
    records: [
      { id: 'truck-1', remittance_id: 'r-current', remittance: 100 },
      { id: 'truck-2', remittance_id: 'r-outside', remittance: 80 },
    ],
    dailyTransactions: [
      {
        transaction_type: 'expense',
        category: 'border_consumption',
        funding_remittance_id: 'r-current',
        transaction_date: '2026-10-24',
        amount: 15,
      },
      {
        transaction_type: 'expense',
        category: 'other_expense',
        funding_remittance_id: 'r-outside',
        transaction_date: '2026-10-24',
        amount: 10,
      },
    ],
    sarafTransactions: [
      { transaction_type: 'repayment', remittance_id: 'r-current', transaction_date: '2026-10-22', amount: 20 },
    ],
    remittanceReceipts: [
      { remittance_id: 'r-current', transaction_date: '2026-10-21', amount: 80 },
      { remittance_id: 'r-outside', transaction_date: '2026-10-02', amount: 80 },
    ],
  });

  assert.equal(report.rows.length, 2);
  assert.equal(report.rows[0].received, 80);
  assert.equal(report.rows[0].sarafDeduction, 20);
  assert.equal(report.rows[0].borderConsumption, 15);
  assert.equal(report.rows[0].currentAvailableCash, 65);
  assert.equal(report.rows[1].received, 0);
  assert.equal(report.rows[1].currentAvailableCash, 70);
  assert.equal(report.totals.received, 80);
  assert.equal(report.totals.sarafDeduction, 20);
  assert.equal(report.totals.borderConsumption, 15);
});
