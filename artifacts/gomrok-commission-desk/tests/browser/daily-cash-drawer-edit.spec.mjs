import { expect, test } from '@playwright/test';
import * as XLSX from '@e965/xlsx';
import { readFile } from 'node:fs/promises';

const user = {
  id: 'daily-cash-drawer-edit-fixture',
  email: 'daily-cash-drawer-edit@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

const transaction = {
  id: '60000000-0000-4000-8000-000000000305',
  transaction_type: 'income',
  category: 'daily_income',
  amount: 100,
  currency: 'AFN',
  transaction_date: '2026-11-04',
  description: 'Moved cash drawer income',
  created_at: '2026-11-04T09:00:00.000Z',
  updated_at: '2026-11-04T09:00:00.000Z',
  sync_revision: 1,
};
const localTransaction = {
  ...transaction,
  _sync_base_revision: transaction.sync_revision,
  _pending_sync: false,
};
const dailyTransactions = [
  transaction,
  {
    id: '60000000-0000-4000-8000-000000000306',
    transaction_type: 'income',
    category: 'daily_income',
    amount: 500,
    currency: 'AFN',
    transaction_date: '2026-11-03',
    description: 'Previous day opening balance',
    created_at: '2026-11-03T09:00:00.000Z',
    updated_at: '2026-11-03T09:00:00.000Z',
    sync_revision: 1,
  },
  {
    id: '60000000-0000-4000-8000-000000000307',
    transaction_type: 'expense',
    category: 'other_expense',
    amount: 40,
    currency: 'AFN',
    transaction_date: '2026-11-04',
    description: 'Remaining old day expense',
    created_at: '2026-11-04T10:00:00.000Z',
    updated_at: '2026-11-04T10:00:00.000Z',
    sync_revision: 1,
  },
  {
    id: '60000000-0000-4000-8000-000000000308',
    transaction_type: 'income',
    category: 'daily_income',
    amount: 70,
    currency: 'AFN',
    transaction_date: '2026-11-05',
    description: 'Existing new day income',
    created_at: '2026-11-05T09:00:00.000Z',
    updated_at: '2026-11-05T09:00:00.000Z',
    sync_revision: 1,
  },
  {
    id: '60000000-0000-4000-8000-000000000309',
    transaction_type: 'expense',
    category: 'other_expense',
    amount: 20,
    currency: 'AFN',
    transaction_date: '2026-11-05',
    description: 'Existing new day expense',
    created_at: '2026-11-05T10:00:00.000Z',
    updated_at: '2026-11-05T10:00:00.000Z',
    sync_revision: 1,
  },
].map((item) => ({
  ...item,
  _sync_base_revision: item.sync_revision,
  _pending_sync: false,
}));

async function exportWorkbook(page) {
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnExportXlsx').click();
  const download = await downloadPromise;
  return XLSX.read(await readFile(await download.path()), { type: 'buffer' });
}

test('moving a daily cash transaction recalculates both dates and their exports', async ({ page }) => {
  let serverDailyTransactions = dailyTransactions.map(({ _sync_base_revision, _pending_sync, ...row }) => row);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'daily_transactions' && request.method() === 'PATCH') {
        const rowId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const update = request.postDataJSON();
        const existing = serverDailyTransactions.find((row) => row.id === rowId);
        if (!existing) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
        }
        const saved = { ...existing, ...update };
        serverDailyTransactions = serverDailyTransactions.map((row) => row.id === rowId ? saved : row);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(saved) });
      }
      const rows = request.method() === 'GET' && table === 'daily_transactions'
        ? serverDailyTransactions
        : [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(request.method() === 'GET' ? rows : { id: 'daily-cash-drawer-edit-write' }),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, dailyTransaction }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'daily-cash-drawer-edit-token',
      refresh_token: 'daily-cash-drawer-edit-refresh',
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
      'gomrok_remittance_receipts',
      'gomrok_audit_events',
    ]) {
      localStorage.setItem(key, '[]');
    }
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify(dailyTransaction));
  }, { fixtureUser: user, dailyTransaction: dailyTransactions });

  await page.goto('/?view=daily');
  await expect(page.locator('#dailyView')).toBeVisible();
  await expect(page.locator('#syncText')).toContainText('همگام با سرور');
  await expect(page.locator('#dailyCashDrawerAfnOpening')).toHaveText('500');
  await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('100');
  await expect(page.locator('#dailyCashDrawerAfnOutflows')).toHaveText('40');
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('560');
  await expect(page.locator('#dailyTransactionsBody')).toContainText(transaction.description);

  const row = page.locator('#dailyTransactionsBody tr').filter({ hasText: transaction.description });
  await row.locator('[data-daily-action="edit"]').click();
  await expect(page.locator('#dailySaveButton')).toHaveText('ذخیره ویرایش');
  await page.locator('#dailyTransactionDateShamsi').fill('1405/08/14');
  await expect(page.locator('#dailyTransactionDate')).toHaveValue('2026-11-05');
  await page.locator('#dailySaveButton').click();

  await expect(page.locator('#dailyFilterDate')).toHaveValue('2026-11-05');
  await expect(page.locator('#dailyCashDrawerAfnOpening')).toHaveText('460');
  await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('170');
  await expect(page.locator('#dailyCashDrawerAfnOutflows')).toHaveText('20');
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('610');
  await expect(page.locator('#dailyTransactionsBody')).toContainText(transaction.description);
  await expect.poll(async () => {
    const rows = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
    );
    return rows.find((item) => item.id === transaction.id)?._pending_sync;
  }).toBe(false);
  expect(serverDailyTransactions.find((item) => item.id === transaction.id).transaction_date)
    .toBe('2026-11-05');

  const visibleRowsForDate = async () => page.locator('#dailyTransactionsBody tr').evaluateAll((rows) =>
    rows.map((item) => item.cells[6].textContent.trim()).sort(),
  );
  const assertExportMatchesDate = async (date, descriptions, expectedAfn) => {
    const workbook = await exportWorkbook(page);
    const drawerRows = XLSX.utils.sheet_to_json(workbook.Sheets['موجودی دخل روزانه']);
    expect(drawerRows).toContainEqual({
      'تاریخ': date,
      'ارز': 'افغانی · AFN',
      ...expectedAfn,
    });
    expect(drawerRows).toContainEqual({
      'تاریخ': date,
      'ارز': 'دالر · USD',
      'ماندهٔ آغاز روز': 0,
      'دریافت نقدی': 0,
      'پرداخت نقدی': 0,
      'ماندهٔ ختم روز': 0,
    });
    const exportedTransactions = XLSX.utils.sheet_to_json(workbook.Sheets['دفتر روزانه'])
      .filter((item) => item['تاریخ'] === date)
      .map((item) => item['شرح'])
      .sort();
    expect(exportedTransactions).toEqual(descriptions);
    expect(await visibleRowsForDate()).toEqual(descriptions);
  };

  await assertExportMatchesDate('2026-11-05', [
    'Existing new day expense',
    'Existing new day income',
    'Moved cash drawer income',
  ], {
    'ماندهٔ آغاز روز': 460,
    'دریافت نقدی': 170,
    'پرداخت نقدی': 20,
    'ماندهٔ ختم روز': 610,
  });

  await page.locator('#dailyFilterDateShamsi').fill('1405/08/13');
  await expect(page.locator('#dailyFilterDate')).toHaveValue('2026-11-04');
  await expect(page.locator('#dailyCashDrawerAfnOpening')).toHaveText('500');
  await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerAfnOutflows')).toHaveText('40');
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('460');
  await expect(page.locator('#dailyTransactionsBody')).not.toContainText(transaction.description);
  await assertExportMatchesDate('2026-11-04', [
    'Remaining old day expense',
  ], {
    'ماندهٔ آغاز روز': 500,
    'دریافت نقدی': 0,
    'پرداخت نقدی': 40,
    'ماندهٔ ختم روز': 460,
  });
  expect(pageErrors).toEqual([]);
});

