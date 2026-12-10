import { expect, test } from '@playwright/test';
import * as XLSX from '@e965/xlsx';
import { readFile } from 'node:fs/promises';

const user = {
  id: 'dashboard-responsive-currency-fixture',
  email: 'dashboard-responsive-currency@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

const partnerIds = [
  '30000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000002',
  '30000000-0000-4000-8000-000000000003',
];
const remittanceId = '40000000-0000-4000-8000-000000000001';
const vehicleId = '40000000-0000-4000-8000-000000000002';

const remittance = {
  id: remittanceId,
  remittance_number: 'DASHBOARD-2026-01',
  remittance_date: '2026-11-04',
  sender_name: 'Test sender',
  receiver_name: 'Test receiver',
  total_amount: 1000,
  notes: '',
  _pending_sync: false,
};
const vehicle = {
  id: vehicleId,
  plate_number: 'DASHBOARD-TEST-01',
  container_number: 'DASHBOARD-CONT-01',
  customer_name: 'Dashboard test customer',
  remittance_id: remittanceId,
  remittance_number: remittance.remittance_number,
  remittance_date: remittance.remittance_date,
  truck_commission: 1000,
  license_fee: 0,
  driver_balance: 0,
  loading_cost: 0,
  border_expense: 100,
  staff_expense: 50,
  unloading_expense: 50,
  _pending_sync: false,
};
const dailyTransactions = [
  {
    id: 'daily-afn-income-yesterday',
    transaction_type: 'income',
    category: 'daily_income',
    amount: 1000,
    currency: 'AFN',
    transaction_date: '2026-11-03',
    description: 'Prior-day AFN cash income',
    _pending_sync: false,
  },
  {
    id: 'daily-afn-income-today',
    transaction_type: 'income',
    category: 'daily_income',
    amount: 100,
    currency: 'AFN',
    transaction_date: '2026-11-04',
    description: 'Today AFN cash income',
    _pending_sync: false,
  },
  {
    id: 'daily-usd-income-yesterday',
    transaction_type: 'income',
    category: 'daily_income',
    amount: 50,
    currency: 'USD',
    transaction_date: '2026-11-03',
    description: 'Prior-day USD cash income',
    _pending_sync: false,
  },
  {
    id: 'daily-afn-linked',
    transaction_type: 'expense',
    category: 'other',
    amount: 25,
    currency: 'AFN',
    vehicle_id: vehicleId,
    transaction_date: '2026-11-04',
    description: 'AFN linked expense',
    _pending_sync: false,
  },
  {
    id: 'daily-afn-saraf-paid',
    transaction_type: 'expense',
    category: 'other',
    amount: 90,
    currency: 'AFN',
    payment_source: 'saraf_deduction',
    transaction_date: '2026-11-04',
    description: 'AFN cost paid directly by Saraf',
    _pending_sync: false,
  },
  {
    id: 'daily-usd-linked',
    transaction_type: 'expense',
    category: 'other',
    amount: 10,
    currency: 'USD',
    vehicle_id: vehicleId,
    transaction_date: '2026-11-04',
    description: 'USD linked expense',
    _pending_sync: false,
  },
  {
    id: 'border-afn',
    transaction_type: 'expense',
    category: 'border_consumption',
    amount: 7,
    currency: 'AFN',
    vehicle_id: vehicleId,
    transaction_date: '2026-11-04',
    description: 'AFN border expense',
    _pending_sync: false,
  },
  {
    id: 'border-usd',
    transaction_type: 'expense',
    category: 'border_consumption',
    amount: 5,
    currency: 'USD',
    vehicle_id: vehicleId,
    transaction_date: '2026-11-04',
    description: 'USD border expense',
    _pending_sync: false,
  },
];
const remittanceReceipts = [
  { id: 'cash-receipt-yesterday', remittance_id: remittanceId, amount: 200, transaction_date: '2026-11-03', _pending_sync: false },
  { id: 'cash-receipt-today', remittance_id: remittanceId, amount: 50, transaction_date: '2026-11-04', _pending_sync: false },
];
const sarafTransactions = [
  { id: 'saraf-afn-advance', transaction_type: 'advance', amount: 100, currency: 'AFN', sync_revision: 1, _sync_base_revision: 1, _pending_sync: false },
  { id: 'saraf-afn-repayment', transaction_type: 'repayment', amount: 30, currency: 'AFN', sync_revision: 1, _sync_base_revision: 1, _pending_sync: false },
];

const serverSarafTransactions = sarafTransactions.map(({ currency: _currency, _sync_base_revision, _pending_sync, ...row }) => row);
const serverTables = {
  truck_commissions: [vehicle],
  remittances: [remittance],
  daily_transactions: dailyTransactions,
  remittance_receipts: remittanceReceipts,
  saraf_transactions: serverSarafTransactions,
  partners: partnerIds.map((id, index) => ({
    id,
    name: ['غفران', 'شریک دوم', 'شریک سوم'][index],
    share_percent: [52, 42, 6][index],
  })),
};

test('dashboard keeps currencies distinct and remains usable on phone and laptop', async ({ page }, testInfo) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      const body = route.request().method() === 'GET'
        ? JSON.stringify(serverTables[table] || [])
        : JSON.stringify({ id: 'dashboard-test-write' });
      return route.fulfill({ status: 200, contentType: 'application/json', body });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, fixtureRecords, fixtureRemittances, fixtureDaily, fixtureReceipts, fixtureSaraf }) => {
    const fixtureSeedKey = 'dashboard-responsive-currency-fixture-seeded';
    if (localStorage.getItem(fixtureSeedKey) === 'true') return;

    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'dashboard-responsive-fixture-token',
      refresh_token: 'dashboard-responsive-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify(fixtureRecords));
    localStorage.setItem('gomrok_remittances', JSON.stringify(fixtureRemittances));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify(fixtureDaily));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify(fixtureReceipts));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify(fixtureSaraf));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
    localStorage.setItem(fixtureSeedKey, 'true');
  }, {
    fixtureUser: user,
    fixtureRecords: [vehicle],
    fixtureRemittances: [remittance],
    fixtureDaily: dailyTransactions,
    fixtureReceipts: remittanceReceipts,
    fixtureSaraf: sarafTransactions,
  });

  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#kpiTotalRemittance')).toHaveText('1,000');
  await expect(page.locator('#kpiTotalExpenses')).toHaveText('232');
  await expect(page.locator('#kpiTotalProfit')).toHaveText('768');
  await expect(page.locator('#partnerKpiNetProfit')).toHaveText('768');
  await expect(page.locator('#dashboardDailyExpensesAFN')).toHaveText('122');
  await expect(page.locator('#dashboardDailyExpensesUSD')).toHaveText('15');
  await expect(page.locator('#dashboardCashDrawerAFN')).toHaveText('1,318');
  await expect(page.locator('#dashboardCashDrawerUSD')).toHaveText('35');
  await expect(page.locator('#dashboardBorderExpensesAFN')).toHaveText('7');
  await expect(page.locator('#dashboardBorderExpensesUSD')).toHaveText('5');
  await expect(page.locator('#dashboardSarafBalanceAFN')).toHaveText('70');
  await expect(page.locator('#dashboardSarafUsdLine')).toBeHidden();
  await expect(page.locator('#dashboardSarafBalanceUSD')).toHaveText('0');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('0');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  await expect(page.locator('#syncText')).toContainText('همگام با سرور');
  await expect(page.locator('#syncBadge')).toHaveClass(/online/);
  const syncedSarafRows = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]'),
  );
  expect(syncedSarafRows).toHaveLength(2);
  expect(syncedSarafRows.every((row) => row._pending_sync === false && !row._sync_conflict)).toBe(true);
  expect(pageErrors).toEqual([]);

  await page.goto('/?view=daily');
  await expect(page.locator('#dailyView')).toBeVisible();
  await expect(page.locator('#dailyCashDrawerAfnOpening')).toHaveText('1,200');
  await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('150');
  await expect(page.locator('#dailyCashDrawerAfnOutflows')).toHaveText('32');
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('1,318');
  await expect(page.locator('#dailyCashDrawerUsdOpening')).toHaveText('50');
  await expect(page.locator('#dailyCashDrawerUsdOutflows')).toHaveText('15');
  await expect(page.locator('#dailyCashDrawerUsdClosing')).toHaveText('35');

  await page.reload();
  await expect(page.locator('#dailyView')).toBeVisible();
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('1,318');
  await expect(page.locator('#dailyCashDrawerUsdClosing')).toHaveText('35');
  const savedCashInputs = await page.evaluate(() => ({
    dailyTransactionIds: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .map((transaction) => transaction.id),
    remittanceReceiptIds: JSON.parse(localStorage.getItem('gomrok_remittance_receipts') || '[]')
      .map((receipt) => receipt.id),
  }));
  expect(savedCashInputs.dailyTransactionIds).toEqual(expect.arrayContaining([
    'daily-afn-income-yesterday',
    'daily-afn-income-today',
    'daily-usd-income-yesterday',
    'daily-afn-linked',
    'daily-usd-linked',
  ]));
  expect(savedCashInputs.remittanceReceiptIds).toEqual(expect.arrayContaining([
    'cash-receipt-yesterday',
    'cash-receipt-today',
  ]));

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnExportXlsx').click();
  const download = await downloadPromise;
  const workbook = XLSX.read(await readFile(await download.path()), { type: 'buffer' });
  const cashDrawerRows = XLSX.utils.sheet_to_json(workbook.Sheets['موجودی دخل روزانه']);
  const displayedClosingBalances = (await page.locator(
    '#dailyCashDrawerAfnClosing, #dailyCashDrawerUsdClosing',
  ).allTextContents()).map((value) => Number(value.replaceAll(',', '')));
  expect(cashDrawerRows.map((row) => row['ماندهٔ ختم روز'])).toEqual(displayedClosingBalances);
  expect(cashDrawerRows).toEqual([
    {
      'تاریخ': '2026-11-04',
      'ارز': 'افغانی · AFN',
      'ماندهٔ آغاز روز': 1200,
      'دریافت نقدی': 150,
      'پرداخت نقدی': 32,
      'ماندهٔ ختم روز': 1318,
    },
    {
      'تاریخ': '2026-11-04',
      'ارز': 'دالر · USD',
      'ماندهٔ آغاز روز': 50,
      'دریافت نقدی': 0,
      'پرداخت نقدی': 15,
      'ماندهٔ ختم روز': 35,
    },
  ]);
  const dailyCashLayout = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > window.innerWidth,
    cards: document.querySelectorAll('.daily-cash-drawer-grid > article').length,
  }));
  expect(dailyCashLayout).toEqual({ overflow: false, cards: 2 });
  await page.locator('#dailyCashDrawerTitle').scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('daily-cash-drawer-mobile.png') });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  const mobileLayout = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > window.innerWidth,
    quickColumns: getComputedStyle(document.querySelector('.dashboard-quick-actions')).gridTemplateColumns.split(' ').length,
    financeColumns: getComputedStyle(document.querySelector('.dashboard-finance-grid')).gridTemplateColumns.split(' ').length,
    bottomNavVisible: getComputedStyle(document.querySelector('.mobile-navigation')).display !== 'none',
  }));
  expect(mobileLayout).toEqual({ overflow: false, quickColumns: 2, financeColumns: 2, bottomNavVisible: true });

  await page.screenshot({ path: testInfo.outputPath('dashboard-mobile-first-view.png') });
  await page.locator('.dashboard-finance').scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('dashboard-mobile-finance.png') });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('[data-dashboard-action="new-vehicle"]').click();
  await expect(page.locator('#recordModal')).toBeVisible();
  await page.locator('#btnCancelRecord').click();

  await page.setViewportSize({ width: 1440, height: 1000 });
  const laptopLayout = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > window.innerWidth,
    quickColumns: getComputedStyle(document.querySelector('.dashboard-quick-actions')).gridTemplateColumns.split(' ').length,
    financeColumns: getComputedStyle(document.querySelector('.dashboard-finance-grid')).gridTemplateColumns.split(' ').length,
  }));
  expect(laptopLayout).toEqual({ overflow: false, quickColumns: 4, financeColumns: 4 });
  await page.screenshot({ path: testInfo.outputPath('dashboard-laptop-first-view.png') });
});

