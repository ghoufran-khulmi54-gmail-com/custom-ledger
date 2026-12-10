import { expect, test } from '@playwright/test';

const user = {
  id: 'shamsi-date-browser-fixture',
  email: 'shamsi-date-fixture@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

const dateInputIds = [
  'partnerReportStart', 'partnerReportEnd', 'partnerAccountStart', 'partnerAccountEnd',
  'partnerHistoryStart', 'partnerHistoryEnd', 'sarafHistoryStart', 'sarafHistoryEnd',
  'partnerTransactionDate', 'sarafTransactionDate', 'dailyFilterDate', 'dailyTransactionDate',
  'borderExpenseFilterDate', 'borderExpenseDate', 'customerInvoiceDate', 'customerInvoiceDueDate',
  'remittanceCashPeriodStart', 'remittanceCashPeriodEnd', 'settlementReceiptDate', 'inpPreEntryDate', 'inpBorderDate',
  'inpCustomsEntryDate', 'inpClearanceDate', 'remittanceDate',
];

async function openLedger(page, viewportSize, view = 'daily', remoteFixtures = {}) {
  await page.setViewportSize(viewportSize);
  await page.clock.install({ time: new Date('2026-11-01T12:00:00.000Z') });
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
        body: JSON.stringify(remoteFixtures[table] || []),
      });
    }
    return route.abort();
  });
  await page.addInitScript((fixtureUser) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'shamsi-date-browser-fixture-token',
      refresh_token: 'shamsi-date-browser-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
  }, user);
  await page.goto(`/?view=${view}`);
  if (view === 'daily') await expect(page.locator('#dailyTransactionDateShamsi')).toBeVisible();
  if (view === 'partners') await expect(page.locator('#partnerHistoryStartShamsi')).toBeVisible();
  if (view === 'saraf') await expect(page.locator('#sarafHistoryStartShamsi')).toBeVisible();
}

for (const [device, viewportSize] of [
  ['desktop', { width: 1440, height: 1000 }],
  ['mobile', { width: 390, height: 844 }],
]) {
  test(`${device} shows every financial date field in Shamsi and keeps ISO values`, async ({ page }) => {
    await openLedger(page, viewportSize);

    const registeredFields = await page.evaluate(() => [...document.querySelectorAll('[data-shamsi-field]')].map((input) => ({
      id: input.id,
      mode: input.dataset.shamsiEnhanced,
      type: input.type,
      hasVisibleField: input.nextElementSibling?.classList.contains('shamsi-field'),
      visibleId: input.nextElementSibling?.querySelector('input')?.id,
    })));
    expect(registeredFields).toHaveLength(dateInputIds.length);
    for (const id of dateInputIds) {
      const field = registeredFields.find((item) => item.id === id);
      expect(field, `${id} is enhanced`).toBeTruthy();
      expect(field.mode).toMatch(/^(iso|jalali)$/);
      expect(field.type).toBe('hidden');
      expect(field.hasVisibleField).toBe(true);
      expect(field.visibleId).toBe(`${id}Shamsi`);
      await expect(page.getByTestId(`button-${id}-shamsi-picker`)).toHaveAttribute('aria-haspopup', 'dialog');
    }

    const dateField = page.locator('#dailyTransactionDateShamsi');
    await dateField.fill('1404/01/01');
    await expect(page.locator('#dailyTransactionDate')).toHaveValue('2025-03-21');

    await page.locator('#customerInvoiceDate').evaluate((input) => { input.value = '2025-03-21'; });
    await expect(page.locator('#customerInvoiceDateShamsi')).toHaveValue('1404/01/01');

    const fieldBox = await dateField.boundingBox();
    expect(fieldBox).toBeTruthy();
    expect(fieldBox.x).toBeGreaterThanOrEqual(0);
    expect(fieldBox.x + fieldBox.width).toBeLessThanOrEqual(viewportSize.width);
  });
}

test('Shamsi picker opens from a financial entry field on mobile', async ({ page }) => {
  await openLedger(page, { width: 390, height: 844 });
  await page.getByTestId('button-dailyTransactionDate-shamsi-picker').click();
  await expect(page.getByRole('dialog', { name: 'انتخاب تاریخ' })).toBeVisible();
  await expect(page.getByTestId('button-shamsi-picker-confirm')).toBeVisible();
});

