import test from 'node:test';
import assert from 'node:assert/strict';
import { computeVehicleValues, prepareVehicleEdit, VEHICLE_AMOUNT_FIELDS } from './vehicle-domain.js';
import {
  calculateRemittanceSummary, calculateRemittanceTotals, createRemittanceSummaryIndex,
} from './remittance-domain.js';
import {
  DEFAULT_PARTNERS, buildPartnerReport, createCustomPeriod,
  filterTransactionsByDateRange, getCurrentPeriods, parseReportDate,
  reportDateToISO, summarizePartnerTransactions,
} from './partner-domain.js';
import {
  calculateSarafLedger, calculateSarafLedgerByCurrency,
  getRemittanceSarafDeduction, getSarafRepaymentLimit,
} from './saraf-domain.js';

const vehicle = {
  id: 'vehicle-a', plate_number: 'TEST-A', customer_name: 'Fixture',
  remittance_id: 'rem-a', truck_commission: '1000', license_fee: '200',
  driver_balance: '150', loading_cost: '50', border_expense: '250',
  staff_expense: '100', unloading_expense: '50',
};

test('vehicle income, expenses and profit do not count retired financial fields twice', () => {
  const row = computeVehicleValues({ ...vehicle, permit_fee: 999, clearance_amount: 999, driver_hold: 999 });
  assert.equal(row.remittance, 1400);
  assert.equal(row.total_expenses, 400);
  assert.equal(row.net_profit, 1000);
  assert.equal('permit_fee' in row, false);
  assert.equal('driver_hold' in row, false);
  assert.equal(computeVehicleValues({ ...vehicle, border_expense: 2000 }).net_profit, -750);
});

test('clearance stage follows the latest completed stage and linked remittance date', () => {
  const dates = { border_date: '2026-10-25', customs_entry_date: '2026-10-26', clearance_date: '2026-10-27' };
  assert.equal(computeVehicleValues(vehicle).stage, 'پیش‌ورودی');
  assert.equal(computeVehicleValues({ ...vehicle, border_date: dates.border_date }).stage, 'سرحد');
  assert.equal(computeVehicleValues({ ...vehicle, ...dates, clearance_date: '' }).stage, 'ورود به گمرک');
  assert.equal(computeVehicleValues({ ...vehicle, ...dates }).stage, 'ترخیص');
  const row = computeVehicleValues({ ...vehicle, ...dates }, { id: 'canonical', remittance_date: '2026-10-30', remittance_number: 'R-1' });
  assert.equal(row.stage, 'حواله شد');
  assert.equal(row.remittance_id, 'canonical');
  assert.equal(row.remittance_number, 'R-1');
});

test('vehicle edits retain creation metadata and unexposed fields while clearing optional form values', () => {
  const previous = { ...vehicle, created_at: '2026-01-01T00:00:00Z', metadata: 'preserve', notes: 'old' };
  const updated = prepareVehicleEdit({ ...vehicle, notes: '', container_number: '', truck_commission: '1200' },
    previous, 'unused', '2026-10-30T01:00:00Z');
  assert.equal(updated.created_at, previous.created_at);
  assert.equal(updated.updated_at, '2026-10-30T01:00:00Z');
  assert.equal(updated.id, vehicle.id);
  assert.equal(updated.metadata, 'preserve');
  assert.equal(updated.notes, '');
  assert.equal(updated._pending_sync, true);
  assert.equal(computeVehicleValues(updated).net_profit, 1200);
});

test('new vehicles get an ID; stale edits and invalid financial inputs are rejected before mutation', () => {
  assert.equal(prepareVehicleEdit({ ...vehicle, id: '' }, null, 'new-id').id, 'new-id');
  assert.throws(() => prepareVehicleEdit(vehicle, null, 'unused'), /دیگر موجود نیست/);
  for (const field of VEHICLE_AMOUNT_FIELDS) {
    for (const value of [-1, Infinity, NaN, 'invalid']) {
      assert.throws(() => prepareVehicleEdit({ ...vehicle, [field]: value }, vehicle, 'unused'), /عدد معتبر/);
    }
  }
  assert.throws(() => prepareVehicleEdit({ ...vehicle, customer_name: ' ' }, vehicle, 'unused'), /اسم مشتری/);
});