test('empty daily ledger shows and exports zero cash drawer balances for both currencies', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const body = route.request().method() === 'GET' ? '[]' : JSON.stringify({ id: 'empty-ledger-test-write' });
      return route.fulfill({ status: 200, contentType: 'application/json', body });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'empty-ledger-fixture-token',
      refresh_token: 'empty-ledger-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    for (const key of [
      'gomrok_records',
      'gomrok_remittances',
      'gomrok_daily_transactions',
      'gomrok_remittance_receipts',
      'gomrok_saraf_transactions',
      'gomrok_customer_invoices',
      'gomrok_audit_events',
    ]) {
      localStorage.setItem(key, '[]');
    }
  }, { fixtureUser: user });

  await page.goto('/?view=daily');
  await expect(page.locator('#dailyView')).toBeVisible();
  await expect(page.locator('#dailyFilterDate')).toHaveValue('2026-11-04');
  await expect(page.locator('#dailyCashDrawerAfnOpening')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerAfnOutflows')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerUsdOpening')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerUsdInflows')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerUsdOutflows')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerUsdClosing')).toHaveText('0');
  expect(await page.evaluate(() => ({
    transactions: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
    receipts: JSON.parse(localStorage.getItem('gomrok_remittance_receipts') || '[]'),
  }))).toEqual({ transactions: [], receipts: [] });

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnExportXlsx').click();
  const download = await downloadPromise;
  const workbook = XLSX.read(await readFile(await download.path()), { type: 'buffer' });
  const cashDrawerRows = XLSX.utils.sheet_to_json(workbook.Sheets['موجودی دخل روزانه']);
  expect(cashDrawerRows).toEqual([
    {
      'تاریخ': '2026-11-04',
      'ارز': 'افغانی · AFN',
      'ماندهٔ آغاز روز': 0,
      'دریافت نقدی': 0,
      'پرداخت نقدی': 0,
      'ماندهٔ ختم روز': 0,
    },
    {
      'تاریخ': '2026-11-04',
      'ارز': 'دالر · USD',
      'ماندهٔ آغاز روز': 0,
      'دریافت نقدی': 0,
      'پرداخت نقدی': 0,
      'ماندهٔ ختم روز': 0,
    },
  ]);
});

