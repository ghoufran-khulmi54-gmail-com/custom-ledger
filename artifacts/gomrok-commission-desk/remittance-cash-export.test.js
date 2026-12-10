import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createExcelService } from './excel-service.js';
import { createRemittanceCashPeriodExcelRows, renderRemittanceCashPeriodReportRows } from './remittance-cash-report.js';
import { createCustomPeriod, getCurrentPeriods } from './partner-domain.js';
import { calculateRemittanceCashPeriodReports } from './remittance-cash-domain.js';

const data = {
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
      transaction_type: 'expense',
      category: 'border_consumption',
      funding_remittance_id: 'r-1',
      transaction_date: '۱۴۰۵/۰۸/۰۹',
      amount: 20,
    },
    {
      transaction_type: 'expense',
      category: 'border_consumption',
      funding_remittance_id: 'r-1',
      transaction_date: '۱۴۰۵/۰۸/۱۱',
      amount: 30,
    },
    {
      transaction_type: 'expense',
      category: 'other_expense',
      funding_remittance_id: 'r-1',
      transaction_date: '۱۴۰۵/۰۸/۱۲',
      amount: 7,
    },
    {
      transaction_type: 'partner_draw',
      category: 'partner_draw',
      payment_source: 'remittance_cash',
      funding_remittance_id: 'r-1',
      transaction_date: '۱۴۰۵/۰۸/۰۸',
      amount: 8,
    },
  ],
  sarafTransactions: [
    { transaction_type: 'repayment', remittance_id: 'r-1', transaction_date: '۱۴۰۵/۰۸/۰۸', amount: 10 },
    { transaction_type: 'repayment', remittance_id: 'r-1', transaction_date: '۱۴۰۵/۰۸/۱۰', amount: 5 },
  ],
  remittanceReceipts: [
    { id: 'receipt-1', remittance_id: 'r-1', transaction_date: '۱۴۰۵/۰۸/۰۸', amount: 85 },
  ],
};

function makeReportRows() {
  return createRemittanceCashPeriodExcelRows({
    periods: getCurrentPeriods(new Date(2026, 9, 30, 12)),
    ...data,
    formatPeriodLabel: (period) => period.label,
  });
}

function makeScreenMonthReport() {
  const periods = getCurrentPeriods(new Date(2026, 9, 30, 12));
  return calculateRemittanceCashPeriodReports({ period: periods.month, ...data });
}

function makeWorkbookMock() {
  return {
    utils: {
      json_to_sheet: (rows) => ({ rows }),
      book_new: () => ({ SheetNames: [], Sheets: {} }),
      book_append_sheet: (workbook, sheet, name) => {
        workbook.SheetNames.push(name);
        workbook.Sheets[name] = sheet;
      },
    },
    writeFile: (workbook, fileName) => {
      globalThis.__exportedWorkbook = workbook;
      globalThis.__exportedFileName = fileName;
    },
  };
}

test('exported workbook includes weekly and monthly remittance activity and current balances', async () => {
  const reportRows = makeReportRows();
  const workbookMock = makeWorkbookMock();
  globalThis.window = { XLSX: workbookMock };
  const service = createExcelService({
    state: {
      records: [],
      remittances: [],
      partnerTransactions: [],
      sarafTransactions: [],
      dailyTransactions: [],
      customerInvoices: [{}],
    },
    getRemittanceById: () => null,
    getPartnerExcelData: () => ({ rows: [], transactions: [] }),
    getSarafExcelData: () => [],
    getDailyLedgerExcelData: () => ({
      transactions: [],
      partnerDraws: [{ 'شریک': 'غفران', 'مبلغ افغانی': 100 }],
      partnerBalances: [],
      periodReports: [],
      remittanceCashPeriodReports: reportRows,
    }),
    getCustomerInvoiceExcelData: () => [],
    showToast: () => {},
  });

  await service.handleExcelExport();

  const sheet = globalThis.__exportedWorkbook.Sheets['گزارش دوره‌ای حواله'];
  assert.ok(sheet, 'the exported workbook has the remittance report sheet');
  assert.equal(
    globalThis.__exportedWorkbook.Sheets['برداشت شخصی شرکا'].rows[0]['مبلغ افغانی'],
    100,
  );
  assert.equal(globalThis.__exportedFileName, 'gomrok-commission-trucks.xlsx');

  const weeklyDetail = sheet.rows.find((row) => row['بازه'] === 'هفته جاری' && row['شماره حواله'] === 'R-1');
  const monthlyDetail = sheet.rows.find((row) => row['بازه'] === 'ماه جاری' && row['شماره حواله'] === 'R-1');
  assert.deepEqual(
    [weeklyDetail['دریافت حواله در دوره'], weeklyDetail['کسر واقعی صراف در دوره'],
      weeklyDetail['مصرف سرحدی پرداخت‌شده از حواله در دوره'],
      weeklyDetail['برداشت شخصی شریک از حواله در دوره'], weeklyDetail['ماندهٔ فعلی قابل‌خرج حواله']],
    [85, 10, 0, 8, 20],
  );
  assert.deepEqual(
    [monthlyDetail['دریافت حواله در دوره'], monthlyDetail['کسر واقعی صراف در دوره'],
      monthlyDetail['مصرف سرحدی پرداخت‌شده از حواله در دوره'],
      monthlyDetail['برداشت شخصی شریک از حواله در دوره'], monthlyDetail['ماندهٔ فعلی قابل‌خرج حواله']],
    [85, 15, 50, 8, 20],
  );

  const balanceTotals = sheet.rows.filter((row) => row['شماره حواله'] === 'جمع دوره')
    .map((row) => row['ماندهٔ فعلی قابل‌خرج حواله']);
  assert.deepEqual(balanceTotals, ['', '']);
  delete globalThis.window;
  delete globalThis.__exportedWorkbook;
  delete globalThis.__exportedFileName;
});