test('offline cash edits persist through reload and sync without reverting drawer totals', async ({ page }) => {
  let serverDailyTransactions = [{ ...transaction }];
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'daily_transactions' && request.method() === 'PATCH') {
        const rowId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const existing = serverDailyTransactions.find((row) => row.id === rowId);
        if (!existing) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
        }
        const saved = { ...existing, ...request.postDataJSON() };
        serverDailyTransactions = serverDailyTransactions.map((row) => row.id === rowId ? saved : row);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(saved) });
      }
      const rows = request.method() === 'GET' && table === 'daily_transactions'
        ? serverDailyTransactions
        : [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(request.method() === 'GET' ? rows : { id: 'daily-cash-offline-edit-write' }),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, dailyTransaction }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'daily-cash-offline-edit-token',
      refresh_token: 'daily-cash-offline-edit-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      get: () => localStorage.getItem('gomrok_test_offline_mode') !== 'offline',
    });
    if (localStorage.getItem('gomrok_daily_cash_offline_fixture_seeded') === 'true') return;
    for (const key of [
      'gomrok_records',
      'gomrok_remittances',
      'gomrok_partner_transactions',
      'gomrok_saraf_transactions',
      'gomrok_customer_invoices',
      'gomrok_remittance_receipts',
      'gomrok_audit_events',
    ]) {
      localStorage.setItem(key, '[]');
    }
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([dailyTransaction]));
    localStorage.setItem('gomrok_daily_cash_offline_fixture_seeded', 'true');
  }, { fixtureUser: user, dailyTransaction: localTransaction });

  await page.goto('/?view=daily');
  await expect(page.locator('#dailyView')).toBeVisible();
  await expect(page.locator('#syncText')).toContainText('همگام با سرور');
  await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('100');
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('100');

  await page.evaluate(() => localStorage.setItem('gomrok_test_offline_mode', 'offline'));
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  const row = page.locator('#dailyTransactionsBody tr').filter({ hasText: transaction.description });
  await row.locator('[data-daily-action="edit"]').click();
  await page.locator('#dailyTransactionAmount').fill('250');
  await page.locator('#dailySaveButton').click();

  const assertEditedCash = async () => {
    await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('250');
    await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('250');
    const saved = await page.evaluate(() => {
      const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
      const row = rows.find((item) => item.id === '60000000-0000-4000-8000-000000000305');
      return row && { amount: row.amount, pending: row._pending_sync };
    });
    expect(saved).toEqual({ amount: 250, pending: true });

    const workbook = await exportWorkbook(page);
    const drawerRows = XLSX.utils.sheet_to_json(workbook.Sheets['موجودی دخل روزانه']);
    expect(drawerRows).toContainEqual({
      'تاریخ': '2026-11-04',
      'ارز': 'افغانی · AFN',
      'ماندهٔ آغاز روز': 0,
      'دریافت نقدی': 250,
      'پرداخت نقدی': 0,
      'ماندهٔ ختم روز': 250,
    });
    const ledgerRows = XLSX.utils.sheet_to_json(workbook.Sheets['دفتر روزانه']);
    expect(ledgerRows).toContainEqual(expect.objectContaining({
      'شناسه': transaction.id,
      'مبلغ': 250,
      'تاریخ': '2026-11-04',
    }));
  };

  await assertEditedCash();
  await page.reload();
  await expect(page.locator('#dailyView')).toBeVisible();
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await assertEditedCash();

  await page.evaluate(() => {
    localStorage.removeItem('gomrok_test_offline_mode');
    window.dispatchEvent(new Event('online'));
  });
  await expect(page.locator('#syncText')).toContainText('همگام با سرور');
  await expect.poll(async () => {
    const rows = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
    );
    const saved = rows.find((item) => item.id === transaction.id);
    return saved && { amount: saved.amount, pending: saved._pending_sync };
  }).toEqual({ amount: 250, pending: false });
  expect(serverDailyTransactions[0]).toMatchObject({
    amount: 250,
    transaction_date: '2026-11-04',
  });
  await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('250');
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('250');
  const syncedWorkbook = await exportWorkbook(page);
  expect(XLSX.utils.sheet_to_json(syncedWorkbook.Sheets['موجودی دخل روزانه'])).toContainEqual({
    'تاریخ': '2026-11-04',
    'ارز': 'افغانی · AFN',
    'ماندهٔ آغاز روز': 0,
    'دریافت نقدی': 250,
    'پرداخت نقدی': 0,
    'ماندهٔ ختم روز': 250,
  });
});