test('deleting the last daily transaction leaves zero cash drawers and exports both zero rows', async ({ page }) => {
  const transaction = {
    id: '60000000-0000-4000-8000-000000000004',
    transaction_type: 'income',
    category: 'daily_income',
    amount: 125,
    currency: 'AFN',
    transaction_date: '2026-11-04',
    description: 'Final daily cash transaction',
    created_at: '2026-11-04T10:00:00.000Z',
    updated_at: '2026-11-04T10:00:00.000Z',
    sync_revision: 1,
    _sync_base_revision: 1,
    _pending_sync: false,
  };
  let serverDailyTransactions = [transaction];
  let markDeleteSucceeded;
  const deleteSucceeded = new Promise((resolve) => { markDeleteSucceeded = resolve; });

  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'daily_transactions' && request.method() === 'DELETE') {
        serverDailyTransactions = [];
        await route.fulfill({ status: 204, body: '' });
        markDeleteSucceeded();
        return;
      }
      const rows = request.method() === 'GET' && table === 'daily_transactions'
        ? serverDailyTransactions
        : [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(request.method() === 'GET' ? rows : { id: 'last-daily-delete-write' }),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, dailyTransaction }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'last-daily-delete-fixture-token',
      refresh_token: 'last-daily-delete-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    for (const key of [
      'gomrok_records',
      'gomrok_remittances',
      'gomrok_partner_transactions',
      'gomrok_saraf_transactions',
      'gomrok_customer_invoices',
      'gomrok_audit_events',
      'gomrok_daily_transaction_deletes',
      'gomrok_remittance_receipts',
    ]) {
      localStorage.setItem(key, '[]');
    }
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([dailyTransaction]));
  }, { fixtureUser: user, dailyTransaction: transaction });

  await page.goto('/?view=daily');
  await expect(page.locator('#dailyView')).toBeVisible();
  await expect(page.locator('#syncText')).toContainText('همگام با سرور');
  await expect(page.locator('#dailyTransactionsBody')).toContainText(transaction.description);
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('125');
  await expect(page.locator('#dailyCashDrawerUsdClosing')).toHaveText('0');
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_remittance_receipts') || '[]'),
  )).toEqual([]);

  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#dailyTransactionsBody [data-daily-action="delete"]').click();
  await deleteSucceeded;
  await expect(page.locator('#dailyTransactionsBody')).not.toContainText(transaction.description);
  await expect(page.locator('#dailyCashDrawerAfnOpening')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerAfnOutflows')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerUsdOpening')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerUsdInflows')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerUsdOutflows')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerUsdClosing')).toHaveText('0');
  expect(await page.evaluate(() => ({
    transactions: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
    receipts: JSON.parse(localStorage.getItem('gomrok_remittance_receipts') || '[]'),
    pendingDeletes: JSON.parse(localStorage.getItem('gomrok_daily_transaction_deletes') || '[]'),
  }))).toEqual({ transactions: [], receipts: [], pendingDeletes: [] });
  expect(serverDailyTransactions).toEqual([]);

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnExportXlsx').click();
  const download = await downloadPromise;
  const workbook = XLSX.read(await readFile(await download.path()), { type: 'buffer' });
  const cashDrawerRows = XLSX.utils.sheet_to_json(workbook.Sheets['موجودی دخل روزانه']);
  expect(cashDrawerRows).toEqual([
    {
      'تاریخ': '2026-11-04',
      'ارز': 'افغانی · AFN',
      'ماندهٔ آغاز روز': 0,
      'دریافت نقدی': 0,
      'پرداخت نقدی': 0,
      'ماندهٔ ختم روز': 0,
    },
    {
      'تاریخ': '2026-11-04',
      'ارز': 'دالر · USD',
      'ماندهٔ آغاز روز': 0,
      'دریافت نقدی': 0,
      'پرداخت نقدی': 0,
      'ماندهٔ ختم روز': 0,
    },
  ]);
});