test('remittance totals use linked vehicles, not stale stored totals or unassigned vehicles', () => {
  const remittances = [{ id: 'rem-a', total_amount: 99999 }, { id: 'rem-b', total_amount: 99999 }];
  const rows = [
    computeVehicleValues(vehicle),
    computeVehicleValues({ ...vehicle, id: 'vehicle-b', remittance_id: 'rem-b', truck_commission: 2000 }),
    computeVehicleValues({ ...vehicle, id: 'unassigned', remittance_id: null, truck_commission: 90000 }),
  ];
  const firstRemittance = calculateRemittanceSummary(remittances[0], rows);
  assert.equal(firstRemittance.truckCount, 1);
  assert.deepEqual(firstRemittance.records.map((record) => record.id), ['vehicle-a']);
  assert.equal(firstRemittance.records[0].net_profit, 1000);
  assert.equal(firstRemittance.netProfit, 1000);
  assert.deepEqual(calculateRemittanceTotals(remittances, rows), {
    totalAmount: 3800, totalExpenses: 800, dailyExpenseDeduction: 0, netProfit: 3000,
  });
  assert.deepEqual(calculateRemittanceTotals([], rows), {
    totalAmount: 0, totalExpenses: 0, dailyExpenseDeduction: 0, netProfit: 0,
  });
});

test('remittance summary index groups linked vehicles and daily expenses in one pass', () => {
  const remittances = [{ id: 'rem-a' }, { id: 'rem-b' }];
  const rows = [
    { id: 'vehicle-a', remittance_id: 'rem-a', remittance: 1000, total_expenses: 100, net_profit: 900 },
    { id: 'vehicle-b', remittance_id: 'rem-a', remittance: 500, total_expenses: 50, net_profit: 450 },
    { id: 'vehicle-c', remittance_id: 'rem-b', remittance: 700, total_expenses: 70, net_profit: 630 },
  ];
  const dailyTransactions = [
    { transaction_type: 'expense', vehicle_id: 'vehicle-a', amount: 50 },
    { transaction_type: 'expense', vehicle_id: 'vehicle-b', amount: 10 },
    { transaction_type: 'income', vehicle_id: 'vehicle-c', amount: 900 },
  ];
  const index = createRemittanceSummaryIndex(rows, dailyTransactions);
  const firstSummary = index.get(remittances[0]);

  assert.equal(index.recordsFor('rem-a').length, 2);
  assert.equal(firstSummary.totalAmount, 1500);
  assert.equal(firstSummary.totalExpenses, 150);
  assert.equal(firstSummary.dailyExpenseDeduction, 60);
  assert.equal(firstSummary.netProfit, 1290);
  assert.equal(firstSummary.records.find((row) => row.id === 'vehicle-a').net_profit, 850);
  assert.equal(firstSummary.records.find((row) => row.id === 'vehicle-b').net_profit, 440);
  assert.equal(calculateRemittanceTotals(remittances, rows, dailyTransactions).netProfit, 1920);
});

