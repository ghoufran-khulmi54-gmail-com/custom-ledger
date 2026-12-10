import { expect, test } from '@playwright/test';

const user = {
  id: 'dashboard-drilldown-user',
  email: 'dashboard-drilldown@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

const remittanceId = '41000000-0000-4000-8000-000000000001';
const vehicleId = '41000000-0000-4000-8000-000000000002';
const remittance = {
  id: remittanceId,
  remittance_number: 'DRILLDOWN-01',
  remittance_date: '2026-11-04',
  sender_name: 'Sender',
  receiver_name: 'Receiver',
  total_amount: 1000,
  _pending_sync: false,
};
const vehicle = {
  id: vehicleId,
  plate_number: 'DRILLDOWN-TRUCK-01',
  container_number: 'DRILLDOWN-CONT-01',
  customer_name: 'Fixture customer',
  remittance_id: remittanceId,
  remittance_number: remittance.remittance_number,
  remittance_date: remittance.remittance_date,
  truck_commission: 1000,
  border_expense: 100,
  staff_expense: 50,
  unloading_expense: 50,
  _pending_sync: false,
};
const dailyTransactions = [
  { id: 'daily-afn', transaction_type: 'expense', category: 'other_expense', amount: 25, currency: 'AFN', vehicle_id: vehicleId, transaction_date: '2026-11-04', description: 'AFN daily' },
  { id: 'border-afn', transaction_type: 'expense', category: 'border_consumption', amount: 7, currency: 'AFN', vehicle_id: vehicleId, transaction_date: '2026-11-04', description: 'AFN border' },
  { id: 'daily-usd', transaction_type: 'expense', category: 'other_expense', amount: 10, currency: 'USD', vehicle_id: vehicleId, transaction_date: '2026-11-04', description: 'USD daily' },
  { id: 'border-usd', transaction_type: 'expense', category: 'border_consumption', amount: 5, currency: 'USD', vehicle_id: vehicleId, transaction_date: '2026-11-04', description: 'USD border' },
];
const sarafTransactions = [
  { id: 'saraf-afn', transaction_type: 'advance', amount: 100, currency: 'AFN', vehicle_id: vehicleId, transaction_date: '2026-11-04' },
  { id: 'saraf-usd', transaction_type: 'advance', amount: 20, currency: 'USD', vehicle_id: vehicleId, transaction_date: '2026-11-04' },
];
const tables = {
  truck_commissions: [vehicle],
  remittances: [remittance],
  daily_transactions: dailyTransactions,
  saraf_transactions: sarafTransactions,
  partners: [],
};

test('dashboard finance links open the corresponding currency and linked ledger rows', async ({ page }, testInfo) => {
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(route.request().method() === 'GET' ? tables[table] || [] : { id: 'drilldown-write' }),
      });
    }
    return route.abort();
  });
  await page.addInitScript(({ fixtureUser, fixtureRecords, fixtureRemittances, fixtureDaily, fixtureSaraf }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'drilldown-fixture-token',
      refresh_token: 'drilldown-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify(fixtureRecords));
    localStorage.setItem('gomrok_remittances', JSON.stringify(fixtureRemittances));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify(fixtureDaily));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify(fixtureSaraf));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, {
    fixtureUser: user,
    fixtureRecords: [vehicle],
    fixtureRemittances: [remittance],
    fixtureDaily: dailyTransactions,
    fixtureSaraf: sarafTransactions,
  });

  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('dashboard-drilldown-mobile.png') });
  await page.getByLabel('دفتر روزانه، مصارف دالری').click();
  await expect(page).toHaveURL(/view=daily.*currency=USD.*transactionType=expense/);
  await expect(page.locator('#dailyFilterCurrency')).toHaveValue('USD');
  await page.screenshot({ path: testInfo.outputPath('daily-drilldown-top-mobile.png') });
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(2);
  await expect(page.locator('#dailyTransactionsBody')).toContainText('USD daily');
  await expect(page.locator('#dailyTransactionsBody')).toContainText('USD border');
  await expect(page.locator('#dailyTransactionsBody')).not.toContainText('AFN daily');
  await page.screenshot({ path: testInfo.outputPath('daily-drilldown-mobile.png'), fullPage: true });

  await page.goto('/');
  await page.getByLabel('دیدن جزئیات حواله').click();
  await expect(page).toHaveURL(new RegExp(`view=remittances.*remittanceId=${remittanceId}`));
  await expect(page.locator('#remittanceFilterId')).toHaveValue(remittanceId);
  await expect(page.locator('#remittancesTableBody tr')).toHaveCount(1);

  await page.goto('/');
  await page.getByLabel('دیدن مصارف مستقیم موترهای این حواله').click();
  await expect(page.locator('#searchInput')).toHaveValue(remittance.remittance_number);
  await expect(page.locator('#recordsTableBody tr')).toHaveCount(1);

  await page.goto('/');
  await page.getByLabel('مصارف سرحدی دالری').click();
  await expect(page).toHaveURL(/view=border.*currency=USD/);
  await expect(page.locator('#borderExpenseCurrencyFilter')).toHaveValue('USD');
  await expect(page.locator('#borderExpensesBody tr')).toHaveCount(1);
  await expect(page.locator('#borderExpensesBody')).toContainText('USD border');

  await page.goto('/');
  await page.getByLabel('دفتر صراف، ماندهٔ افغانی').click();
  await expect(page).toHaveURL(/view=saraf.*currency=AFN/);
  await expect(page.locator('#sarafFilterCurrency')).toHaveValue('AFN');
  await expect(page.locator('#sarafTransactionsBody tr')).toHaveCount(1);
  await expect(page.locator('#sarafTransactionsBody')).not.toContainText('saraf-usd');

  await page.goto('/');
  await page.getByLabel('دیدن مصارف روزانهٔ موترهای این حواله').click();
  await expect(page).toHaveURL(new RegExp(`view=daily.*remittanceId=${remittanceId}`));
  await expect(page.locator('#dailyFilterRemittanceId')).toHaveValue(remittanceId);
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(2);
  await expect(page.locator('#dailyTransactionsBody')).toContainText('AFN daily');
  await expect(page.locator('#dailyTransactionsBody')).toContainText('AFN border');
  await page.locator('#dailyFilterVehicleId').selectOption(vehicleId);
  await expect(page).toHaveURL(new RegExp(`remittanceId=${remittanceId}.*vehicleId=${vehicleId}`));
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(2);

  await page.goto('/');
  await page.locator('[data-partner-ledger-link="ghofran"]').click();
  await expect(page).toHaveURL(/view=partners.*partnerId=30000000-0000-4000-8000-000000000001/);
  await expect(page.locator('#partnerSettlementHistoryFilter')).toHaveValue('30000000-0000-4000-8000-000000000001');
  await expect(page.locator('#partnerSettlementHistoryEmpty')).toBeVisible();
});