for (const [device, viewportSize] of [
  ['desktop', { width: 1440, height: 1000 }],
  ['mobile', { width: 390, height: 844 }],
]) {
  test(`${device} Ghofran date filter updates personal totals and clears to all transactions`, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gomrok_partner_transactions', JSON.stringify([
        { id: 'gh-in', partner_id: '30000000-0000-4000-8000-000000000001', transaction_type: 'income', amount: 120, currency: 'AFN', transaction_date: '2026-10-30', description: 'پیش از بازه' },
        { id: 'gh-out', partner_id: '30000000-0000-4000-8000-000000000001', transaction_type: 'expense', amount: 30, currency: 'AFN', transaction_date: '2026-11-01', description: 'پس از بازه' },
        { id: 'other-partner', partner_id: '30000000-0000-4000-8000-000000000002', transaction_type: 'income', amount: 500, currency: 'AFN', transaction_date: '2026-10-30', description: 'شریک دیگر' },
      ]));
    });
    await openLedger(page, viewportSize, 'ghofran');
    await expect(page.locator('#partnerTransactionsBody tr')).toHaveCount(2);

    await page.getByTestId('button-partnerHistoryStart-shamsi-picker').click();
    await expect(page.getByRole('dialog', { name: 'انتخاب از تاریخ' })).toBeVisible();
    await page.getByTestId('button-shamsi-picker-day-8').click();
    await page.getByTestId('button-shamsi-picker-confirm').click();
    await expect(page.locator('#partnerHistoryStart')).toHaveValue('2026-10-30');
    await page.locator('#partnerHistoryEndShamsi').fill('۱۴۰۵/۰۸/۰۸');
    await expect(page.locator('#partnerHistoryEnd')).toHaveValue('2026-10-30');
    await expect(page.locator('#partnerTransactionsBody tr')).toHaveCount(1);
    await expect(page.locator('#partnerAccountIncome')).toHaveText('120');
    await expect(page.locator('#partnerAccountExpense')).toHaveText('0');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('gomrok_partner_transactions'))[0].transaction_date))
      .toBe('2026-10-30');

    await page.getByRole('button', { name: 'پاک‌کردن فیلتر' }).click();
    await expect(page.locator('#partnerHistoryStart')).toHaveValue('');
    await expect(page.locator('#partnerHistoryEnd')).toHaveValue('');
    await expect(page.locator('#partnerTransactionsBody tr')).toHaveCount(2);
    await expect(page.locator('#partnerAccountIncome')).toHaveText('120');
    await expect(page.locator('#partnerAccountExpense')).toHaveText('30');
  });

  test(`${device} Saraf date filter updates ledger totals and clears to all transactions`, async ({ page }) => {
    const sarafTransactions = [
      { id: 'saraf-advance', transaction_type: 'advance', amount: 900, currency: 'AFN', transaction_date: '2026-10-30', description: 'پیش‌پرداخت', _pending_sync: false },
      { id: 'saraf-repayment', transaction_type: 'repayment', amount: 200, currency: 'AFN', remittance_id: 'saraf-remittance', transaction_date: '2026-11-01', description: 'تسویه', _pending_sync: false },
      { id: 'saraf-usd', transaction_type: 'advance', amount: 80, currency: 'USD', transaction_date: '2026-11-01', description: 'قرض دالر', _pending_sync: false },
      { id: 'saraf-usd-repayment', transaction_type: 'repayment', amount: 20, currency: 'USD', remittance_id: 'saraf-remittance', transaction_date: '2026-11-01', description: 'تسویه دالر', _pending_sync: false },
    ];
    const remittances = [
      { id: 'saraf-remittance', remittance_number: 'R-SARAF', remittance_date: '2026-10-30', _pending_sync: false },
    ];
    const records = [
      {
        id: 'saraf-vehicle', remittance_id: 'saraf-remittance', plate_number: 'SARAF-1',
        customer_name: 'Fixture', truck_commission: '1000', license_fee: '0', driver_balance: '0',
        loading_cost: '0', border_expense: '0', staff_expense: '0', unloading_expense: '0',
        _pending_sync: false,
      },
    ];
    await page.addInitScript((fixture) => {
      localStorage.setItem('gomrok_saraf_transactions', JSON.stringify(fixture.sarafTransactions));
      localStorage.setItem('gomrok_remittances', JSON.stringify(fixture.remittances));
      localStorage.setItem('gomrok_records', JSON.stringify(fixture.records));
    }, { sarafTransactions, remittances, records });
    await openLedger(page, viewportSize, 'saraf', {
      saraf_transactions: sarafTransactions,
      remittances,
      truck_commissions: records,
    });
    await expect(page.locator('#sarafTransactionsBody tr')).toHaveCount(4);
    await expect(page.locator('#sarafOutstanding')).toHaveText('700');
    await expect(page.locator('#sarafUsdOutstanding')).toHaveText('60');
    await expect(page.locator('#sarafUsdAdvances')).toHaveText('80');
    await page.locator('#sarafTransactionType').selectOption('repayment');
    await page.locator('#sarafRemittanceId').selectOption('saraf-remittance');
    await expect(page.locator('#sarafTransactionAmount')).toHaveAttribute('max', '700');

    await page.locator('#sarafHistoryStartShamsi').fill('1405/08/08');
    await page.locator('#sarafHistoryEndShamsi').fill('1405/08/08');
    await expect(page.locator('#sarafHistoryStart')).toHaveValue('2026-10-30');
    await expect(page.locator('#sarafHistoryEnd')).toHaveValue('2026-10-30');
    await expect(page.locator('#sarafTransactionsBody tr')).toHaveCount(1);
    await expect(page.locator('#sarafAdvances')).toHaveText('900');
    await expect(page.locator('#sarafRepayments')).toHaveText('0');
    await expect(page.locator('#sarafOutstanding')).toHaveText('700');
    await expect(page.locator('#sarafUsdAdvances')).toHaveText('0');
    await expect(page.locator('#sarafUsdOutstanding')).toHaveText('60');
    await expect(page.locator('#sarafTransactionAmount')).toHaveAttribute('max', '700');

    await page.getByRole('button', { name: 'پاک‌کردن فیلتر' }).click();
    await expect(page.locator('#sarafHistoryStart')).toHaveValue('');
    await expect(page.locator('#sarafHistoryEnd')).toHaveValue('');
    await expect(page.locator('#sarafTransactionsBody tr')).toHaveCount(4);
    await expect(page.locator('#sarafOutstanding')).toHaveText('700');
    await expect(page.locator('#sarafUsdOutstanding')).toHaveText('60');
    await expect(page.locator('#sarafUsdAdvances')).toHaveText('80');
    await expect(page.locator('#sarafTransactionAmount')).toHaveAttribute('max', '700');
  });
}