test('only real daily expenses linked to remitted vehicles reduce profit', () => {
  const remittance = { id: 'rem-1049', total_amount: 617530 };
  const revenues = [85000, 85000, 85000, 85000, 138765, 138765];
  const rows = revenues.map((amount, index) => computeVehicleValues({
    ...vehicle,
    id: `truck-${index}`,
    remittance_id: remittance.id,
    truck_commission: amount,
    license_fee: 0,
    driver_balance: 0,
    loading_cost: 0,
    border_expense: 0,
    staff_expense: 0,
    unloading_expense: 0,
  }));
  const dailyTransactions = [
    { transaction_type: 'expense', vehicle_id: 'truck-4', amount: 158830 },
    { transaction_type: 'expense', vehicle_id: 'truck-4', amount: 23250 },
    { transaction_type: 'expense', vehicle_id: 'truck-5', amount: 18580 },
    { transaction_type: 'income', vehicle_id: 'truck-4', amount: 9000 },
    { transaction_type: 'partner_settlement', vehicle_id: 'truck-4', amount: 4000 },
    { transaction_type: 'expense', vehicle_id: null, amount: 7000 },
    { transaction_type: 'advance', vehicle_id: 'truck-4', amount: 115000 },
  ];
  const summary = calculateRemittanceSummary(remittance, rows, dailyTransactions);
  assert.equal(summary.totalAmount, 617530);
  assert.equal(summary.dailyExpenseDeduction, 200660);
  assert.equal(summary.netProfit, 416870);
  assert.equal(summary.records.find((row) => row.id === 'truck-4').net_profit, -43315);
  assert.equal(summary.records.find((row) => row.id === 'truck-5').net_profit, 120185);
});

function report(period) {
  return buildPartnerReport({
    period, partners: DEFAULT_PARTNERS, personalPartnerId: DEFAULT_PARTNERS[0].id,
    remittances: [
      { id: 'rem-a', remittance_date: '2026-10-24' },
      { id: 'rem-b', remittance_date: '2026-10-30' },
      { id: 'outside', remittance_date: '2026-10-31' },
    ],
    records: [
      computeVehicleValues(vehicle),
      computeVehicleValues({ ...vehicle, id: 'b', remittance_id: 'rem-b' }),
      computeVehicleValues({ ...vehicle, id: 'c', remittance_id: 'outside' }),
    ],
    transactions: [
      { partner_id: DEFAULT_PARTNERS[0].id, transaction_type: 'income', amount: 100, transaction_date: '2026-10-24' },
      { partner_id: DEFAULT_PARTNERS[0].id, transaction_type: 'expense', amount: 40, transaction_date: '2026-10-30' },
      { partner_id: DEFAULT_PARTNERS[1].id, transaction_type: 'income', amount: 999, transaction_date: '2026-10-24' },
    ],
  });
}

test('custom partner reports include both boundaries and keep Ghofran personal balance independent', () => {
  const result = report(createCustomPeriod('2026-10-24', '2026-10-30'));
  assert.equal(result.companyNetProfit, 2000);
  assert.deepEqual(result.partnerShares.map((row) => row.amount), [1040, 840, 120]);
  assert.equal(result.partnerShares.reduce((sum, row) => sum + row.amount, 0), result.companyNetProfit);
  assert.equal(result.ghProfitShare, 1040);
  assert.equal(result.ghBalance, 60);
  assert.equal(createCustomPeriod('2026-10-30', '2026-10-24'), null);
});

test('weekly and Persian monthly reports preserve calendar boundaries and Persian digit input', () => {
  const { week, month } = getCurrentPeriods(new Date(2026, 9, 30, 12));
  assert.equal(reportDateToISO(week.start), '2026-10-24');
  assert.equal(reportDateToISO(week.end), '2026-10-30');
  assert.equal(reportDateToISO(month.start), '2026-10-23');
  assert.equal(reportDateToISO(month.end), '2026-11-21');
  assert.equal(report(week).companyNetProfit, 2000);
  assert.equal(report(month).companyNetProfit, 3000);
  assert.equal(reportDateToISO(parseReportDate('۱۴۰۵/۰۸/۰۸')), '2026-10-30');
  assert.equal(parseReportDate('2026-02-30'), null);
});