test('printed report rows retain values and never sum current balances', async () => {
  const reports = makeScreenMonthReport();
  const html = renderRemittanceCashPeriodReportRows(reports, {
    formatNumber: String,
    escapeHtml: (value) => String(value),
    formatPeriodLabel: (period) => period.label,
  });
  const exportedMonthRow = makeReportRows().find((row) =>
    row['بازه'] === 'ماه جاری' && row['شماره حواله'] === 'R-1');
  const screenRow = reports[0].rows[0];

  assert.match(html, /ماه جاری/);
  assert.ok(exportedMonthRow, 'the workbook includes the currently displayed month');
  assert.equal(exportedMonthRow['دریافت حواله در دوره'], screenRow.received);
  assert.equal(exportedMonthRow['کسر واقعی صراف در دوره'], screenRow.sarafDeduction);
  assert.equal(exportedMonthRow['مصرف سرحدی پرداخت‌شده از حواله در دوره'], screenRow.borderConsumption);
  assert.equal(exportedMonthRow['برداشت شخصی شریک از حواله در دوره'], screenRow.partnerDraws);
  assert.equal(exportedMonthRow['ماندهٔ فعلی قابل‌خرج حواله'], screenRow.currentAvailableCash);
  for (const value of [
    screenRow.received,
    screenRow.sarafDeduction,
    screenRow.borderConsumption,
    screenRow.partnerDraws,
    screenRow.currentAvailableCash,
  ]) {
    assert.match(html, new RegExp(`<td class="number-col">${value}<\\/td>`));
  }
  assert.match(html, /<td class="number-col">—<\/td>/);

  const css = await readFile(new URL('./app.css', import.meta.url), 'utf8');
  const pageHtml = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  const app = await readFile(new URL('./app.js', import.meta.url), 'utf8');
  const printStyles = css.match(/@media print\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  assert.match(printStyles, /\.remittance-cash-period-controls\s*\{\s*display:\s*none/);
  assert.doesNotMatch(printStyles, /remittanceCashPeriodReportsBody[^}]*display:\s*none/);
  assert.match(pageHtml, /id="remittanceCashPeriodReports"/);
  assert.match(pageHtml, /id="btnPrintRemittanceCashReport"/);
  assert.match(app, /btnPrintRemittanceCashReport'\)\.addEventListener\('click', printRemittanceCashPeriodReport\)/);
  assert.match(app, /function printRemittanceCashPeriodReport\(\)\s*\{\s*if \(!applyRemittanceCashPeriod\(\)\) return;/);
  assert.match(app, /window\.print\(\);/);
  assert.match(printStyles, /body\.print-remittance-cash-report \.app-container/);
});

test('a non-default custom range stays aligned in the visible report, print rows, and workbook', async () => {
  const periods = getCurrentPeriods(new Date(2026, 10, 1, 12));
  const selectedPeriod = createCustomPeriod('2026-09-14', '2026-09-19');
  assert.ok(selectedPeriod);
  assert.ok(selectedPeriod.end < periods.month.start, 'the selected range is outside the current month');
  const customData = {
    remittances: [{
      id: 'custom-remittance',
      remittance_number: 'CUSTOM-1',
      remittance_date: '2026-09-15',
    }],
    records: [{
      id: 'custom-truck',
      remittance_id: 'custom-remittance',
      remittance: 200,
      total_expenses: 0,
      net_profit: 200,
    }],
    dailyTransactions: [
      {
        transaction_type: 'expense',
        category: 'border_consumption',
        funding_remittance_id: 'custom-remittance',
        transaction_date: '2026-09-17',
        amount: 23,
      },
      {
        transaction_type: 'expense',
        category: 'other_expense',
        funding_remittance_id: 'custom-remittance',
        transaction_date: '2026-09-18',
        amount: 5,
      },
      {
        transaction_type: 'expense',
        category: 'border_consumption',
        funding_remittance_id: 'custom-remittance',
        transaction_date: '2026-09-22',
        amount: 29,
      },
    ],
    sarafTransactions: [
      {
        transaction_type: 'repayment',
        remittance_id: 'custom-remittance',
        transaction_date: '2026-09-16',
        amount: 11,
      },
      {
        transaction_type: 'repayment',
        remittance_id: 'custom-remittance',
        transaction_date: '2026-09-22',
        amount: 7,
      },
    ],
    remittanceReceipts: [
      { id: 'receipt-custom', remittance_id: 'custom-remittance', transaction_date: '2026-09-15', amount: 182 },
    ],
  };
  const formatPeriodLabel = (period) =>
    `${period.label} (${period.start.toISOString().slice(0, 10)} تا ${period.end.toISOString().slice(0, 10)})`;
  const screenReports = calculateRemittanceCashPeriodReports({ period: selectedPeriod, ...customData });
  const screenReport = screenReports[0];
  const [screenRow] = screenReport.rows;
  const printHtml = renderRemittanceCashPeriodReportRows(screenReports, {
    formatNumber: String,
    escapeHtml: (value) => String(value),
    formatPeriodLabel,
  });
  const workbookRows = createRemittanceCashPeriodExcelRows({
    periods,
    selectedPeriod,
    ...customData,
    formatPeriodLabel,
  });

  assert.equal(screenReport.period, selectedPeriod);
  assert.deepEqual(
    [screenRow.received, screenRow.sarafDeduction, screenRow.borderConsumption, screenRow.currentAvailableCash],
    [182, 11, 23, 125],
  );
  assert.match(printHtml, /بازه انتخابی \(2026-09-14 تا 2026-09-19\)/);
  for (const value of [182, 11, 23, 125]) {
    assert.match(printHtml, new RegExp(`<td class="number-col">${value}<\\/td>`));
  }
  assert.match(printHtml, /<td class="number-col">—<\/td>/);

  const workbookMock = makeWorkbookMock();
  globalThis.window = { XLSX: workbookMock };
  const service = createExcelService({
    state: {
      records: [],
      remittances: [],
      partnerTransactions: [],
      sarafTransactions: [],
      dailyTransactions: [],
      customerInvoices: [{}],
    },
    getRemittanceById: () => null,
    getPartnerExcelData: () => ({ rows: [], transactions: [] }),
    getSarafExcelData: () => [],
    getDailyLedgerExcelData: () => ({
      transactions: [],
      partnerBalances: [],
      periodReports: [],
      remittanceCashPeriodReports: workbookRows,
    }),
    getCustomerInvoiceExcelData: () => [],
    showToast: () => {},
  });
  await service.handleExcelExport();

  const sheet = globalThis.__exportedWorkbook.Sheets['گزارش دوره‌ای حواله'];
  const customDetail = sheet.rows.find((row) =>
    row['بازه'] === 'بازه انتخابی (2026-09-14 تا 2026-09-19)' &&
    row['شماره حواله'] === 'CUSTOM-1');
  assert.ok(customDetail, 'the workbook includes the selected non-default custom range');
  assert.deepEqual(
    [
      customDetail['دریافت حواله در دوره'],
      customDetail['کسر واقعی صراف در دوره'],
      customDetail['مصرف سرحدی پرداخت‌شده از حواله در دوره'],
      customDetail['ماندهٔ فعلی قابل‌خرج حواله'],
    ],
    [screenRow.received, screenRow.sarafDeduction, screenRow.borderConsumption, screenRow.currentAvailableCash],
  );
  const customTotal = sheet.rows.find((row) =>
    row['بازه'] === 'بازه انتخابی (2026-09-14 تا 2026-09-19)' && row['شماره حواله'] === 'جمع دوره');
  assert.deepEqual(
    [
      customTotal['دریافت حواله در دوره'],
      customTotal['کسر واقعی صراف در دوره'],
      customTotal['مصرف سرحدی پرداخت‌شده از حواله در دوره'],
      customTotal['ماندهٔ فعلی قابل‌خرج حواله'],
    ],
    [screenReport.totals.received, screenReport.totals.sarafDeduction, screenReport.totals.borderConsumption, ''],
  );

  const app = await readFile(new URL('./app.js', import.meta.url), 'utf8');
  assert.match(app, /period: state\.remittanceCashPeriod,/);
  assert.match(app, /selectedPeriod: state\.remittanceCashPeriod,/);
  delete globalThis.window;
  delete globalThis.__exportedWorkbook;
  delete globalThis.__exportedFileName;
});
