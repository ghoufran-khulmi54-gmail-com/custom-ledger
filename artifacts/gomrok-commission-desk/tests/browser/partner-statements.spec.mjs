import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const user = {
  id: 'partner-statement-browser-fixture',
  email: 'partner-statement-fixture@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

async function openLedger(page, viewportSize, view, localData, observedWrites = [], serverData = {}) {
  await page.setViewportSize(viewportSize);
  await page.clock.install({ time: new Date('2026-11-01T12:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      if (url.pathname === '/rest/v1/saraf_transactions' && route.request().method() !== 'GET') {
        observedWrites.push({ method: route.request().method(), path: url.pathname });
      }
      const table = url.pathname.replace('/rest/v1/', '');
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(serverData[table] || []),
      });
    }
    return route.abort();
  });
  await page.addInitScript((seed) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'partner-statement-fixture-token',
      refresh_token: 'partner-statement-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: {
        id: 'partner-statement-browser-fixture',
        email: 'partner-statement-fixture@example.invalid',
        app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
        user_metadata: {},
        aud: 'authenticated',
        role: 'authenticated',
      },
    }));
    for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, JSON.stringify(value));
  }, localData);
  await page.goto(`/?view=${view}`);
}

async function setOneDayRange(page, prefix) {
  await page.locator(`#${prefix}HistoryStartShamsi`).fill('1405/08/08');
  await page.locator(`#${prefix}HistoryEndShamsi`).fill('1405/08/08');
  await expect(page.locator(`#${prefix}HistoryStart`)).toHaveValue('2026-10-30');
  await expect(page.locator(`#${prefix}HistoryEnd`)).toHaveValue('2026-10-30');
}

for (const [device, viewportSize] of [
  ['desktop', { width: 1440, height: 1000 }],
  ['mobile', { width: 390, height: 844 }],
]) {
  test(`${device} Ghofran statement prints and saves only the selected period`, async ({ page }) => {
    await openLedger(page, viewportSize, 'ghofran', {
      gomrok_partner_transactions: [
        { id: 'gh-afn', partner_id: '30000000-0000-4000-8000-000000000001', transaction_type: 'income', amount: 120, currency: 'AFN', transaction_date: '2026-10-30', description: 'درآمد داخل بازه' },
        { id: 'gh-usd', partner_id: '30000000-0000-4000-8000-000000000001', transaction_type: 'expense', amount: 15, currency: 'USD', transaction_date: '2026-10-30', description: 'مصرف دالری داخل بازه' },
        { id: 'gh-outside', partner_id: '30000000-0000-4000-8000-000000000001', transaction_type: 'income', amount: 500, currency: 'AFN', transaction_date: '2026-10-31', description: 'بیرون بازه' },
      ],
    });
    await setOneDayRange(page, 'partner');

    await page.evaluate(() => { window.print = () => {}; });
    await page.locator('#btnPrintPartnerStatement').click();
    const printSheet = page.locator('#partnerStatementPrint');
    await expect(printSheet).toBeVisible();
    await expect(printSheet.locator('tbody tr')).toHaveCount(2);
    await expect(printSheet).toContainText('2026-10-30');
    await expect(printSheet).toContainText('مانده در بازه');
    await expect(printSheet).toContainText('120');
    await expect(printSheet).toContainText('-15');
    await expect(printSheet).not.toContainText('بیرون بازه');
    await page.emulateMedia({ media: 'print' });
    await expect(printSheet).toHaveCSS('display', 'block');
    await expect(page.locator('.app-container')).toHaveCSS('display', 'none');
    await page.emulateMedia({ media: 'screen' });

    const downloadPromise = page.waitForEvent('download');
    await page.locator('#btnSavePartnerStatement').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain('2026-10-30-2026-10-30.csv');
    const csv = await readFile(await download.path(), 'utf8');
    expect(csv).toContain('"2026-10-30"');
    expect(csv).toContain('"مصرف دالری داخل بازه"');
    expect(csv).not.toContain('بیرون بازه');
  });

  test(`${device} Saraf statement keeps AFN and USD totals separate`, async ({ page }) => {
    const observedWrites = [];
    const localSarafRows = [
      { id: 's-advance', transaction_type: 'advance', amount: 900, currency: 'AFN', transaction_date: '2026-10-30', description: 'پیش‌پرداخت', _pending_sync: false, _sync_base_revision: 1 },
      { id: 's-repay', transaction_type: 'repayment', amount: 200, currency: 'AFN', transaction_date: '2026-10-30', description: 'تسویه', _pending_sync: false, _sync_base_revision: 1 },
      { id: 's-usd', transaction_type: 'advance', amount: 70, currency: 'USD', transaction_date: '2026-10-30', description: 'قرض دالر', _pending_sync: false },
      { id: 's-outside', transaction_type: 'advance', amount: 1000, currency: 'AFN', transaction_date: '2026-10-31', description: 'بیرون بازه', _pending_sync: false, _sync_base_revision: 1 },
    ];
    const serverSarafRows = localSarafRows
      .filter((row) => row.currency === 'AFN')
      .map(({ currency: _currency, _pending_sync: _pending, _sync_base_revision: _base, ...row }) => ({
        ...row,
        sync_revision: 1,
      }));
    await openLedger(page, viewportSize, 'saraf', {
      gomrok_saraf_transactions: localSarafRows,
    }, observedWrites, { saraf_transactions: serverSarafRows });
    await expect(page.locator('#sarafTransactionCurrency')).toHaveCount(0);
    await expect(page.locator('#sarafUsdSummary')).toBeVisible();
    await expect(page.locator('#sarafUsdSummary')).toContainText('در این دستگاه می‌مانند');
    await expect(page.locator('#sarafTransactionsBody')).toContainText('دالر · محلی');
    await expect(page.locator('#syncText')).toContainText('UNSUPPORTED_CURRENCY');
    await expect.poll(async () => page.evaluate(() => {
      const rows = JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]');
      return rows.find((row) => row.id === 's-usd')?._pending_sync;
    })).toBe(true);
    expect(observedWrites).toEqual([]);
    await setOneDayRange(page, 'saraf');

    await page.evaluate(() => { window.print = () => {}; });
    await page.locator('#btnPrintSarafStatement').click();
    const printSheet = page.locator('#partnerStatementPrint');
    await expect(printSheet).toBeVisible();
    await expect(printSheet.locator('tbody tr')).toHaveCount(3);
    await expect(printSheet).toContainText('مانده در بازه');
    await expect(printSheet).toContainText('700');
    await expect(printSheet).toContainText('70');
    await expect(printSheet).not.toContainText('بیرون بازه');
    await page.emulateMedia({ media: 'print' });
    await expect(printSheet).toHaveCSS('display', 'block');
    await expect(page.locator('.app-container')).toHaveCSS('display', 'none');
    await page.emulateMedia({ media: 'screen' });

    const downloadPromise = page.waitForEvent('download');
    await page.locator('#btnSaveSarafStatement').click();
    const download = await downloadPromise;
    const csv = await readFile(await download.path(), 'utf8');
    expect(csv).toContain('"2026-10-30"');
    expect(csv).toContain('"دالر · محلی و همگام‌نشده"');
    expect(csv).not.toContain('"1000"');
  });
}
