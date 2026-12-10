import { expect, test } from '@playwright/test';

const user = {
  id: 'remittance-cash-print-fixture',
  email: 'remittance-cash-print@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

test('dedicated print action isolates the selected remittance cash report', async ({ page }) => {
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }
    return route.abort();
  });
  await page.addInitScript((fixtureUser) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'remittance-cash-print-fixture-token',
      refresh_token: 'remittance-cash-print-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    window.print = () => {
      window.__printCalled = true;
      window.__printModeAtCall = document.body.classList.contains('print-remittance-cash-report');
    };
  }, user);
  await page.goto('/?view=daily');
  await expect(page.locator('#btnPrintRemittanceCashReport')).toBeVisible();
  await expect(page.locator('#remittanceCashPeriodLabel')).not.toBeEmpty();

  await page.locator('#btnPrintRemittanceCashReport').click();

  expect(await page.evaluate(() => window.__printCalled)).toBe(true);
  expect(await page.evaluate(() => window.__printModeAtCall)).toBe(true);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#remittanceCashPeriodReports')).toBeVisible();
  expect(await page.locator('#dashboardView').evaluate((element) => getComputedStyle(element).display)).toBe('none');
  expect(await page.locator('#dailyPeriodReportsTitle').evaluate((element) => getComputedStyle(element.closest('section')).display)).toBe('none');
  await expect(page.locator('#remittanceCashPeriodLabel')).toBeVisible();

  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect.poll(() => page.evaluate(() =>
    document.body.classList.contains('print-remittance-cash-report'))).toBe(false);
});
