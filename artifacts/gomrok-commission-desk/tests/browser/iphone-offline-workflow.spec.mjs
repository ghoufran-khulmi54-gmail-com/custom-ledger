import { expect, test } from '@playwright/test';

const fixtureUser = {
  id: 'iphone-offline-workflow-fixture',
  email: 'iphone-offline@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

test('online sign-in prepares the shell, queues a local record offline, and syncs it after reconnect', async ({ page, context }) => {
  test.setTimeout(90_000);
  const writes = [];
  const serverRows = [];
  const browserErrors = [];
  page.on('pageerror', (error) => browserErrors.push(error.message));
  const session = {
    access_token: 'iphone-offline-fixture-access',
    refresh_token: 'iphone-offline-fixture-refresh',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: fixtureUser,
  };

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/token') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(session) });
    }
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtureUser) });
    }
    if (!url.pathname.startsWith('/rest/v1/')) return route.abort();
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
      const table = url.pathname.split('/').at(-1);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(table === 'truck_commissions' ? serverRows : []),
      });
    }

    const payload = JSON.parse(request.postData() || '{}');
    const payloadRows = Array.isArray(payload) ? payload : [payload];
    writes.push({ method: request.method(), table: url.pathname.split('/').at(-1), payloadRows });
    const saved = { ...payloadRows[0], id: payloadRows[0].id || 'offline-fixture-server-row', sync_revision: 1 };
    if (url.pathname.endsWith('/truck_commissions')) serverRows.push(saved);
    return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(saved) });
  });

  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto('/login.html');
  await page.locator('#email').fill(fixtureUser.email);
  await page.locator('#password').fill('fixture-only-password');
  await page.locator('#submit').click();
  await expect(page).toHaveURL(/index\.html/);
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect.poll(() => page.evaluate(() =>
    Boolean(JSON.parse(localStorage.getItem('gomrok_last_verified_access') || 'null')?.user?.id),
  )).toBe(true);

  // The first navigation after login may happen before clients.claim reaches
  // the new document; a normal reload confirms the installed worker controls it.
  await page.reload();
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect.poll(() => page.evaluate(async () => {
    const cacheNames = await caches.keys();
    const workerControlsPage = Boolean(navigator.serviceWorker.controller);
    const shellCached = Boolean(await caches.match(new URL('./index.html', document.baseURI).href));
    return { hasCache: cacheNames.some((name) => name.startsWith('gomrok-commission-desk-')), workerControlsPage, shellCached };
  })).toMatchObject({ hasCache: true, workerControlsPage: true, shellCached: true });

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#syncBadge')).toHaveClass(/offline/);

  await page.locator('#btnNewRecord').click();
  await expect(page.locator('#recordModal')).toHaveClass(/open/);
  await page.locator('#inpPlateNumber').fill('OFFLINE-FIXTURE-130');
  await page.locator('#inpCustomerName').fill('مشتری آزمایشی آفلاین');
  await page.locator('#inpPreEntryDateShamsi').fill('1405/08/16');
  await page.locator('#btnSaveRecord').click();

  await expect(page.locator('#recordModal')).not.toHaveClass(/open/);
  const locallyQueued = await page.evaluate(() => {
    const records = JSON.parse(localStorage.getItem('gomrok_records') || '[]');
    return records.find((record) => record.plate_number === 'OFFLINE-FIXTURE-130');
  });
  expect(locallyQueued).toMatchObject({
    plate_number: 'OFFLINE-FIXTURE-130',
    customer_name: 'مشتری آزمایشی آفلاین',
    _pending_sync: true,
  });
  expect(writes).toEqual([]);

  await context.setOffline(false);
  await expect.poll(() => writes.some((write) =>
    write.table === 'truck_commissions' &&
    write.payloadRows.some((row) => row.plate === 'OFFLINE-FIXTURE-130'),
  ), { timeout: 20_000 }).toBe(true);
  await expect(page.locator('#dashboardPendingCount')).toHaveText('0', { timeout: 20_000 });
  await expect(page.locator('#syncBadge')).toHaveClass(/online/);
  expect(serverRows.filter((row) => row.plate === 'OFFLINE-FIXTURE-130')).toHaveLength(1);

  const syncedLocal = await page.evaluate(() => {
    const records = JSON.parse(localStorage.getItem('gomrok_records') || '[]');
    return records.find((record) => record.plate_number === 'OFFLINE-FIXTURE-130');
  });
  expect(syncedLocal?._pending_sync).toBe(false);
  const vehicleWrites = writes.filter((write) => write.table === 'truck_commissions');
  expect(vehicleWrites).toHaveLength(1);
  expect(vehicleWrites[0].payloadRows[0].plate).toBe('OFFLINE-FIXTURE-130');
  expect(browserErrors).toEqual([]);
});