test('deleting the last remittance receipt refreshes both cash drawers and exports zero rows', async ({ page }) => {
  const receiptRemittance = {
    id: '40000000-0000-4000-8000-000000000011',
    remittance_number: 'FINAL-RECEIPT-2026-01',
    remittance_date: '2026-11-04',
    total_amount: 85,
    _pending_sync: false,
  };
  const receipt = {
    id: '60000000-0000-4000-8000-000000000011',
    remittance_id: receiptRemittance.id,
    amount: 85,
    transaction_date: '2026-11-04',
    description: 'Final remittance receipt',
    created_at: '2026-11-04T10:00:00.000Z',
    updated_at: '2026-11-04T10:00:00.000Z',
    sync_revision: 1,
    _sync_base_revision: 1,
    _pending_sync: false,
  };
  let serverReceipts = [receipt];
  let markDeleteSucceeded;
  const deleteSucceeded = new Promise((resolve) => { markDeleteSucceeded = resolve; });

  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'remittance_receipts' && request.method() === 'DELETE') {
        serverReceipts = [];
        await route.fulfill({ status: 204, body: '' });
        markDeleteSucceeded();
        return;
      }
      const rows = request.method() === 'GET'
        ? table === 'remittances' ? [receiptRemittance]
          : table === 'remittance_receipts' ? serverReceipts : []
        : { id: 'last-remittance-receipt-delete-write' };
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(rows),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, remittanceRow, receiptRow }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'last-remittance-receipt-fixture-token',
      refresh_token: 'last-remittance-receipt-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    for (const key of [
      'gomrok_records',
      'gomrok_partner_transactions',
      'gomrok_saraf_transactions',
      'gomrok_customer_invoices',
      'gomrok_audit_events',
      'gomrok_daily_transaction_deletes',
      'gomrok_remittance_receipt_deletes',
    ]) {
      localStorage.setItem(key, '[]');
    }
    localStorage.setItem('gomrok_remittances', JSON.stringify([remittanceRow]));
    localStorage.setItem('gomrok_daily_transactions', '[]');
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([receiptRow]));
  }, { fixtureUser: user, remittanceRow: receiptRemittance, receiptRow: receipt });

  await page.goto('/?view=settlements');
  await expect(page.locator('#settlementsView')).toBeVisible();
  await expect(page.locator('#settlementReceiptsBody')).toContainText(receipt.description);
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('85');
  await expect(page.locator('#dailyCashDrawerUsdClosing')).toHaveText('0');

  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#settlementReceiptsBody [data-receipt-action="delete"]').click();
  await deleteSucceeded;
  await expect(page.locator('#settlementReceiptsBody')).not.toContainText(receipt.description);
  for (const suffix of ['Afn', 'Usd']) {
    await expect(page.locator(`#dailyCashDrawer${suffix}Opening`)).toHaveText('0');
    await expect(page.locator(`#dailyCashDrawer${suffix}Inflows`)).toHaveText('0');
    await expect(page.locator(`#dailyCashDrawer${suffix}Outflows`)).toHaveText('0');
    await expect(page.locator(`#dailyCashDrawer${suffix}Closing`)).toHaveText('0');
  }
  expect(await page.evaluate(() => ({
    transactions: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
    receipts: JSON.parse(localStorage.getItem('gomrok_remittance_receipts') || '[]'),
    pendingDeletes: JSON.parse(localStorage.getItem('gomrok_remittance_receipt_deletes') || '[]'),
  }))).toEqual({ transactions: [], receipts: [], pendingDeletes: [] });
  expect(serverReceipts).toEqual([]);

  await page.locator('.workspace-navigation a[href*="view=daily"]').click();
  await expect(page.locator('#dailyView')).toBeVisible();
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerUsdClosing')).toHaveText('0');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnExportXlsx').click();
  const download = await downloadPromise;
  const workbook = XLSX.read(await readFile(await download.path()), { type: 'buffer' });
  const cashDrawerRows = XLSX.utils.sheet_to_json(workbook.Sheets['موجودی دخل روزانه']);
  expect(cashDrawerRows).toEqual([
    {
      'تاریخ': '2026-11-04',
      'ارز': 'افغانی · AFN',
      'ماندهٔ آغاز روز': 0,
      'دریافت نقدی': 0,
      'پرداخت نقدی': 0,
      'ماندهٔ ختم روز': 0,
    },
    {
      'تاریخ': '2026-11-04',
      'ارز': 'دالر · USD',
      'ماندهٔ آغاز روز': 0,
      'دریافت نقدی': 0,
      'پرداخت نقدی': 0,
      'ماندهٔ ختم روز': 0,
    },
  ]);
});