test('optional Shamsi date filters are inclusive, support one-sided bounds, and clear to all rows', () => {
  const rows = [
    { transaction_date: '2026-10-30', transaction_type: 'income', amount: 120, currency: 'AFN', partner_id: DEFAULT_PARTNERS[0].id },
    { transaction_date: '2026-11-01', transaction_type: 'expense', amount: 30, currency: 'AFN', partner_id: DEFAULT_PARTNERS[0].id },
    { transaction_date: '2026-11-01', transaction_type: 'income', amount: 500, currency: 'USD', partner_id: DEFAULT_PARTNERS[1].id },
  ];
  assert.deepEqual(filterTransactionsByDateRange(rows, '۱۴۰۵/۰۸/۰۸', '۱۴۰۵/۰۸/۰۸'), [rows[0]]);
  assert.deepEqual(filterTransactionsByDateRange(rows, '', '2026-10-30'), [rows[0]]);
  assert.deepEqual(filterTransactionsByDateRange(rows, '', ''), rows);
  assert.deepEqual(filterTransactionsByDateRange(rows, '2026-11-02', '2026-10-30'), []);

  const { transactions, totals } = summarizePartnerTransactions(rows, DEFAULT_PARTNERS[0].id, '', '2026-10-30');
  assert.deepEqual(transactions, [rows[0]]);
  assert.deepEqual(totals, {
    AFN: { income: 120, expense: 0 },
    USD: { income: 0, expense: 0 },
  });
});

test('saraf repayments are capped by both debt and remaining remittance, not subtracted from profit', () => {
  const transactions = [
    { transaction_type: 'advance', amount: 1000, vehicle_id: vehicle.id },
    { transaction_type: 'repayment', amount: 300, remittance_id: 'rem-a' },
    { transaction_type: 'repayment', amount: 150, remittance_id: 'rem-b' },
  ];
  assert.deepEqual(calculateSarafLedger(transactions), { advances: 1000, repayments: 450, outstanding: 550 });
  assert.equal(getRemittanceSarafDeduction('rem-a', transactions), 300);
  assert.equal(getSarafRepaymentLimit('rem-a', 500, transactions), 200);
  assert.equal(getSarafRepaymentLimit('rem-b', 1000, transactions), 550);
  assert.equal(getSarafRepaymentLimit('rem-a', 100, transactions), 0);
  assert.equal(computeVehicleValues(vehicle).net_profit, 1000);
  assert.equal(getSarafRepaymentLimit('rem-a', 500, []), 0);
});

test('Saraf date filters do not change all-time debt or the valid remittance settlement limit', () => {
  const transactions = [
    { transaction_type: 'advance', amount: 900, currency: 'AFN', transaction_date: '2026-10-30' },
    { transaction_type: 'repayment', amount: 200, currency: 'AFN', remittance_id: 'rem-a', transaction_date: '2026-11-01' },
    { transaction_type: 'advance', amount: 80, currency: 'USD', transaction_date: '2026-11-01' },
    { transaction_type: 'repayment', amount: 20, currency: 'USD', remittance_id: 'rem-a', transaction_date: '2026-11-01' },
  ];
  const filteredTransactions = filterTransactionsByDateRange(transactions, '2026-10-30', '2026-10-30');

  assert.equal(calculateSarafLedgerByCurrency(filteredTransactions, 'AFN').outstanding, 900);
  assert.equal(calculateSarafLedgerByCurrency(filteredTransactions, 'USD').outstanding, 0);
  assert.equal(calculateSarafLedgerByCurrency(transactions, 'AFN').outstanding, 700);
  assert.equal(calculateSarafLedgerByCurrency(transactions, 'USD').outstanding, 60);
  assert.equal(getRemittanceSarafDeduction('rem-a', transactions), 200);
  const settlementLimitBeforeFiltering = getSarafRepaymentLimit('rem-a', 1000, transactions);
  assert.equal(settlementLimitBeforeFiltering, 700);
  assert.equal(filteredTransactions.length, 1);
  assert.equal(getSarafRepaymentLimit('rem-a', 1000, transactions), settlementLimitBeforeFiltering);
});