test('deleting a daily expense updates ledger and period totals once and stays correct after reload', async ({ page }) => {
  const deletedExpenseId = '41000000-0000-4000-8000-000000000003';
  const expenseToDelete = {
    id: deletedExpenseId,
    transaction_type: 'expense',
    category: 'border_consumption',
    amount: 25,
    currency: 'AFN',
    payment_source: 'company_cash',
    vehicle_id: vehicleId,
    transaction_date: '2026-11-04',
    description: 'Expense to remove',
    _pending_sync: false,
  };
  const remainingTransactions = [
    {
      id: '41000000-0000-4000-8000-000000000004',
      transaction_type: 'expense',
      category: 'other_expense',
      amount: 5,
      currency: 'AFN',
      payment_source: 'company_cash',
      transaction_date: '2026-11-04',
      description: 'Remaining expense',
      _pending_sync: false,
    },
    {
      id: '41000000-0000-4000-8000-000000000005',
      transaction_type: 'income',
      category: 'daily_income',
      amount: 100,
      currency: 'AFN',
      transaction_date: '2026-11-04',
      description: 'Remaining income',
      _pending_sync: false,
    },
  ];
  let serverDailyTransactions = [expenseToDelete, ...remainingTransactions];
  const deleteRequests = [];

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
        const idFilter = url.searchParams.get('id') || '';
        const ids = idFilter.startsWith('in.(')
          ? idFilter.slice(4, -1).split(',')
          : [idFilter.replace(/^eq\./, '')];
        deleteRequests.push(...ids);
        const deletedIds = new Set(ids);
        serverDailyTransactions = serverDailyTransactions.filter((row) => !deletedIds.has(String(row.id)));
        return route.fulfill({ status: 204, body: '' });
      }
      if (request.method() === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(table === 'daily_transactions' ? serverDailyTransactions : []),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ id: 'daily-expense-delete-write' }),
      });
    }
    return route.abort();
  });
  await page.addInitScript(({ fixtureUser, fixtureDaily }) => {
    if (sessionStorage.getItem('gomrok-daily-delete-report-fixture')) return;
    sessionStorage.setItem('gomrok-daily-delete-report-fixture', 'seeded');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'daily-delete-report-fixture-token',
      refresh_token: 'daily-delete-report-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([vehicle]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([remittance]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify(fixtureDaily));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transaction_deletes', JSON.stringify([]));
  }, { fixtureUser: user, fixtureDaily: serverDailyTransactions });

  await page.goto('/?view=daily&date=2026-11-04');
  await expect(page.locator('#dailyTransactionForm')).toBeVisible();
  await expect(page.locator(`[data-daily-action="delete"][data-id="${deletedExpenseId}"]`)).toBeVisible();

  const readTotals = async () => page.evaluate(() => {
    const numeric = (value) => Number(value.replaceAll(',', '').trim());
    const periodRows = [...document.querySelectorAll('#dailyPeriodReportsBody tr')];
    return {
      daily: {
        expenses: numeric(document.getElementById('dailyExpenseTotal').textContent),
        cashExpenses: numeric(document.getElementById('dailyCashExpenseTotal').textContent),
        borderExpenses: numeric(document.getElementById('dailyBorderTotal').textContent),
        cashNet: numeric(document.getElementById('dailyCashNet').textContent),
      },
      periods: periodRows.map((row) => {
        const cells = [...row.querySelectorAll('td')].map((cell) => numeric(cell.textContent));
        return {
          expenses: cells[3],
          cashExpenses: cells[4],
          borderExpenses: cells[6],
          cashNet: cells[8],
        };
      }),
    };
  });

  const before = await readTotals();
  expect(before.daily).toEqual({ expenses: 30, cashExpenses: 30, borderExpenses: 25, cashNet: 70 });
  expect(before.periods).toHaveLength(2);
  for (const period of before.periods) {
    expect(period).toEqual({ expenses: 30, cashExpenses: 30, borderExpenses: 25, cashNet: 70 });
  }

  page.once('dialog', (dialog) => dialog.accept());
  await page.locator(`[data-daily-action="delete"][data-id="${deletedExpenseId}"]`).click();
  await expect.poll(() => deleteRequests).toEqual([deletedExpenseId]);
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transaction_deletes') || '[]'))).toEqual([]);
  await expect(page.locator('#dailyTransactionsBody')).not.toContainText('Expense to remove');

  const afterDelete = await readTotals();
  expect(afterDelete.daily).toEqual({ expenses: 5, cashExpenses: 5, borderExpenses: 0, cashNet: 95 });
  expect(afterDelete.periods).toHaveLength(2);
  for (const period of afterDelete.periods) {
    expect(period).toEqual({ expenses: 5, cashExpenses: 5, borderExpenses: 0, cashNet: 95 });
  }

  await page.reload();
  await expect(page.locator('#dailyTransactionsBody')).not.toContainText('Expense to remove');
  await expect(page.locator('#dailyTransactionsBody')).toContainText('Remaining expense');
  await expect(page.locator('#dailyPeriodReportsBody tr')).toHaveCount(2);
  const afterReload = await readTotals();
  expect(afterReload).toEqual(afterDelete);
  expect(deleteRequests).toEqual([deletedExpenseId]);
});