test('dashboard keeps a rejected vehicle deletion pending until a retry succeeds', async ({ page }) => {
  const deletedVehicleId = '60000000-0000-4000-8000-000000000001';
  const deletedVehicle = {
    id: deletedVehicleId,
    plate_number: 'DELETE-PENDING-01',
    container_number: 'DELETE-PENDING-CONT',
    customer_name: 'Pending delete test',
    pre_entry_date: '2026-11-04',
    truck_commission: 1000,
    license_fee: 0,
    driver_balance: 0,
    loading_cost: 0,
    border_expense: 0,
    staff_expense: 0,
    unloading_expense: 0,
    sync_revision: 1,
    _sync_base_revision: 1,
    _pending_sync: false,
  };
  let serverVehicles = [deletedVehicle];
  let markFirstDeleteFailed;
  let markSecondDeleteFailed;
  let markFinalRetryStarted;
  let markFinalRetrySucceeded;
  const firstDeleteFailed = new Promise((resolve) => { markFirstDeleteFailed = resolve; });
  const secondDeleteFailed = new Promise((resolve) => { markSecondDeleteFailed = resolve; });
  const finalRetryStarted = new Promise((resolve) => { markFinalRetryStarted = resolve; });
  const finalRetrySucceeded = new Promise((resolve) => { markFinalRetrySucceeded = resolve; });
  let releaseFinalRetry;
  const finalRetryResponse = new Promise((resolve) => { releaseFinalRetry = resolve; });
  const deleteRequests = [];
  const deleteResponseStatuses = [];

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'truck_commissions' && request.method() === 'DELETE') {
        deleteRequests.push(request.url());
        if (deleteRequests.length <= 2) {
          deleteResponseStatuses.push(500);
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'Temporary server deletion failure' }),
          });
          if (deleteRequests.length === 1) markFirstDeleteFailed();
          else markSecondDeleteFailed();
          return;
        }
        markFinalRetryStarted();
        await finalRetryResponse;
        serverVehicles = [];
        deleteResponseStatuses.push(204);
        await route.fulfill({ status: 204, body: '' });
        markFinalRetrySucceeded();
        return;
      }
      const rows = request.method() === 'GET' && table === 'truck_commissions'
        ? serverVehicles
        : [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(request.method() === 'GET' ? rows : { id: 'dashboard-delete-test-write' }),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, vehicle }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'dashboard-delete-fixture-token',
      refresh_token: 'dashboard-delete-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([vehicle]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_partner_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, { fixtureUser: user, vehicle: deletedVehicle });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#syncText')).toContainText('همگام با سرور');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('0');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  await expect(page.locator('#recordsTableBody')).toContainText(deletedVehicle.plate_number);

  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#recordsTableBody [data-record-action="delete"]').click();
  await firstDeleteFailed;
  await expect(page.locator('#syncText')).toContainText('همگام‌سازی با سرور کامل نشد');

  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_record_deletes') || '[]'),
  )).toEqual([deletedVehicleId]);

  await page.reload();
  await secondDeleteFailed;
  await expect(page.locator('#syncText')).toContainText('همگام‌سازی با سرور کامل نشد');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_record_deletes') || '[]'),
  )).toEqual([deletedVehicleId]);

  await page.reload();
  await finalRetryStarted;
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_record_deletes') || '[]'),
  )).toEqual([deletedVehicleId]);

  releaseFinalRetry();
  await finalRetrySucceeded;
  await expect(page.locator('#dashboardPendingCount')).toHaveText('0');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  await expect(page.locator('#syncText')).toContainText('همگام با سرور');
  await expect(page.locator('#recordsTableBody')).not.toContainText(deletedVehicle.plate_number);
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_record_deletes') || '[]'),
  )).toEqual([]);
  expect(deleteRequests).toHaveLength(3);
  expect(deleteResponseStatuses).toEqual([500, 500, 204]);
  expect(deleteRequests.map((requestUrl) => new URL(requestUrl).searchParams.get('id')))
    .toEqual([`eq.${deletedVehicleId}`, `eq.${deletedVehicleId}`, `eq.${deletedVehicleId}`]);
});