test('changing income to a cash expense moves the amount from exported inflow to outflow', async ({ page }) => {
  let serverDailyTransactions = [{ ...transaction }];
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'daily_transactions' && request.method() === 'PATCH') {
        const rowId = url.searchParams.get('id')?.replace(/^eq\./, '');
        const existing = serverDailyTransactions.find((row) => row.id === rowId);
        if (!existing) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
        }
        const saved = { ...existing, ...request.postDataJSON() };
        serverDailyTransactions = serverDailyTransactions.map((row) => row.id === rowId ? saved : row);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(saved) });
      }
      const rows = request.method() === 'GET' && table === 'daily_transactions'
        ? serverDailyTransactions
        : [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(request.method() === 'GET' ? rows : { id: 'daily-cash-type-edit-write' }),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, dailyTransaction }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'daily-cash-type-edit-token',
      refresh_token: 'daily-cash-type-edit-refresh',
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
      'gomrok_remittance_receipts',
      'gomrok_audit_events',
    ]) {
      localStorage.setItem(key, '[]');
    }
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([dailyTransaction]));
  }, { fixtureUser: user, dailyTransaction: localTransaction });

  await page.goto('/?view=daily');
  await expect(page.locator('#dailyView')).toBeVisible();
  await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('100');
  await expect(page.locator('#dailyCashDrawerAfnOutflows')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('100');

  const row = page.locator('#dailyTransactionsBody tr').filter({ hasText: transaction.description });
  await row.locator('[data-daily-action="edit"]').click();
  await page.locator('#dailyTransactionType').selectOption('expense');
  await page.locator('#dailySaveButton').click();

  await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('0');
  await expect(page.locator('#dailyCashDrawerAfnOutflows')).toHaveText('100');
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('-100');
  await expect.poll(async () => {
    const rows = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
    );
    const saved = rows.find((item) => item.id === transaction.id);
    return saved && {
      type: saved.transaction_type,
      source: saved.payment_source,
      pending: saved._pending_sync,
    };
  }).toEqual({ type: 'expense', source: 'company_cash', pending: false });
  expect(serverDailyTransactions[0]).toMatchObject({
    transaction_type: 'expense',
    payment_source: 'company_cash',
    amount: 100,
  });

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnExportXlsx').click();
  const download = await downloadPromise;
  const workbook = XLSX.read(await readFile(await download.path()), { type: 'buffer' });
  const cashDrawerRows = XLSX.utils.sheet_to_json(workbook.Sheets['موجودی دخل روزانه']);
  expect(cashDrawerRows).toContainEqual({
    'تاریخ': '2026-11-04',
    'ارز': 'افغانی · AFN',
    'ماندهٔ آغاز روز': 0,
    'دریافت نقدی': 0,
    'پرداخت نقدی': 100,
    'ماندهٔ ختم روز': -100,
  });
  expect(cashDrawerRows).toContainEqual({
    'تاریخ': '2026-11-04',
    'ارز': 'دالر · USD',
    'ماندهٔ آغاز روز': 0,
    'دریافت نقدی': 0,
    'پرداخت نقدی': 0,
    'ماندهٔ ختم روز': 0,
  });
});

