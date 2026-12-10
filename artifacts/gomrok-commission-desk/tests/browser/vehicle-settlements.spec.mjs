import { expect, test } from '@playwright/test';

const user = {
  id: 'settlement-mobile-browser-fixture',
  email: 'settlement-mobile-fixture@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

test('mobile settlements render correctly and the settings sync button starts a sync', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const pageErrors = [];
  const restRequests = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const remittance = {
    id: 'mobile-remittance',
    remittance_number: 'R-MOBILE-001',
    remittance_date: '2026-11-01',
    total_amount: 1000,
    _pending_sync: false,
  };
  const record = {
    id: 'mobile-vehicle',
    remittance_id: remittance.id,
    plate_number: 'MOBILE-SETTLEMENT-001',
    customer_name: 'Mobile customer',
    truck_commission: '1000',
    license_fee: '0',
    driver_balance: '0',
    loading_cost: '0',
    border_expense: '0',
    staff_expense: '0',
    unloading_expense: '0',
    _pending_sync: false,
  };
  const remoteFixtures = {
    truck_commissions: [record],
    remittances: [remittance],
  };
  let failDailyTransactions = false;
  let failDailyRevisionCheck = false;
  let failDailyVehicleForeignKey = false;
  let failPayoutGroupColumn = false;
  let failWriteTable = '';
  const postPayloads = [];
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      restRequests.push({ path: url.pathname, method: route.request().method() });
      const table = url.pathname.split('/').at(-1);
      if (route.request().method() === 'POST') {
        postPayloads.push({ table, payload: route.request().postDataJSON() });
      }
      if (failWriteTable === table && route.request().method() === 'POST') {
        return route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ code: '42501', message: 'permission denied' }),
        });
      }
      if (failPayoutGroupColumn && table === 'daily_transactions' &&
          route.request().method() === 'POST') {
        const payload = route.request().postDataJSON();
        if (Object.prototype.hasOwnProperty.call(payload, 'payout_group_id')) {
          return route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({
              code: '42703',
              message: 'column daily_transactions.payout_group_id does not exist',
            }),
          });
        }
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            ...payload,
            id: payload.id || 'f0000000-0000-4000-8000-000000000008',
            sync_revision: 1,
          }),
        });
      }
      if (failDailyRevisionCheck && table === 'daily_transactions' &&
          url.searchParams.get('select') === 'sync_revision') {
        return route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ code: '42501', message: 'permission denied' }),
        });
      }
      if (failDailyVehicleForeignKey && table === 'daily_transactions' &&
          route.request().method() === 'POST') {
        return route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            code: '23503',
            constraint: 'daily_transactions_vehicle_id_fkey',
            details: 'Key (vehicle_id)=(private-test-id) is not present in table "truck_commissions".',
            message: 'insert or update on table "daily_transactions" violates foreign key constraint',
          }),
        });
      }
      if (failDailyTransactions && table === 'daily_transactions' &&
          url.searchParams.get('select') !== 'sync_revision') {
        return route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ code: '42501', message: 'permission denied' }),
        });
      }
      if (route.request().method() === 'POST' && table === 'truck_commissions' &&
          route.request().postDataJSON()?.plate === 'RELINK-REM-001') {
        const payload = route.request().postDataJSON();
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            ...payload,
            id: 'f0000000-0000-4000-8000-000000000001',
            sync_revision: 1,
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(remoteFixtures[table] || []),
      });
    }
    return route.abort();
  });
  await page.addInitScript(({ fixtureUser, fixtureRecord, fixtureRemittance }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'settlement-mobile-fixture-token',
      refresh_token: 'settlement-mobile-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    if (!localStorage.getItem('gomrok_records')) {
      localStorage.setItem('gomrok_records', JSON.stringify([fixtureRecord]));
    }
    if (!localStorage.getItem('gomrok_remittances')) {
      localStorage.setItem('gomrok_remittances', JSON.stringify([fixtureRemittance]));
    }
  }, { fixtureUser: user, fixtureRecord: record, fixtureRemittance: remittance });

  await page.goto('/?view=settlements');
  await expect(page.locator('#settlementsView')).toBeVisible();
  await expect(page.locator('#vehicleSettlementsTableContainer')).toBeHidden();
  const card = page.locator('#vehicleSettlementsMobile .settlement-mobile-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('MOBILE-SETTLEMENT-001');
  await expect(card).toContainText('حساب حواله و صراف');
  await expect(card).toContainText('حساب مشتری جداگانه');
  await expect.poll(() => page.locator('#syncText').textContent()).toBe('همگام با سرور');
  const requestsBeforeManualSync = restRequests.length;
  await page.locator('#btnOpenSettingsMobile').click();
  await expect(page.locator('#settingsModal')).toBeVisible();
  await page.locator('#btnSyncNowSettings').click();
  await expect.poll(() => restRequests.length).toBeGreaterThan(requestsBeforeManualSync);
  await expect(page.locator('#toastContainer')).toContainText('همگام‌سازی با موفقیت انجام شد.');
  failDailyTransactions = true;
  await page.locator('#btnSyncNowSettings').click();
  await expect(page.locator('#syncText')).toContainText('دفتر روزانه و مصرف سرحدی');
  await expect(page.locator('#syncText')).toContainText('daily_transactions: 42501');
  failDailyTransactions = false;
  failDailyRevisionCheck = true;
  await page.locator('#btnSyncNowSettings').click();
  await expect(page.locator('#syncText')).toContainText('جدول daily_transactions ناکام شد (کد 42501)');
  expect(restRequests.some((request) => request.method !== 'GET')).toBe(false);
  expect(pageErrors).toEqual([]);

  failDailyTransactions = false;
  failDailyRevisionCheck = false;
  failWriteTable = 'remittances';
  remoteFixtures.remittances = [];
  await page.evaluate(() => {
    const remittances = JSON.parse(localStorage.getItem('gomrok_remittances') || '[]');
    remittances[0] = { ...remittances[0], _pending_sync: true, _sync_base_revision: null };
    localStorage.setItem('gomrok_remittances', JSON.stringify(remittances));
  });
  await page.reload();
  await expect(page.locator('#syncText')).toContainText('remittances: 42501');

  failWriteTable = 'truck_commissions';
  remoteFixtures.remittances = [remittance];
  remoteFixtures.truck_commissions = [record];
  await page.evaluate(() => {
    const records = JSON.parse(localStorage.getItem('gomrok_records') || '[]');
    records.push({
      ...records[0],
      id: 'offline-parent-write-failure',
      plate_number: 'PARENT-WRITE-FAIL-001',
      remittance_id: null,
      remittance_number: '',
      _pending_sync: true,
      _sync_base_revision: null,
    });
    localStorage.setItem('gomrok_records', JSON.stringify(records));
    const remittances = JSON.parse(localStorage.getItem('gomrok_remittances') || '[]');
    remittances[0] = { ...remittances[0], _pending_sync: false };
    delete remittances[0]._sync_conflict;
    localStorage.setItem('gomrok_remittances', JSON.stringify(remittances));
  });
  await page.reload();
  await expect(page.locator('#syncText')).toContainText('truck_commissions: 42501');

  failWriteTable = 'saraf_transactions';
  await page.evaluate(() => {
    const records = JSON.parse(localStorage.getItem('gomrok_records') || '[]');
    localStorage.setItem('gomrok_records', JSON.stringify(
      records.filter((row) => row.id !== 'offline-parent-write-failure'),
    ));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([{
      id: 'offline-saraf-date',
      transaction_type: 'advance',
      amount: 100,
      transaction_date: '۱۴۰۵/۰۸/۱۳',
      vehicle_id: null,
      remittance_id: null,
      description: 'offline sync fixture',
      _pending_sync: true,
      _sync_base_revision: null,
    }]));
  });
  await page.reload();
  await expect(page.locator('#syncText')).toContainText('saraf_transactions: 42501');
  expect(postPayloads.find((request) => request.table === 'saraf_transactions')?.payload.transaction_date)
    .toBe('2026-11-04');

  failWriteTable = 'daily_transactions';
  await page.evaluate(() => {
    localStorage.setItem('gomrok_saraf_transactions', '[]');
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([{
      id: 'offline-daily-date',
      transaction_type: 'income',
      category: 'daily_income',
      partner_id: null,
      customer_invoice_id: null,
      amount: 200,
      transaction_date: '۱۴۰۵/۰۸/۱۳',
      description: 'offline sync fixture',
      _pending_sync: true,
      _sync_base_revision: null,
    }]));
  });
  await page.reload();
  await expect(page.locator('#syncText')).toContainText('daily_transactions: 42501');
  expect(postPayloads.find((request) => request.table === 'daily_transactions')?.payload.transaction_date)
    .toBe('2026-11-04');
  failWriteTable = '';

  const dailyPostCountBeforeMissingParent = postPayloads.filter((request) =>
    request.table === 'daily_transactions').length;
  await page.evaluate(() => {
    const transactions = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    transactions[0] = {
      ...transactions[0],
      vehicle_id: 'f0000000-0000-4000-8000-000000000099',
      _pending_sync: true,
    };
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify(transactions));
  });
  await page.reload();
  await expect(page.locator('#syncText')).toContainText('daily_transactions: VEHICLE_PENDING');
  await page.locator('#btnOpenSettingsMobile').click();
  await page.locator('#btnSyncNowSettings').click();
  await expect(page.locator('#syncText')).toContainText('daily_transactions: VEHICLE_PENDING');
  await expect(page.locator('#syncText')).toContainText('موتر پیوندشده هنوز با سرور همگام نشده');
  expect(postPayloads.filter((request) => request.table === 'daily_transactions')).toHaveLength(
    dailyPostCountBeforeMissingParent,
  );

  failDailyVehicleForeignKey = true;
  const syncedVehicleParent = {
    ...record,
    id: 'f0000000-0000-4000-8000-000000000003',
    plate_number: 'SYNCED-PARENT-001',
    _pending_sync: false,
  };
  remoteFixtures.truck_commissions = [record, syncedVehicleParent];
  await page.evaluate((parentId) => {
    const transactions = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    transactions[0] = { ...transactions[0], vehicle_id: parentId, _pending_sync: true };
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify(transactions));
  }, syncedVehicleParent.id);
  await page.reload();
  await expect(page.locator('#syncText'))
    .toContainText('daily_transactions: 23503 (پیوند موتر در سرور پیدا نشد)');
  await expect(page.locator('#syncText')).not.toContainText('private-test-id');
  failDailyVehicleForeignKey = false;

  const canonicalRemittance = {
    ...remittance,
    id: 'f0000000-0000-4000-8000-000000000002',
    sync_revision: 1,
    _pending_sync: false,
  };
  remoteFixtures.remittances = [canonicalRemittance];
  remoteFixtures.truck_commissions = [];
  await page.evaluate(() => {
    const records = JSON.parse(localStorage.getItem('gomrok_records') || '[]');
    const template = records[0] || {};
    localStorage.setItem('gomrok_records', JSON.stringify([{
      ...template,
      id: 'offline-remittance-relink',
      plate_number: 'RELINK-REM-001',
      remittance_id: 'stale-local-remittance-id',
      remittance_number: 'R-MOBILE-001',
      remittance_date: '2026-11-01',
      _pending_sync: true,
      _sync_base_revision: null,
    }]));
    localStorage.setItem('gomrok_remittances', '[]');
    localStorage.setItem('gomrok_daily_transactions', '[]');
    localStorage.setItem('gomrok_saraf_transactions', '[]');
  });
  await page.reload();
  await expect(page.locator('#syncText')).toContainText('همگام با سرور');
  const relinkedVehicleUpload = postPayloads.find((request) =>
    request.table === 'truck_commissions' && request.payload.plate === 'RELINK-REM-001');
  expect(relinkedVehicleUpload?.payload.remittance_id).toBe(canonicalRemittance.id);

  failPayoutGroupColumn = true;
  await page.evaluate(() => {
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([{
      id: 'f0000000-0000-4000-8000-000000000009',
      transaction_type: 'expense',
      category: 'border_consumption',
      amount: 25,
      transaction_date: '2026-11-04',
      description: 'older database schema fixture',
      _pending_sync: true,
      _sync_base_revision: null,
    }]));
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return rows.find((row) => row.description === 'older database schema fixture')?._pending_sync;
  })).toBe(false);
  await expect(page.locator('#syncText')).not.toContainText('daily_transactions:');
  const olderSchemaExpense = postPayloads.find((request) =>
    request.table === 'daily_transactions' &&
    request.payload.description === 'older database schema fixture');
  expect(olderSchemaExpense).toBeTruthy();
  expect(olderSchemaExpense.payload).not.toHaveProperty('payout_group_id');
});