test('dashboard keeps a rejected daily ledger deletion pending until a retry succeeds', async ({ page }) => {
  const deletedTransactionId = '60000000-0000-4000-8000-000000000002';
  const deletedTransaction = {
    id: deletedTransactionId,
    transaction_type: 'expense',
    category: 'other',
    partner_id: null,
    customer_invoice_id: null,
    vehicle_id: null,
    amount: 125,
    currency: 'AFN',
    transaction_date: '2026-11-04',
    description: 'Pending daily ledger deletion',
    created_at: '2026-11-04T10:00:00.000Z',
    updated_at: '2026-11-04T10:00:00.000Z',
    sync_revision: 1,
    _sync_base_revision: 1,
    _pending_sync: false,
  };
  const secondDeletedTransaction = {
    ...deletedTransaction,
    id: '60000000-0000-4000-8000-000000000003',
    description: 'Second queued ledger row',
  };
  let serverDailyTransactions = [deletedTransaction, secondDeletedTransaction];
  let markFirstDeleteSucceeded;
  let markSecondDeleteFailed;
  let markReloadDeleteFailed;
  let markRetryDeleteSucceeded;
  const firstDeleteSucceeded = new Promise((resolve) => { markFirstDeleteSucceeded = resolve; });
  const secondDeleteFailed = new Promise((resolve) => { markSecondDeleteFailed = resolve; });
  const reloadDeleteFailed = new Promise((resolve) => { markReloadDeleteFailed = resolve; });
  const retryDeleteSucceeded = new Promise((resolve) => { markRetryDeleteSucceeded = resolve; });
  const deleteRequests = [];
  const deleteResponseStatuses = [];

  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'daily_transactions' && request.method() === 'DELETE') {
        deleteRequests.push(request.url());
        if (deleteRequests.length === 1) {
          serverDailyTransactions = serverDailyTransactions.filter((row) => row.id !== deletedTransactionId);
          deleteResponseStatuses.push(204);
          await route.fulfill({ status: 204, body: '' });
          markFirstDeleteSucceeded();
          return;
        }
        if (deleteRequests.length === 2) {
          deleteResponseStatuses.push(500);
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'Temporary server deletion failure' }),
          });
          markSecondDeleteFailed();
          return;
        }
        if (deleteRequests.length === 3) {
          deleteResponseStatuses.push(500);
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'Temporary server deletion failure after reload' }),
          });
          markReloadDeleteFailed();
          return;
        }
        serverDailyTransactions = serverDailyTransactions.filter((row) => row.id !== secondDeletedTransaction.id);
        deleteResponseStatuses.push(204);
        await route.fulfill({ status: 204, body: '' });
        markRetryDeleteSucceeded();
        return;
      }
      const rows = request.method() === 'GET' && table === 'daily_transactions'
        ? serverDailyTransactions
        : [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(request.method() === 'GET' ? rows : { id: 'daily-delete-test-write' }),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, transactions }) => {
    if (localStorage.getItem('dashboard-daily-delete-fixture-seeded')) return;
    localStorage.setItem('dashboard-daily-delete-fixture-seeded', 'true');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'dashboard-daily-delete-fixture-token',
      refresh_token: 'dashboard-daily-delete-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_partner_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify(transactions));
    localStorage.setItem('gomrok_daily_transaction_deletes', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, { fixtureUser: user, transactions: [deletedTransaction, secondDeletedTransaction] });

  await page.goto('/?view=daily');
  await expect(page.locator('#dailyTransactionForm')).toBeVisible();
  await expect(page.locator('#syncText')).toContainText('همگام با سرور');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('0');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  await expect(page.locator('#dailyTransactionsBody')).toContainText(deletedTransaction.description);
  await expect(page.locator('#dailyTransactionsBody')).toContainText(secondDeletedTransaction.description);

  await page.context().setOffline(true);
  for (const transaction of [deletedTransaction, secondDeletedTransaction]) {
    page.once('dialog', (dialog) => dialog.accept());
    const row = page.locator('#dailyTransactionsBody tr').filter({ hasText: transaction.description });
    await row.locator('[data-daily-action="delete"]').click();
    await expect(row).toHaveCount(0);
  }
  expect(deleteRequests).toHaveLength(0);
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transaction_deletes') || '[]'),
  )).toEqual([deletedTransactionId, secondDeletedTransaction.id]);
  await page.locator('#btnBackFromDaily').click();
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#dashboardPendingCount')).toHaveText('2');
  await page.context().setOffline(false);
  await page.locator('[data-sync-now]').first().click();
  await firstDeleteSucceeded;
  await secondDeleteFailed;
  await expect(page.locator('#syncText')).toContainText('دفتر روزانه و مصرف سرحدی');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transaction_deletes') || '[]'),
  )).toEqual([secondDeletedTransaction.id]);
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
  )).toEqual([]);

  await page.reload();
  await reloadDeleteFailed;
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  await expect(page.locator('#dailyTransactionsBody')).not.toContainText(deletedTransaction.description);
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transaction_deletes') || '[]'),
  )).toEqual([secondDeletedTransaction.id]);
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
  )).toEqual([]);
  expect(deleteRequests).toHaveLength(3);

  await page.locator('[data-sync-now]').first().click();
  await retryDeleteSucceeded;
  await expect(page.locator('#dashboardPendingCount')).toHaveText('0');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  await expect(page.locator('#syncText')).toContainText('همگام با سرور');
  await expect(page.locator('#dailyTransactionsBody')).not.toContainText(deletedTransaction.description);
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transaction_deletes') || '[]'),
  )).toEqual([]);
  expect(deleteRequests).toHaveLength(4);
  expect(deleteResponseStatuses).toEqual([204, 500, 500, 204]);
  expect(new URL(deleteRequests[0]).searchParams.get('id')).toBe(`in.(${deletedTransactionId})`);
  expect(new URL(deleteRequests[1]).searchParams.get('id')).toBe(`in.(${secondDeletedTransaction.id})`);
  expect(new URL(deleteRequests[2]).searchParams.get('id')).toBe(`in.(${secondDeletedTransaction.id})`);
  expect(new URL(deleteRequests[3]).searchParams.get('id')).toBe(`in.(${secondDeletedTransaction.id})`);
  expect(serverDailyTransactions).toEqual([]);
});