test('editing a remittance receipt updates the cash drawer and workbook once', async ({ page }) => {
  const remittanceId = '40000000-0000-4000-8000-000000000031';
  const vehicleId = '40000000-0000-4000-8000-000000000032';
  const receiptId = '60000000-0000-4000-8000-000000000031';
  const remittance = {
    id: remittanceId,
    remittance_number: 'RECEIPT-EDIT-2026-01',
    remittance_date: '2026-11-04',
    total_amount: 1000,
    _pending_sync: false,
  };
  const vehicle = {
    id: vehicleId,
    remittance_id: remittanceId,
    truck_commission: 1000,
    remittance_number: remittance.remittance_number,
    remittance_date: remittance.remittance_date,
    plate_number: 'RECEIPT-EDIT-01',
    customer_name: 'Receipt edit customer',
    _pending_sync: false,
  };
  const receipt = {
    id: receiptId,
    remittance_id: remittanceId,
    amount: 85,
    transaction_date: '2026-11-04',
    description: 'Receipt amount to edit',
    created_at: '2026-11-04T09:00:00.000Z',
    updated_at: '2026-11-04T09:00:00.000Z',
    sync_revision: 1,
    _sync_base_revision: 1,
    _pending_sync: false,
  };
  let serverReceipt = { ...receipt };
  delete serverReceipt._sync_base_revision;
  delete serverReceipt._pending_sync;
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'remittance_receipts' && request.method() === 'PATCH') {
        serverReceipt = { ...serverReceipt, ...request.postDataJSON(), sync_revision: 2 };
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(serverReceipt),
        });
      }
      const rows = request.method() === 'GET'
        ? table === 'remittances' ? [remittance]
          : table === 'truck_commissions' ? [vehicle]
            : table === 'remittance_receipts' ? [serverReceipt] : []
        : { id: 'remittance-receipt-edit-write' };
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(rows),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, remittanceRow, vehicleRow, receiptRow }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'remittance-receipt-edit-token',
      refresh_token: 'remittance-receipt-edit-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    for (const key of [
      'gomrok_partner_transactions',
      'gomrok_saraf_transactions',
      'gomrok_customer_invoices',
      'gomrok_daily_transactions',
      'gomrok_audit_events',
      'gomrok_daily_transaction_deletes',
      'gomrok_remittance_receipt_deletes',
    ]) {
      localStorage.setItem(key, '[]');
    }
    localStorage.setItem('gomrok_records', JSON.stringify([vehicleRow]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([remittanceRow]));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([receiptRow]));
  }, { fixtureUser: user, remittanceRow: remittance, vehicleRow: vehicle, receiptRow: receipt });

  await page.goto('/?view=settlements');
  await expect(page.locator('#settlementsView')).toBeVisible();
  await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('85');
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('85');

  const receiptRow = page.locator('#settlementReceiptsBody tr').filter({ hasText: receipt.description });
  await receiptRow.locator('[data-receipt-action="edit"]').click();
  await page.locator('#settlementReceiptAmount').fill('125');
  await page.locator('#settlementReceiptSave').click();
  await expect(page.locator('#settlementReceiptsBody')).toContainText('125');
  await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('125');
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('125');
  await expect.poll(async () => {
    const rows = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('gomrok_remittance_receipts') || '[]'),
    );
    return rows.map(({ id, amount, _pending_sync }) => ({ id, amount, pending: _pending_sync }));
  }).toEqual([{ id: receiptId, amount: 125, pending: false }]);
  expect(serverReceipt).toMatchObject({ id: receiptId, amount: 125, sync_revision: 2 });

  await page.goto('/?view=daily');
  await expect(page.locator('#dailyView')).toBeVisible();
  await expect(page.locator('#dailyCashDrawerAfnInflows')).toHaveText('125');
  await expect(page.locator('#dailyCashDrawerAfnClosing')).toHaveText('125');
  const workbook = await exportWorkbook(page);
  const drawerRows = XLSX.utils.sheet_to_json(workbook.Sheets['موجودی دخل روزانه']);
  expect(drawerRows).toContainEqual({
    'تاریخ': '2026-11-04',
    'ارز': 'افغانی · AFN',
    'ماندهٔ آغاز روز': 0,
    'دریافت نقدی': 125,
    'پرداخت نقدی': 0,
    'ماندهٔ ختم روز': 125,
  });
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_remittance_receipts') || '[]'),
  )).toHaveLength(1);
});
