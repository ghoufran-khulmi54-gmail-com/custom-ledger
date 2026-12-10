import { expect, test } from '@playwright/test';

const user = {
  id: 'saved-period-browser-fixture',
  email: 'saved-period-fixture@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

test('named Shamsi ranges can be saved, reused, renamed, deleted, and reloaded', async ({ page }) => {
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
      access_token: 'saved-period-browser-fixture-token',
      refresh_token: 'saved-period-browser-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
  }, user);
  await page.goto('/?view=daily');
  await expect(page.locator('#remittanceCashSavedPeriodSelect')).toBeVisible();

  await page.locator('#remittanceCashPeriodStartShamsi').fill('1405/08/08');
  await page.locator('#remittanceCashPeriodEndShamsi').fill('1405/08/09');
  await page.locator('#remittanceCashSavedPeriodName').fill('تسویه آزمایشی');
  await page.getByRole('button', { name: 'ذخیرهٔ بازه' }).click();
  await expect(page.locator('#remittanceCashSavedPeriodSelect option')).toHaveCount(2);
  await expect(page.locator('#remittanceCashSavedPeriodSelect')).toHaveValue(/.+/);

  const persisted = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_remittance_cash_saved_periods')));
  expect(persisted).toHaveLength(1);
  expect(persisted[0]).toMatchObject({
    name: 'تسویه آزمایشی',
    start: '2026-10-30',
    end: '2026-10-31',
  });

  await page.reload();
  const select = page.locator('#remittanceCashSavedPeriodSelect');
  await expect(select.locator('option')).toHaveCount(2);
  await select.selectOption({ label: 'تسویه آزمایشی' });
  await expect(page.locator('#remittanceCashPeriodStartShamsi')).toHaveValue('1405/08/08');
  await expect(page.locator('#remittanceCashPeriodEndShamsi')).toHaveValue('1405/08/09');
  await expect(page.locator('#remittanceCashPeriodLabel')).toContainText('8 عقرب 1405');

  await page.locator('#remittanceCashSavedPeriodName').fill('تسویه نهایی');
  await page.getByRole('button', { name: 'تغییر نام' }).click();
  await expect(select.locator('option')).toContainText(['انتخاب بازه', 'تسویه نهایی']);
  await expect(page.locator('#remittanceCashSavedPeriodName')).toHaveValue('تسویه نهایی');

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'حذف بازه' }).click();
  await expect(select.locator('option')).toHaveCount(1);
  await expect(page.evaluate(() => localStorage.getItem('gomrok_remittance_cash_saved_periods'))).resolves.toBe('[]');
});
