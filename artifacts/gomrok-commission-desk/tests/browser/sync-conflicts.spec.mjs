import { expect, test } from '@playwright/test';

const authorizedUser = {
  id: 'sync-conflict-dashboard-fixture',
  email: 'sync-conflict-dashboard@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

const conflictingTransactionId = '50000000-0000-4000-8000-000000000001';
const localTransaction = {
  id: conflictingTransactionId,
  transaction_type: 'expense',
  category: 'other',
  amount: 120,
  currency: 'AFN',
  transaction_date: '2026-11-02',
  description: 'Local version',
  sync_revision: 1,
  _sync_base_revision: 1,
  _pending_sync: true,
};
const remoteTransaction = {
  id: conflictingTransactionId,
  transaction_type: 'expense',
  category: 'other',
  amount: 90,
  currency: 'AFN',
  transaction_date: '2026-11-02',
  description: 'Server version',
  sync_revision: 2,
};
const latestRemoteTransaction = {
  ...remoteTransaction,
  amount: 100,
  description: 'Latest server version',
  sync_revision: 3,
};

const deletedVehicleId = '50000000-0000-4000-8000-000000000002';
const deletedVehicle = {
  id: deletedVehicleId,
  plate_number: 'DELETE-CONFLICT-01',
  container_number: 'DELETE-CONFLICT-CONT',
  customer_name: 'Delete conflict test',
  pre_entry_date: '2026-11-02',
  truck_commission: 1000,
  license_fee: 0,
  driver_balance: 0,
  loading_cost: 0,
  border_expense: 0,
  staff_expense: 0,
  unloading_expense: 0,
  sync_revision: 1,
  _sync_base_revision: 1,
  _pending_sync: true,
};

async function prepareDeletedVehicleConflict(page, {
  withDependencies = false,
  includeCustomerInvoice = withDependencies,
  failVehicleInsert = false,
  failDailyTransactionInsertOnce = false,
  failFreshVehicleRead = false,
  abortFreshVehicleRead = false,
} = {}) {
  const freshServerReads = [];
  const vehicleInsertRequests = [];
  const dailyTransactionInsertRequests = [];
  const trackingInsertRequests = [];
  const sarafTransactionInsertRequests = [];
  const customerInvoiceInsertRequests = [];
  let serverVehicle = null;
  const serverRows = {
    daily_transactions: [],
    clearance_tracking_cases: [],
    saraf_transactions: [],
    customer_invoices: [],
  };
  let rejectNextDailyTransactionInsert = failDailyTransactionInsertOnce;
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(authorizedUser),
      });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (url.pathname.endsWith('/truck_commissions') && route.request().method() === 'POST') {
        const payload = route.request().postDataJSON();
        vehicleInsertRequests.push(payload);
        if (failVehicleInsert) {
          return route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ code: 'TEST_INSERT_FAILURE', message: 'Vehicle insert rejected' }),
          });
        }
        serverVehicle = { ...payload, sync_revision: 1 };
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(serverVehicle),
        });
      }
      if (route.request().method() === 'POST' && table in serverRows) {
        const payload = route.request().postDataJSON();
        const insertedRows = {
          daily_transactions: dailyTransactionInsertRequests,
          clearance_tracking_cases: trackingInsertRequests,
          saraf_transactions: sarafTransactionInsertRequests,
          customer_invoices: customerInvoiceInsertRequests,
        }[table];
        insertedRows.push(payload);
        if (table === 'daily_transactions' && rejectNextDailyTransactionInsert) {
          rejectNextDailyTransactionInsert = false;
          return route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ code: 'TEST_INSERT_FAILURE', message: 'Daily transaction insert rejected' }),
          });
        }
        const savedRow = { ...payload, sync_revision: 1 };
        serverRows[table].push(savedRow);
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(savedRow),
        });
      }
      if (url.pathname.endsWith('/truck_commissions') &&
          url.searchParams.get('id') === `eq.${deletedVehicleId}`) {
        freshServerReads.push({ method: route.request().method(), query: url.search });
        if (abortFreshVehicleRead) return route.abort();
        if (failFreshVehicleRead) {
          return route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ code: 'TEST_READ_FAILURE', message: 'Vehicle read unavailable' }),
          });
        }
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(table === 'truck_commissions'
          ? (serverVehicle ? [serverVehicle] : [])
          : serverRows[table] || []),
      });
    }
    return route.abort();
  });

  const dailyTransaction = {
    id: '50000000-0000-4000-8000-000000000003',
    transaction_type: 'expense',
    category: 'other',
    amount: 50,
    currency: 'AFN',
    transaction_date: '2026-11-03',
    description: 'Vehicle-linked daily expense',
    vehicle_id: deletedVehicleId,
    _pending_sync: true,
  };
  const trackingCase = {
    id: '50000000-0000-4000-8000-000000000004',
    vehicle_id: deletedVehicleId,
    vehicle_plate: deletedVehicle.plate_number,
    container_number: deletedVehicle.container_number,
    status: 'in_progress',
    tracking_code: '50000000-0000-4000-8000-000000000005',
    archived: false,
    _pending_sync: true,
  };
  const sarafTransaction = {
    id: '50000000-0000-4000-8000-000000000006',
    transaction_type: 'advance',
    amount: 200,
    transaction_date: '2026-11-03',
    vehicle_id: deletedVehicleId,
    remittance_id: null,
    description: 'Vehicle-linked Saraf advance',
    _pending_sync: true,
  };
  const customerInvoice = {
    id: '50000000-0000-4000-8000-000000000007',
    invoice_number: 'RESTORE-INV-01',
    customer_name: deletedVehicle.customer_name,
    amount: 750,
    invoice_date: '2026-11-03',
    due_date: null,
    vehicle_id: deletedVehicleId,
    description: 'Vehicle-linked customer invoice',
    _pending_sync: true,
  };

  await page.addInitScript(({
    fixtureUser, vehicle, includeDependencies, includeCustomerInvoice, transaction, tracking, saraf, invoice,
  }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'deleted-vehicle-conflict-token',
      refresh_token: 'deleted-vehicle-conflict-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([vehicle]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_partner_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify(includeDependencies ? [saraf] : []));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify(includeDependencies ? [transaction] : []));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify(includeCustomerInvoice ? [invoice] : []));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([]));
    localStorage.setItem('gomrok_clearance_tracking_cases', JSON.stringify(includeDependencies ? [tracking] : []));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, {
    fixtureUser: authorizedUser,
    vehicle: deletedVehicle,
    includeDependencies: withDependencies,
    includeCustomerInvoice,
    transaction: dailyTransaction,
    tracking: trackingCase,
    saraf: sarafTransaction,
    invoice: customerInvoice,
  });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(page.locator('#dashboardPendingCount')).not.toHaveText('0');

  const resolveButton = page.getByRole('button', { name: 'حل 1 تعارض همگام‌سازی' });
  await expect(resolveButton).toBeVisible();
  await resolveButton.click();
  const dialog = page.getByRole('dialog', { name: 'تعارض همگام‌سازی' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('نسخهٔ سرور حذف شده است');
  await expect(dialog.getByRole('button', { name: 'پذیرفتن حذف سرور' })).toBeVisible();
  return {
    dialog,
    freshServerReads,
    vehicleInsertRequests,
    dailyTransactionInsertRequests,
    trackingInsertRequests,
    sarafTransactionInsertRequests,
    customerInvoiceInsertRequests,
    serverRows,
    getServerVehicle: () => serverVehicle,
    dailyTransaction,
    trackingCase,
    sarafTransaction,
    customerInvoice,
  };
}

test('Saraf conflict compares its financial details and requires one explicit choice', async ({ page }) => {
  await page.goto('/login.html');
  await page.setContent('<!doctype html><html><body><div id="syncBadge" class="sync-badge"><span id="syncText">offline</span></div></body></html>');
  await page.addStyleTag({ url: '/app.css' });
  await page.evaluate(async () => {
    const { createSyncConflictUI } = await import('/sync-conflict-ui.js');
    window.testConflicts = [{
      collection: 'sarafTransactions',
      label: 'دفتر صراف',
      row: {
        id: 'saraf-transaction-1',
        transaction_type: 'advance',
        amount: 120,
        currency: 'AFN',
        transaction_date: '2026-11-02',
        description: 'پرداخت محلی',
        _pending_sync: true,
        _sync_base_revision: 1,
        _sync_conflict: {
          reason: 'remote_changed',
          remoteRow: {
            id: 'saraf-transaction-1',
            transaction_type: 'repayment',
            amount: 90,
            currency: 'USD',
            transaction_date: '2026-11-03',
            description: 'تسویهٔ سرور',
            sync_revision: 2,
          },
        },
      },
    }];
    window.testChoices = [];
    window.conflictUi = createSyncConflictUI({
      getConflicts: () => window.testConflicts,
      onResolve: async (_conflict, choice) => {
        window.testChoices.push(choice);
        window.testConflicts = [];
        return { ok: true, message: 'saved' };
      },
      showToast: () => {},
    });
    window.conflictUi.refresh();
  });

  const openButton = page.getByRole('button', { name: 'حل 1 تعارض همگام‌سازی' });
  await expect(openButton).toBeVisible();
  await openButton.click();
  const dialog = page.getByRole('dialog', { name: 'تعارض همگام‌سازی' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('هیچ نسخه‌ای خودکار انتخاب نمی‌شود');
  await expect(dialog).toContainText('فقط یک‌بار در یک دستگاه');
  await expect(dialog).toContainText('120');
  await expect(dialog).toContainText('90');
  const comparison = dialog.getByRole('table', { name: 'مقایسهٔ نسخهٔ این دستگاه و سرور برای دفتر صراف' });
  await expect(comparison.getByRole('columnheader')).toHaveText([
    'مورد', 'نسخهٔ این دستگاه', 'نسخهٔ سرور',
  ]);
  await expect(comparison).toContainText('نوع ثبت');
  await expect(comparison).toContainText('تاریخ ثبت');
  await expect(comparison).toContainText('شرح');
  await expect(comparison).toContainText('پیش‌پرداخت یا قرض صراف');
  await expect(comparison).toContainText('تسویه از حواله');
  await expect(comparison).toContainText('پرداخت محلی');
  await expect(comparison).toContainText('تسویهٔ سرور');
  await expect(dialog.getByRole('button', { name: 'استفاده از نسخهٔ سرور' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'نگهداشتن نسخهٔ این دستگاه' })).toBeVisible();

  await dialog.getByRole('button', { name: 'نگهداشتن نسخهٔ این دستگاه' }).click();
  await expect(dialog).toBeHidden();
  await expect(openButton).toBeHidden();
  expect(await page.evaluate(() => window.testChoices)).toEqual(['local']);
});

test('clearance comparison leaves matching public tracking settings unchanged', async ({ page }) => {
  const trackingCode = '70000000-0000-4000-8000-000000000022';
  await page.goto('/login.html');
  await page.setContent('<!doctype html><html lang="fa" dir="rtl"><body><div id="trackingRoot"></div></body></html>');
  await page.addStyleTag({ url: '/app.css' });
  await page.evaluate(async (sameTrackingCode) => {
    const { createClearanceTrackingView } = await import('/clearance-tracking-view.js');
    const vehicle = {
      id: '70000000-0000-4000-8000-000000000020',
      plate_number: 'TRACK-SAME-01',
      container_number: 'TRACK-SAME-CONT',
      customer_name: 'Tracking comparison fixture',
    };
    const localCase = {
      id: '70000000-0000-4000-8000-000000000021',
      vehicle_id: vehicle.id,
      vehicle_plate: vehicle.plate_number,
      container_number: vehicle.container_number,
      status: 'in_progress',
      tracking_code: sameTrackingCode,
      archived: false,
      _sync_conflict: {
        remoteRow: {
          id: '70000000-0000-4000-8000-000000000021',
          vehicle_id: vehicle.id,
          vehicle_plate: vehicle.plate_number,
          container_number: vehicle.container_number,
          status: 'action_required',
          tracking_code: sameTrackingCode,
          archived: false,
        },
      },
    };
    window.trackingConflictView = createClearanceTrackingView({
      root: document.getElementById('trackingRoot'),
      getVehicles: () => [vehicle],
      getCases: () => [localCase],
      getPublicUrl: (code) => `https://tracking.example/${code}`,
    });
  }, trackingCode);

  const card = page.locator('.clearance-case').filter({ hasText: 'TRACK-SAME-01' });
  const comparison = card.getByRole('table', { name: 'مقایسهٔ نسخهٔ این دستگاه و سرور' });
  const codeRow = comparison.getByRole('row', { name: /کد پیگیری عمومی/ });
  const archiveRow = comparison.getByRole('row', { name: /وضعیت بایگانی/ });
  const publicStatusRow = comparison.getByRole('row', { name: /اثر بر پیوند عمومی/ });

  await expect(codeRow.locator('td')).toHaveText([trackingCode, trackingCode]);
  await expect(codeRow).not.toContainText('تغییر کرده');
  await expect(archiveRow.locator('td')).toHaveText(['فعال', 'فعال']);
  await expect(archiveRow).not.toContainText('تغییر کرده');
  await expect(publicStatusRow.locator('td')).toHaveText([
    'فعال؛ پیوند عمومی قابل استفاده',
    'فعال؛ پیوند عمومی قابل استفاده',
  ]);
  await expect(publicStatusRow).not.toContainText('تغییر کرده');
});

test('long conflict dialog keeps the last choice usable on a short mobile screen and restores focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 360 });
  await page.goto('/login.html');
  await page.setContent('<!doctype html><html><body><div id="syncBadge" class="sync-badge"><span id="syncText">offline</span></div></body></html>');
  await page.addStyleTag({ url: '/app.css' });
  await page.evaluate(async () => {
    const { createSyncConflictUI } = await import('/sync-conflict-ui.js');
    window.testConflicts = Array.from({ length: 6 }, (_, index) => ({
      collection: 'dailyTransactions',
      label: 'دفتر روزانه',
      row: {
        id: `transaction-${index + 1}`,
        amount: 120 + index,
        description: `Local entry ${index + 1}`,
        _sync_conflict: {
          reason: 'remote_changed',
          remoteRow: {
            id: `transaction-${index + 1}`,
            amount: 90 + index,
            description: `Server entry ${index + 1}`,
            sync_revision: 2,
          },
        },
      },
    }));
    window.testChoices = [];
    window.conflictUi = createSyncConflictUI({
      getConflicts: () => window.testConflicts,
      onResolve: async (conflict, choice) => {
        window.testChoices.push({ id: conflict.row.id, choice });
        return { ok: true, message: 'saved' };
      },
      showToast: () => {},
    });
    window.conflictUi.refresh();
  });

  const openButton = page.getByRole('button', { name: 'حل 6 تعارض همگام‌سازی' });
  await openButton.click();
  const dialog = page.getByRole('dialog', { name: 'تعارض همگام‌سازی' });
  await expect(dialog).toBeVisible();
  const comparisons = dialog.locator('.settings-note');
  await expect(comparisons).toHaveCount(6);
  const lastComparison = comparisons.nth(5);
  await expect(lastComparison).toContainText('Local entry 6');
  await expect(lastComparison).toContainText('Server entry 6');

  const dialogBody = dialog.locator('.sync-conflict-body');
  const lastChoice = lastComparison.getByRole('button', { name: 'نگهداشتن نسخهٔ این دستگاه' });
  await dialogBody.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(lastChoice).toBeInViewport({ ratio: 1 });
  await lastChoice.click();
  await expect.poll(() => page.evaluate(() => window.testChoices)).toEqual([
    { id: 'transaction-6', choice: 'local' },
  ]);

  await dialog.getByRole('button', { name: 'بستن' }).click();
  await expect(dialog).toBeHidden();
  await expect(openButton).toBeFocused();
});

test('sync creates a real revision conflict and choosing the server version resolves it', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  const freshServerReads = [];
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(authorizedUser),
      });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'daily_transactions' && url.searchParams.get('id') === `eq.${conflictingTransactionId}`) {
        freshServerReads.push({ method: route.request().method(), query: url.search });
      }
      const rows = table === 'daily_transactions' ? [remoteTransaction] : [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(rows),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, transaction }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'sync-conflict-fixture-token',
      refresh_token: 'sync-conflict-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_partner_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([transaction]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, { fixtureUser: authorizedUser, transaction: localTransaction });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  // The stale local base revision and newer server revision must conflict through
  // the app's startup sync, rather than being injected directly into the UI.
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');
  await expect(page.locator('#syncText')).toContainText('1 تعارض همگام‌سازی');
  await expect(page.locator('#syncBadge')).not.toHaveClass(/online/);

  const resolveButton = page.getByRole('button', { name: 'حل 1 تعارض همگام‌سازی' });
  await expect(resolveButton).toBeVisible();
  await resolveButton.click();
  const dialog = page.getByRole('dialog', { name: 'تعارض همگام‌سازی' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('120');
  await expect(dialog).toContainText('90');

  await dialog.getByRole('button', { name: 'استفاده از نسخهٔ سرور' }).click();
  await expect.poll(() => freshServerReads.length).toBe(1);
  expect(freshServerReads[0]).toEqual({
    method: 'GET',
    query: `?select=*&id=eq.${conflictingTransactionId}`,
  });
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('0');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'حل 1 تعارض همگام‌سازی' })).toBeHidden();

  const savedTransaction = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .find((row) => row.id === '50000000-0000-4000-8000-000000000001'),
  );
  expect(savedTransaction).toMatchObject({
    amount: 90,
    description: 'Server version',
    sync_revision: 2,
    _sync_base_revision: 2,
    _pending_sync: false,
  });
  expect(savedTransaction).not.toHaveProperty('_sync_conflict');
});

test('resolving a Saraf revision conflict stores the selected version in history', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  const sarafId = '50000000-0000-4000-8000-000000000008';
  const localSaraf = {
    id: sarafId,
    transaction_type: 'advance',
    amount: 120,
    transaction_date: '2026-11-02',
    description: 'پرداخت محلی',
    sync_revision: 1,
    _sync_base_revision: 1,
    _pending_sync: true,
  };
  const remoteSaraf = {
    id: sarafId,
    transaction_type: 'repayment',
    amount: 90,
    transaction_date: '2026-11-03',
    description: 'تسویهٔ سرور',
    sync_revision: 2,
  };
  const freshSarafReads = [];
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(authorizedUser),
      });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'saraf_transactions' && route.request().method() === 'GET' &&
          url.searchParams.get('id') === `eq.${sarafId}`) {
        freshSarafReads.push({ method: route.request().method(), query: url.search });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(table === 'saraf_transactions' ? [remoteSaraf] : []),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, transaction }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'saraf-conflict-fixture-token',
      refresh_token: 'saraf-conflict-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_partner_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([transaction]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, { fixtureUser: authorizedUser, transaction: localSaraf });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await page.getByRole('button', { name: 'حل 1 تعارض همگام‌سازی' }).click();
  const dialog = page.getByRole('dialog', { name: 'تعارض همگام‌سازی' });
  await expect(dialog).toContainText('پرداخت محلی');
  await expect(dialog).toContainText('تسویهٔ سرور');
  await dialog.getByRole('button', { name: 'استفاده از نسخهٔ سرور' }).click();
  await expect.poll(() => freshSarafReads.length).toBe(1);
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');

  const auditEvents = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_audit_events') || '[]'),
  );
  expect(auditEvents).toContainEqual(expect.objectContaining({
    action: 'RESOLVE',
    entity: 'saraf_transactions',
    record_id: sarafId,
    summary: expect.stringContaining('نسخهٔ سرور انتخاب شد'),
  }));
  expect(auditEvents.find((event) => event.action === 'RESOLVE').summary)
    .toContain('مبلغ 90');
  expect(auditEvents.find((event) => event.action === 'RESOLVE').summary)
    .toContain('تسویه از حواله');
});

test('server choice keeps local data and refreshes the conflict when the server changes', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  const freshServerReads = [];
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(authorizedUser),
      });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      const isFreshConflictRead = table === 'daily_transactions' &&
        url.searchParams.get('id') === `eq.${conflictingTransactionId}`;
      if (isFreshConflictRead) {
        freshServerReads.push({ method: route.request().method(), query: url.search });
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([latestRemoteTransaction]),
        });
      }
      const rows = table === 'daily_transactions' ? [remoteTransaction] : [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(rows),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, transaction }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'sync-conflict-fixture-token',
      refresh_token: 'sync-conflict-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_partner_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([transaction]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, { fixtureUser: authorizedUser, transaction: localTransaction });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');

  const resolveButton = page.getByRole('button', { name: 'حل 1 تعارض همگام‌سازی' });
  await expect(resolveButton).toBeVisible();
  await resolveButton.click();
  const dialog = page.getByRole('dialog', { name: 'تعارض همگام‌سازی' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('120');
  await expect(dialog).toContainText('90');
  await expect(dialog).toContainText('Server version');

  await dialog.getByRole('button', { name: 'استفاده از نسخهٔ سرور' }).click();
  await expect.poll(() => freshServerReads.length).toBe(1);
  expect(freshServerReads[0]).toEqual({
    method: 'GET',
    query: `?select=*&id=eq.${conflictingTransactionId}`,
  });

  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('120');
  await expect(dialog).toContainText('100');
  await expect(dialog).toContainText('Latest server version');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');

  const preservedTransaction = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .find((row) => row.id === '50000000-0000-4000-8000-000000000001'),
  );
  expect(preservedTransaction).toMatchObject({
    amount: 120,
    description: 'Local version',
    _pending_sync: true,
    _sync_conflict: {
      reason: 'remote_changed',
      remoteRow: {
        amount: 100,
        description: 'Latest server version',
        sync_revision: 3,
      },
    },
  });
});

test('local choice preserves the device version when the server changes before its conditional update', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  const conditionalUpdates = [];
  const freshServerReads = [];
  let serverTransaction = remoteTransaction;
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(authorizedUser),
      });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      const isDailyTransaction = table === 'daily_transactions';
      const isTargetRow = url.searchParams.get('id') === `eq.${conflictingTransactionId}`;
      if (isDailyTransaction && route.request().method() === 'PATCH' && isTargetRow) {
        conditionalUpdates.push({
          query: url.search,
          payload: route.request().postDataJSON(),
        });
        // Simulate another device saving a newer revision after this app's list
        // read but before its compare-and-set update reaches the server.
        serverTransaction = latestRemoteTransaction;
        return route.fulfill({
          status: 204,
          body: '',
        });
      }
      if (isDailyTransaction && route.request().method() === 'GET' && isTargetRow) {
        freshServerReads.push({ method: route.request().method(), query: url.search });
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([serverTransaction]),
        });
      }
      const rows = isDailyTransaction ? [serverTransaction] : [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(rows),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, transaction }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'sync-conflict-fixture-token',
      refresh_token: 'sync-conflict-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_partner_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([transaction]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, { fixtureUser: authorizedUser, transaction: localTransaction });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');

  const resolveButton = page.getByRole('button', { name: 'حل 1 تعارض همگام‌سازی' });
  await expect(resolveButton).toBeVisible();
  await resolveButton.click();
  const dialog = page.getByRole('dialog', { name: 'تعارض همگام‌سازی' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Local version');
  await expect(dialog).toContainText('Server version');

  await dialog.getByRole('button', { name: 'نگهداشتن نسخهٔ این دستگاه' }).click();
  await expect.poll(() => conditionalUpdates.length).toBe(1);
  await expect.poll(() => freshServerReads.length).toBe(1);
  expect(conditionalUpdates[0]).toMatchObject({
    query: `?id=eq.${conflictingTransactionId}&sync_revision=eq.2&select=*`,
    payload: expect.objectContaining({
      amount: 120,
      description: 'Local version',
      sync_revision: 3,
    }),
  });
  expect(freshServerReads[0]).toEqual({
    method: 'GET',
    query: `?select=*&id=eq.${conflictingTransactionId}`,
  });

  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Local version');
  await expect(dialog).toContainText('Latest server version');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');

  const preservedTransaction = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .find((row) => row.id === '50000000-0000-4000-8000-000000000001'),
  );
  expect(preservedTransaction).toMatchObject({
    amount: 120,
    description: 'Local version',
    _pending_sync: true,
    _sync_conflict: {
      reason: 'remote_changed',
      remoteRow: {
        amount: 100,
        description: 'Latest server version',
        sync_revision: 3,
      },
    },
  });
});

test('sync cancels a queued remittance delete when server receipts still reference it', async ({ page }) => {
  const remittanceId = '50000000-0000-4000-8000-000000000021';
  const receipt = {
    id: '50000000-0000-4000-8000-000000000022',
    remittance_id: remittanceId,
    amount: 250,
    transaction_date: '2026-11-03',
    description: 'Recorded receipt',
    sync_revision: 1,
  };
  const remittance = {
    id: remittanceId,
    remittance_number: '1049',
    remittance_date: '2026-11-03',
    total_amount: 1000,
    sync_revision: 1,
  };
  const remittanceDeleteRequests = [];

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(authorizedUser),
      });
    }
    if (!url.pathname.startsWith('/rest/v1/')) return route.abort();

    const table = url.pathname.split('/').at(-1);
    if (table === 'remittances' && route.request().method() === 'DELETE') {
      remittanceDeleteRequests.push(route.request().url());
    }
    const rowsByTable = {
      remittances: [remittance],
      remittance_receipts: [receipt],
    };
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(rowsByTable[table] || []),
    });
  });

  await page.addInitScript(({ fixtureUser, deletedRemittanceId }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'remittance-receipt-delete-fixture-token',
      refresh_token: 'remittance-receipt-delete-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_remittance_deletes', JSON.stringify([deletedRemittanceId]));
    localStorage.setItem('gomrok_partner_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([]));
    localStorage.setItem('gomrok_clearance_tracking_cases', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, { fixtureUser: authorizedUser, deletedRemittanceId: remittanceId });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#syncText')).toContainText(
    'حذف 1 حواله به‌دلیل داشتن دریافت لغو شد',
  );
  expect(remittanceDeleteRequests).toEqual([]);
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_remittance_deletes') || '[]'),
  )).toEqual([]);
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_remittances') || '[]')
      .some((row) => row.id === '50000000-0000-4000-8000-000000000021'),
  )).toBe(true);
});

test('accepting a server vehicle deletion removes an unlinked local vehicle', async ({ page }) => {
  const { dialog, freshServerReads } = await prepareDeletedVehicleConflict(page);

  await dialog.getByRole('button', { name: 'پذیرفتن حذف سرور' }).click();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('0');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#toastContainer')).toContainText('حذف سرور پذیرفته شد؛ ثبت محلی موتر حذف شد.');
  await expect(page.getByRole('button', { name: 'حل 1 تعارض همگام‌سازی' })).toBeHidden();
  await expect.poll(() => freshServerReads.length).toBe(1);
  expect(freshServerReads[0].method).toBe('GET');

  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('gomrok_records') || '[]')))
    .toEqual([]);
});

test('a failed fresh server read preserves the vehicle and keeps the conflict open', async ({ page }) => {
  const { dialog, freshServerReads } = await prepareDeletedVehicleConflict(page, {
    failFreshVehicleRead: true,
  });

  await dialog.getByRole('button', { name: 'پذیرفتن حذف سرور' }).click();
  await expect.poll(() => freshServerReads.length).toBe(1);
  expect(freshServerReads[0].method).toBe('GET');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(page.locator('#dashboardPendingCount')).not.toHaveText('0');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('نسخهٔ سرور حذف شده است');
  await expect(page.locator('#toastContainer')).toContainText(
    'نسخهٔ تازهٔ سرور خوانده نشد؛ هیچ‌کدام از نسخه‌ها حذف نشد.',
  );

  const preservedVehicle = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_records') || '[]')
      .find((row) => row.id === '50000000-0000-4000-8000-000000000002'),
  );
  expect(preservedVehicle).toMatchObject({
    id: deletedVehicleId,
    plate_number: deletedVehicle.plate_number,
    _pending_sync: true,
    _sync_conflict: { remoteRow: null, reason: 'remote_deleted' },
  });
});

test('a network failure during the fresh server read preserves the vehicle conflict', async ({ page }) => {
  const { dialog, freshServerReads } = await prepareDeletedVehicleConflict(page, {
    abortFreshVehicleRead: true,
  });

  await dialog.getByRole('button', { name: 'پذیرفتن حذف سرور' }).click();
  await expect.poll(() => freshServerReads.length).toBe(1);
  expect(freshServerReads[0].method).toBe('GET');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(page.locator('#dashboardPendingCount')).not.toHaveText('0');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#toastContainer')).toContainText(
    'نسخهٔ تازهٔ سرور خوانده نشد؛ هیچ‌کدام از نسخه‌ها حذف نشد.',
  );

  const preservedVehicle = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_records') || '[]')
      .find((row) => row.id === '50000000-0000-4000-8000-000000000002'),
  );
  expect(preservedVehicle).toMatchObject({
    id: deletedVehicleId,
    plate_number: deletedVehicle.plate_number,
    _pending_sync: true,
    _sync_conflict: { remoteRow: null, reason: 'remote_deleted' },
  });
});

test('accepting a server vehicle deletion preserves dependent records', async ({ page }) => {
  const {
    dialog, freshServerReads, dailyTransaction, trackingCase, sarafTransaction, customerInvoice,
  } =
    await prepareDeletedVehicleConflict(page, { withDependencies: true });

  await dialog.getByRole('button', { name: 'پذیرفتن حذف سرور' }).click();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(page.locator('#dashboardPendingCount')).not.toHaveText('0');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#toastContainer')).toContainText(
    'این موتر ثبت‌های وابسته دارد؛ پیش از پذیرفتن حذف سرور، پیوند آن ثبت‌ها را بررسی کنید.',
  );
  expect(freshServerReads).toHaveLength(0);

  const savedData = await page.evaluate(() => ({
    vehicles: JSON.parse(localStorage.getItem('gomrok_records') || '[]'),
    dailyTransactions: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
    sarafTransactions: JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]'),
    customerInvoices: JSON.parse(localStorage.getItem('gomrok_customer_invoices') || '[]'),
    trackingCases: JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]'),
  }));
  expect(savedData.vehicles).toHaveLength(1);
  expect(savedData.vehicles[0]).toMatchObject({
    id: deletedVehicleId,
    _pending_sync: true,
    _sync_conflict: { remoteRow: null, reason: 'remote_deleted' },
  });
  expect(savedData.dailyTransactions).toContainEqual(expect.objectContaining({
    id: dailyTransaction.id,
    vehicle_id: deletedVehicleId,
  }));
  expect(savedData.sarafTransactions).toContainEqual(expect.objectContaining({
    id: sarafTransaction.id,
    vehicle_id: deletedVehicleId,
  }));
  expect(savedData.customerInvoices).toContainEqual(expect.objectContaining({
    id: customerInvoice.id,
    vehicle_id: deletedVehicleId,
  }));
  expect(savedData.trackingCases).toContainEqual(expect.objectContaining({
    id: trackingCase.id,
    vehicle_id: deletedVehicleId,
  }));
});

test('restoring a server-deleted vehicle inserts it and clears the conflict after confirmation', async ({ page }) => {
  const {
    dialog,
    vehicleInsertRequests,
    dailyTransactionInsertRequests,
    trackingInsertRequests,
    sarafTransactionInsertRequests,
    customerInvoiceInsertRequests,
    serverRows,
    dailyTransaction,
    trackingCase,
    sarafTransaction,
    customerInvoice,
  } = await prepareDeletedVehicleConflict(page, { withDependencies: true });

  await dialog.getByRole('button', { name: 'بازگرداندن ثبت این دستگاه' }).click();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('0');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#toastContainer')).toContainText(
    'ثبت این موتر دوباره در سرور ساخته و همگام شد.',
  );
  expect(vehicleInsertRequests).toHaveLength(1);
  expect(vehicleInsertRequests[0]).toMatchObject({
    id: deletedVehicleId,
    plate: deletedVehicle.plate_number,
    customer: deletedVehicle.customer_name,
  });
  expect(dailyTransactionInsertRequests).toHaveLength(1);
  expect(dailyTransactionInsertRequests[0]).toMatchObject({
    id: dailyTransaction.id,
    vehicle_id: deletedVehicleId,
  });
  expect(trackingInsertRequests).toHaveLength(1);
  expect(trackingInsertRequests[0]).toMatchObject({
    id: trackingCase.id,
    vehicle_id: deletedVehicleId,
  });
  expect(sarafTransactionInsertRequests).toHaveLength(1);
  expect(sarafTransactionInsertRequests[0]).toMatchObject({
    id: sarafTransaction.id,
    vehicle_id: deletedVehicleId,
  });
  expect(customerInvoiceInsertRequests).toHaveLength(1);
  expect(customerInvoiceInsertRequests[0]).toMatchObject({
    id: customerInvoice.id,
    vehicle_id: deletedVehicleId,
  });
  expect(serverRows.daily_transactions).toHaveLength(1);
  expect(serverRows.clearance_tracking_cases).toHaveLength(1);
  expect(serverRows.daily_transactions[0]).toMatchObject({
    id: dailyTransaction.id,
    vehicle_id: deletedVehicleId,
  });
  expect(serverRows.clearance_tracking_cases[0]).toMatchObject({
    id: trackingCase.id,
    vehicle_id: deletedVehicleId,
  });
  expect(serverRows.saraf_transactions).toHaveLength(1);
  expect(serverRows.saraf_transactions[0]).toMatchObject({
    id: sarafTransaction.id,
    vehicle_id: deletedVehicleId,
  });
  expect(serverRows.customer_invoices).toHaveLength(1);
  expect(serverRows.customer_invoices[0]).toMatchObject({
    id: customerInvoice.id,
    vehicle_id: deletedVehicleId,
  });

  const savedData = await page.evaluate(() => ({
    vehicles: JSON.parse(localStorage.getItem('gomrok_records') || '[]'),
    dailyTransactions: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
    sarafTransactions: JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]'),
    customerInvoices: JSON.parse(localStorage.getItem('gomrok_customer_invoices') || '[]'),
    trackingCases: JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]'),
  }));
  expect(savedData.vehicles).toHaveLength(1);
  expect(savedData.vehicles[0]).toMatchObject({
    id: deletedVehicleId,
    _sync_base_revision: 1,
    _pending_sync: false,
  });
  expect(savedData.vehicles[0]).not.toHaveProperty('_sync_conflict');
  expect(savedData.dailyTransactions).toHaveLength(1);
  expect(savedData.dailyTransactions[0]).toMatchObject({
    id: dailyTransaction.id,
    vehicle_id: deletedVehicleId,
    _pending_sync: false,
  });
  expect(savedData.trackingCases).toHaveLength(1);
  expect(savedData.trackingCases[0]).toMatchObject({
    id: trackingCase.id,
    vehicle_id: deletedVehicleId,
    _pending_sync: false,
  });
  expect(savedData.sarafTransactions).toHaveLength(1);
  expect(savedData.sarafTransactions[0]).toMatchObject({
    id: sarafTransaction.id,
    vehicle_id: deletedVehicleId,
    _pending_sync: false,
  });
  expect(savedData.customerInvoices).toHaveLength(1);
  expect(savedData.customerInvoices[0]).toMatchObject({
    id: customerInvoice.id,
    vehicle_id: deletedVehicleId,
    _pending_sync: false,
  });
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('0');
});

test('restoring a deleted vehicle keeps its linked customer invoice attached', async ({ page }) => {
  const {
    dialog,
    customerInvoiceInsertRequests,
    serverRows,
    customerInvoice,
  } = await prepareDeletedVehicleConflict(page, { includeCustomerInvoice: true });

  await dialog.getByRole('button', { name: 'بازگرداندن ثبت این دستگاه' }).click();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('0');
  await expect(dialog).toBeHidden();

  expect(customerInvoiceInsertRequests).toHaveLength(1);
  expect(customerInvoiceInsertRequests[0]).toMatchObject({
    id: customerInvoice.id,
    vehicle_id: deletedVehicleId,
  });
  expect(serverRows.customer_invoices).toHaveLength(1);
  expect(serverRows.customer_invoices[0]).toMatchObject({
    id: customerInvoice.id,
    vehicle_id: deletedVehicleId,
  });

  const savedInvoice = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_customer_invoices') || '[]')
      .find((invoice) => invoice.id === '50000000-0000-4000-8000-000000000007'),
  );
  expect(savedInvoice).toMatchObject({
    id: customerInvoice.id,
    vehicle_id: deletedVehicleId,
    _pending_sync: false,
  });
});

test('a dependent upload failure keeps its restored vehicle link queued for retry', async ({ page }) => {
  const {
    dialog,
    vehicleInsertRequests,
    dailyTransactionInsertRequests,
    trackingInsertRequests,
    sarafTransactionInsertRequests,
    customerInvoiceInsertRequests,
    serverRows,
    getServerVehicle,
    dailyTransaction,
    trackingCase,
    sarafTransaction,
    customerInvoice,
  } = await prepareDeletedVehicleConflict(page, {
    withDependencies: true,
    failDailyTransactionInsertOnce: true,
  });

  await dialog.getByRole('button', { name: 'بازگرداندن ثبت این دستگاه' }).click();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');
  await expect(dialog).toBeHidden();
  expect(vehicleInsertRequests).toHaveLength(1);
  expect(dailyTransactionInsertRequests).toHaveLength(1);
  expect(serverRows.daily_transactions).toHaveLength(0);
  expect(trackingInsertRequests).toHaveLength(1);
  expect(sarafTransactionInsertRequests).toHaveLength(1);
  expect(customerInvoiceInsertRequests).toHaveLength(1);

  const queuedData = await page.evaluate(() => ({
    vehicles: JSON.parse(localStorage.getItem('gomrok_records') || '[]'),
    dailyTransactions: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
    trackingCases: JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]'),
    sarafTransactions: JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]'),
    customerInvoices: JSON.parse(localStorage.getItem('gomrok_customer_invoices') || '[]'),
  }));
  expect(queuedData.vehicles).toContainEqual(expect.objectContaining({
    id: deletedVehicleId,
    _pending_sync: false,
  }));
  expect(queuedData.dailyTransactions).toContainEqual(expect.objectContaining({
    id: dailyTransaction.id,
    vehicle_id: deletedVehicleId,
    _pending_sync: true,
  }));
  for (const [collection, row] of [
    ['trackingCases', trackingCase],
    ['sarafTransactions', sarafTransaction],
    ['customerInvoices', customerInvoice],
  ]) {
    expect(queuedData[collection]).toContainEqual(expect.objectContaining({
      id: row.id,
      vehicle_id: deletedVehicleId,
      _pending_sync: false,
    }));
  }

  await page.locator('[data-sync-now]').first().click();
  await expect(page.locator('#dashboardPendingCount')).toHaveText('0');
  expect(dailyTransactionInsertRequests).toHaveLength(2);
  expect(dailyTransactionInsertRequests[1]).toMatchObject({
    id: dailyTransaction.id,
    vehicle_id: deletedVehicleId,
  });
  expect(serverRows.daily_transactions).toHaveLength(1);
  expect(serverRows.daily_transactions[0]).toMatchObject({
    id: dailyTransaction.id,
    vehicle_id: deletedVehicleId,
  });
  expect(getServerVehicle()).toMatchObject({ id: deletedVehicleId });
  expect(trackingInsertRequests).toHaveLength(1);
  expect(sarafTransactionInsertRequests).toHaveLength(1);
  expect(customerInvoiceInsertRequests).toHaveLength(1);

  const syncedData = await page.evaluate(() => ({
    dailyTransactions: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
  }));
  expect(syncedData.dailyTransactions).toContainEqual(expect.objectContaining({
    id: dailyTransaction.id,
    vehicle_id: deletedVehicleId,
    _pending_sync: false,
  }));
});

test('a rejected vehicle restore keeps the local row queued with a clear message', async ({ page }) => {
  const { dialog, vehicleInsertRequests } = await prepareDeletedVehicleConflict(page, {
    failVehicleInsert: true,
  });

  await dialog.getByRole('button', { name: 'بازگرداندن ثبت این دستگاه' }).click();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(page.locator('#dashboardPendingCount')).not.toHaveText('0');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#toastContainer')).toContainText(
    'موتر در سرور دوباره ساخته نشد؛ ثبت این دستگاه در صف محفوظ است. اتصال را بررسی و دوباره تلاش کنید.',
  );
  expect(vehicleInsertRequests).toHaveLength(1);

  const queuedVehicle = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_records') || '[]')
      .find((row) => row.id === '50000000-0000-4000-8000-000000000002'),
  );
  expect(queuedVehicle).toMatchObject({
    id: deletedVehicleId,
    _pending_sync: true,
    _sync_conflict: { remoteRow: null, reason: 'remote_deleted' },
  });
});

for (const choice of ['server', 'local']) {
test(`clearance-tracking conflict survives reload and resolves with the ${choice} version`, async ({ page }) => {
  const localCaseId = '70000000-0000-4000-8000-000000000001';
  const serverCaseId = '70000000-0000-4000-8000-000000000003';
  const vehicleId = '70000000-0000-4000-8000-000000000010';
  const trackingVehicle = {
    id: vehicleId,
    plate_number: 'TRACK-LOCAL-01',
    container_number: 'TRACK-LOCAL-CONT',
    customer_name: 'Tracking conflict fixture',
    pre_entry_date: '2026-11-02',
    truck_commission: 0,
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
  const localCase = {
    id: localCaseId,
    vehicle_id: vehicleId,
    vehicle_plate: 'TRACK-LOCAL-01',
    container_number: 'TRACK-LOCAL-CONT',
    status: 'in_progress',
    delay_reason: 'Local delay reason',
    next_action: 'Local next action',
    tracking_code: '70000000-0000-4000-8000-000000000002',
    archived: false,
    created_at: '2026-11-02T10:00:00.000Z',
    updated_at: '2026-11-02T10:00:00.000Z',
    sync_revision: 1,
    _sync_base_revision: 1,
    _pending_sync: true,
  };
  const remoteCase = {
    ...localCase,
    id: serverCaseId,
    vehicle_plate: 'TRACK-LOCAL-01',
    container_number: 'TRACK-LOCAL-CONT',
    status: 'action_required',
    delay_reason: 'Server delay reason',
    next_action: 'Server next action',
    tracking_code: '70000000-0000-4000-8000-000000000003',
    archived: true,
    _sync_base_revision: 2,
    _pending_sync: false,
    sync_revision: 2,
  };
  expect(localCase.id).not.toBe(remoteCase.id);
  expect(localCase.vehicle_id).toBe(remoteCase.vehicle_id);

  let serverCase = remoteCase;
  const localVersionWrites = [];
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(authorizedUser),
      });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'clearance_tracking_cases' && route.request().method() === 'PATCH') {
        const update = route.request().postDataJSON();
        serverCase = { ...serverCase, ...update, sync_revision: 3 };
        localVersionWrites.push(serverCase);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(serverCase),
        });
      }
      const rows = table === 'clearance_tracking_cases'
        ? [serverCase]
        : table === 'truck_commissions' ? [trackingVehicle] : [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(rows),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, vehicle, trackingCase }) => {
    if (localStorage.getItem('sync-conflict-clearance-fixture-seeded') === 'true') return;
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'tracking-conflict-fixture-token',
      refresh_token: 'tracking-conflict-fixture-refresh',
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
    localStorage.setItem('gomrok_clearance_tracking_cases', JSON.stringify([trackingCase]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
    localStorage.setItem('sync-conflict-clearance-fixture-seeded', 'true');
  }, { fixtureUser: authorizedUser, vehicle: trackingVehicle, trackingCase: localCase });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');
  await expect(page.locator('#syncText')).toContainText('1 تعارض همگام‌سازی');
  await expect(page.locator('#syncBadge')).not.toHaveClass(/online/);

  const storedCasesBeforeReload = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]'),
  );
  expect(storedCasesBeforeReload).toHaveLength(1);
  expect(storedCasesBeforeReload[0].id).toBe(serverCaseId);
  const storedConflictBeforeReload = storedCasesBeforeReload[0];
  expect(storedConflictBeforeReload).toMatchObject({
    status: 'in_progress',
    next_action: 'Local next action',
    _pending_sync: true,
    _sync_conflict: {
      remoteRow: {
        status: 'action_required',
        next_action: 'Server next action',
        sync_revision: 2,
      },
    },
  });

  await page.goto('/?view=tracking');
  await expect(page.locator('#trackingView')).toBeVisible();
  const caseCard = page.locator('.clearance-case').filter({ hasText: 'TRACK-LOCAL-01' });
  await expect(caseCard.getByRole('group', { name: 'حل تعارض پرونده' })).toBeVisible();

  await page.reload();
  await expect(page.locator('#trackingView')).toBeVisible();
  await expect(caseCard.getByRole('group', { name: 'حل تعارض پرونده' })).toBeVisible();
  await expect(page.locator('.clearance-case')).toHaveCount(1);
  const comparison = caseCard.getByRole('table', { name: 'مقایسهٔ نسخهٔ این دستگاه و سرور' });
  await expect(comparison).toBeVisible();
  await expect(comparison).toContainText('در حال پیگیری');
  await expect(comparison).toContainText('نیازمند اقدام');
  await expect(comparison).toContainText('Local next action');
  await expect(comparison).toContainText('Server next action');
  const changedStatus = comparison.getByRole('row', { name: /^وضعیت تغییر کرده/ });
  await expect(changedStatus).toContainText('تغییر کرده');
  await expect(changedStatus.locator('td.clearance-conflict-changed-value')).toHaveCount(2);
  const unchangedAssignee = comparison.getByRole('row', { name: /مسئول پیگیری/ });
  await expect(unchangedAssignee).not.toContainText('تغییر کرده');
  await expect(unchangedAssignee).toContainText('ثبت نشده');
  const changedTrackingCode = comparison.getByRole('row', { name: /کد پیگیری عمومی/ });
  await expect(changedTrackingCode).toContainText('70000000-0000-4000-8000-000000000002');
  await expect(changedTrackingCode).toContainText('70000000-0000-4000-8000-000000000003');
  await expect(changedTrackingCode).toContainText('تغییر کرده');
  const changedArchiveStatus = comparison.getByRole('row', { name: /وضعیت بایگانی/ });
  await expect(changedArchiveStatus).toContainText('فعال');
  await expect(changedArchiveStatus).toContainText('بایگانی‌شده');
  await expect(changedArchiveStatus).toContainText('تغییر کرده');
  const changedPublicBehavior = comparison.getByRole('row', { name: /اثر بر پیوند عمومی/ });
  await expect(changedPublicBehavior).toContainText('فعال؛ پیوند عمومی قابل استفاده');
  await expect(changedPublicBehavior).toContainText('بایگانی‌شده؛ پیوند عمومی غیرفعال');
  await expect(changedPublicBehavior).toContainText('تغییر کرده');

  await caseCard.getByRole('button', {
    name: choice === 'server' ? 'استفاده از نسخهٔ سرور' : 'نگه‌داشتن نسخهٔ این دستگاه',
  }).click();
  await expect(caseCard.getByRole('group', { name: 'حل تعارض پرونده' })).toHaveCount(0);
  await expect(caseCard.getByText('تعارض همگام‌سازی', { exact: true })).toHaveCount(0);
  await expect(caseCard).toContainText(choice === 'server' ? 'نیازمند اقدام' : 'در حال پیگیری');
  await expect(caseCard).toContainText(choice === 'server' ? 'Server next action' : 'Local next action');
  await expect(caseCard.locator('.clearance-public-link')).toHaveCount(choice === 'server' ? 0 : 1);

  const savedCase = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]')
      .find((row) => row.id === '70000000-0000-4000-8000-000000000003'),
  );
  expect(savedCase.id).toBe(serverCaseId);
  if (choice === 'server') {
    expect(savedCase).toMatchObject({
      status: 'action_required',
      next_action: 'Server next action',
      tracking_code: '70000000-0000-4000-8000-000000000003',
      archived: true,
      sync_revision: 2,
      _sync_base_revision: 2,
      _pending_sync: false,
    });
    expect(localVersionWrites).toHaveLength(0);
  } else {
    expect(savedCase).toMatchObject({
      status: 'in_progress',
      next_action: 'Local next action',
      tracking_code: '70000000-0000-4000-8000-000000000002',
      archived: false,
      sync_revision: 3,
      _sync_base_revision: 3,
      _pending_sync: false,
    });
    expect(localVersionWrites).toHaveLength(1);
  }
  expect(savedCase).not.toHaveProperty('_sync_conflict');
});
}

test('a deleted tracking case can be restored after a fresh comparison without overwriting another server row', async ({ page }) => {
  const caseId = '70000000-0000-4000-8000-000000000041';
  const vehicleId = '70000000-0000-4000-8000-000000000042';
  const trackingVehicle = {
    id: vehicleId,
    plate_number: 'TRACK-RECOVER-01',
    container_number: 'TRACK-RECOVER-CONT',
    customer_name: 'Tracking recovery fixture',
    truck_commission: 0,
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
  const localCase = {
    id: caseId,
    vehicle_id: vehicleId,
    vehicle_plate: trackingVehicle.plate_number,
    container_number: trackingVehicle.container_number,
    status: 'in_progress',
    delay_reason: 'Device copy delay reason',
    missing_documents: 'Device copy document',
    next_action: 'Device copy next action',
    assigned_to: 'Device copy assignee',
    target_date: '2026-11-10',
    tracking_code: '70000000-0000-4000-8000-000000000043',
    archived: false,
    created_at: '2026-11-02T10:00:00.000Z',
    updated_at: '2026-11-02T10:00:00.000Z',
    sync_revision: 1,
    _sync_base_revision: 1,
    _pending_sync: true,
  };
  const initialRemoteCase = {
    ...localCase,
    status: 'action_required',
    delay_reason: 'Server copy delay reason',
    next_action: 'Server copy next action',
    sync_revision: 2,
  };
  const unrelatedServerCase = {
    ...localCase,
    id: '70000000-0000-4000-8000-000000000044',
    vehicle_id: null,
    vehicle_plate: 'TRACK-OTHER-01',
    container_number: 'TRACK-OTHER-CONT',
    status: 'at_customs',
    delay_reason: 'Unrelated server record',
    next_action: 'Keep this record unchanged',
    tracking_code: '70000000-0000-4000-8000-000000000045',
    sync_revision: 4,
    _sync_base_revision: undefined,
    _pending_sync: undefined,
  };
  const freshServerReads = [];
  const insertRequests = [];
  const updateRequests = [];
  const serverCases = [initialRemoteCase, unrelatedServerCase];

  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(authorizedUser),
      });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'clearance_tracking_cases' && route.request().method() === 'GET' &&
          url.searchParams.get('id') === `eq.${caseId}`) {
        freshServerReads.push({ method: route.request().method(), query: url.search });
        const index = serverCases.findIndex((row) => row.id === caseId);
        if (index !== -1) serverCases.splice(index, 1);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: 'null',
        });
      }
      if (table === 'clearance_tracking_cases' && route.request().method() === 'POST') {
        const payload = route.request().postDataJSON();
        insertRequests.push(payload);
        const savedCase = { ...payload, sync_revision: 1 };
        serverCases.push(savedCase);
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(savedCase),
        });
      }
      if (table === 'clearance_tracking_cases' && route.request().method() === 'PATCH') {
        updateRequests.push(route.request().postDataJSON());
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(serverCases[0]),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(table === 'clearance_tracking_cases'
          ? serverCases
          : table === 'truck_commissions' ? [trackingVehicle] : []),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, vehicle, trackingCase }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'tracking-disappeared-fixture-token',
      refresh_token: 'tracking-disappeared-fixture-refresh',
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
    localStorage.setItem('gomrok_clearance_tracking_cases', JSON.stringify([trackingCase]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, { fixtureUser: authorizedUser, vehicle: trackingVehicle, trackingCase: localCase });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await page.getByRole('button', { name: 'حل 1 تعارض همگام‌سازی' }).click();
  const dialog = page.getByRole('dialog', { name: 'تعارض همگام‌سازی' });
  await expect(dialog).toContainText('Device copy next action');
  await expect(dialog).toContainText('Server copy next action');

  await dialog.getByRole('button', { name: 'استفاده از نسخهٔ سرور' }).click();
  await expect.poll(() => freshServerReads.length).toBe(1);
  await expect(dialog).toContainText('نسخهٔ سرور حذف شده است');
  await expect(dialog).toContainText('Device copy next action');
  await expect(dialog).toContainText('در سرور موجود نیست');
  await expect(dialog.getByRole('button', { name: 'بازگرداندن ثبت این دستگاه' })).toBeEnabled();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');

  const preservedBeforeRestore = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]')
      .find((row) => row.id === '70000000-0000-4000-8000-000000000041'),
  );
  expect(preservedBeforeRestore).toMatchObject({
    status: 'in_progress',
    delay_reason: 'Device copy delay reason',
    missing_documents: 'Device copy document',
    next_action: 'Device copy next action',
    _pending_sync: true,
    _sync_conflict: { reason: 'remote_deleted', remoteRow: null },
  });

  await page.goto('/?view=tracking');
  await expect(page.locator('#trackingView')).toBeVisible();
  const trackingCard = page.locator('.clearance-case').filter({ hasText: trackingVehicle.plate_number });
  const trackingConflict = trackingCard.getByRole('group', { name: 'حل تعارض پرونده' });
  await expect(trackingConflict).toContainText('پرونده در سرور حذف شده است');
  await expect(trackingConflict.getByRole('button', { name: 'بازگرداندن ثبت این دستگاه' })).toBeEnabled();
  await trackingConflict.getByRole('button', { name: 'بازگرداندن ثبت این دستگاه' }).click();
  await expect(trackingCard.getByRole('group', { name: 'حل تعارض پرونده' })).toHaveCount(0);
  await expect(trackingCard).toContainText('Device copy next action');
  expect(freshServerReads).toHaveLength(1);
  expect(insertRequests).toHaveLength(1);
  expect(insertRequests[0]).toMatchObject({
    id: caseId,
    vehicle_id: vehicleId,
    status: 'in_progress',
    delay_reason: 'Device copy delay reason',
    next_action: 'Device copy next action',
  });
  expect(updateRequests).toHaveLength(0);
  expect(serverCases).toHaveLength(2);
  expect(serverCases).toContainEqual(expect.objectContaining({
    id: caseId,
    next_action: 'Device copy next action',
  }));
  expect(serverCases).toContainEqual(expect.objectContaining({
    id: unrelatedServerCase.id,
    delay_reason: 'Unrelated server record',
    next_action: 'Keep this record unchanged',
    sync_revision: 4,
  }));

  const restoredCase = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]')
      .find((row) => row.id === '70000000-0000-4000-8000-000000000041'),
  );
  expect(restoredCase).toMatchObject({
    id: caseId,
    vehicle_id: vehicleId,
    status: 'in_progress',
    delay_reason: 'Device copy delay reason',
    missing_documents: 'Device copy document',
    next_action: 'Device copy next action',
    _pending_sync: false,
    _sync_base_revision: 1,
  });
  expect(restoredCase).not.toHaveProperty('_sync_conflict');
});

test('failed local clearance choice retries after reconnecting and saves the server revision', async ({ page }) => {
  const caseId = '70000000-0000-4000-8000-000000000031';
  const localCase = {
    id: caseId,
    vehicle_id: null,
    vehicle_plate: 'TRACK-LOCAL-FAIL',
    container_number: 'TRACK-LOCAL-FAIL-CONT',
    status: 'in_progress',
    delay_reason: 'Local delay reason',
    next_action: 'Local next action',
    tracking_code: '70000000-0000-4000-8000-000000000032',
    archived: false,
    created_at: '2026-11-02T10:00:00.000Z',
    updated_at: '2026-11-02T10:00:00.000Z',
    sync_revision: 1,
    _sync_base_revision: 1,
    _pending_sync: true,
  };
  const serverCase = {
    ...localCase,
    vehicle_plate: 'TRACK-SERVER-FAIL',
    status: 'action_required',
    next_action: 'Server next action',
    sync_revision: 2,
  };
  let updateAttempts = 0;
  let serverCaseAfterRetry = serverCase;
  let confirmRetryResponse;
  const retryResponsePending = new Promise((resolve) => {
    confirmRetryResponse = resolve;
  });

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(authorizedUser),
      });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'clearance_tracking_cases' && route.request().method() === 'PATCH') {
        updateAttempts += 1;
        if (updateAttempts > 1) {
          serverCaseAfterRetry = {
            ...serverCaseAfterRetry,
            ...route.request().postDataJSON(),
          };
          await retryResponsePending;
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(serverCaseAfterRetry),
          });
        }
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'TEST_UPDATE_FAILURE', message: 'Clearance update rejected' }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(table === 'clearance_tracking_cases' ? [serverCaseAfterRetry] : []),
      });
    }
    return route.abort();
  });
  await page.addInitScript(({ fixtureUser, trackingCase }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'tracking-conflict-failed-update-token',
      refresh_token: 'tracking-conflict-failed-update-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_partner_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([]));
    localStorage.setItem('gomrok_clearance_tracking_cases', JSON.stringify([trackingCase]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, { fixtureUser: authorizedUser, trackingCase: localCase });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await page.getByRole('button', { name: 'حل 1 تعارض همگام‌سازی' }).click();
  const dialog = page.getByRole('dialog', { name: 'تعارض همگام‌سازی' });
  await dialog.getByRole('button', { name: 'نگهداشتن نسخهٔ این دستگاه' }).click();

  await expect(page.locator('.toast-error')).toContainText('هنوز به سرور همگام نشده');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('0');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');
  expect(updateAttempts).toBe(1);
  const savedCase = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]')
      .find((row) => row.id === '70000000-0000-4000-8000-000000000031'),
  );
  expect(savedCase).toMatchObject({
    status: 'in_progress',
    next_action: 'Local next action',
    sync_revision: 2,
    _sync_base_revision: 2,
    _pending_sync: true,
  });
  expect(savedCase).not.toHaveProperty('_sync_conflict');

  await page.context().setOffline(true);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
  await page.context().setOffline(false);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
  await expect.poll(() => updateAttempts).toBe(2);
  const queuedDuringRetry = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]')
      .find((row) => row.id === '70000000-0000-4000-8000-000000000031'),
  );
  expect(queuedDuringRetry).toMatchObject({
    status: 'in_progress',
    _pending_sync: true,
    _sync_base_revision: 2,
  });
  confirmRetryResponse();
  await expect(page.locator('#dashboardPendingCount')).toHaveText('0');
  expect(updateAttempts).toBe(2);

  const retriedCase = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]')
      .find((row) => row.id === '70000000-0000-4000-8000-000000000031'),
  );
  expect(retriedCase).toMatchObject({
    status: 'in_progress',
    next_action: 'Local next action',
    sync_revision: 3,
    _sync_base_revision: 3,
    _pending_sync: false,
  });
  expect(retriedCase).not.toHaveProperty('_sync_conflict');
  expect(serverCaseAfterRetry).toMatchObject({
    status: 'in_progress',
    next_action: 'Local next action',
    sync_revision: 3,
  });
});

test('a clearance choice warns staff when browser storage rejects the local save', async ({ page }) => {
  const caseId = '70000000-0000-4000-8000-000000000051';
  const localCase = {
    id: caseId,
    vehicle_id: null,
    vehicle_plate: 'TRACK-LOCAL-STORAGE-FAIL',
    container_number: 'TRACK-STORAGE-FAIL-CONT',
    status: 'in_progress',
    delay_reason: 'Local delay reason',
    next_action: 'Local next action',
    tracking_code: '70000000-0000-4000-8000-000000000052',
    archived: false,
    created_at: '2026-11-02T10:00:00.000Z',
    updated_at: '2026-11-02T10:00:00.000Z',
    sync_revision: 1,
    _sync_base_revision: 1,
    _pending_sync: true,
  };
  const serverCase = {
    ...localCase,
    vehicle_plate: 'TRACK-SERVER-STORAGE-FAIL',
    status: 'action_required',
    next_action: 'Server next action',
    sync_revision: 2,
  };
  let clearanceUpdates = 0;

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(authorizedUser),
      });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (table === 'clearance_tracking_cases' && route.request().method() === 'PATCH') {
        clearanceUpdates += 1;
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(table === 'clearance_tracking_cases' ? [serverCase] : []),
      });
    }
    return route.abort();
  });
  await page.addInitScript(({ fixtureUser, trackingCase, targetCaseId }) => {
    let quotaFailureArmed = false;
    let quotaFailureThrown = false;
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (quotaFailureArmed && !quotaFailureThrown && key === 'gomrok_clearance_tracking_cases') {
        const rows = JSON.parse(String(value));
        const chosenCase = rows.find((row) => row.id === targetCaseId);
        if (chosenCase && !chosenCase._sync_conflict &&
            chosenCase._pending_sync === true && chosenCase.next_action === 'Local next action') {
          quotaFailureThrown = true;
          throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
        }
      }
      return originalSetItem.call(this, key, value);
    };
    window.armClearanceStorageFailure = () => { quotaFailureArmed = true; };
    window.didTriggerClearanceStorageFailure = () => quotaFailureThrown;

    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'tracking-conflict-storage-failure-token',
      refresh_token: 'tracking-conflict-storage-failure-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_partner_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([]));
    localStorage.setItem('gomrok_clearance_tracking_cases', JSON.stringify([trackingCase]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, { fixtureUser: authorizedUser, trackingCase: localCase, targetCaseId: caseId });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await page.getByRole('button', { name: 'حل 1 تعارض همگام‌سازی' }).click();
  const dialog = page.getByRole('dialog', { name: 'تعارض همگام‌سازی' });
  await expect(dialog).toBeVisible();
  await page.evaluate(() => window.armClearanceStorageFailure());
  await dialog.getByRole('button', { name: 'نگهداشتن نسخهٔ این دستگاه' }).click();

  await expect(page.locator('.toast-error').filter({ hasText: 'فرض نکنید انتخاب در صف ارسال است' })).toBeVisible();
  await expect(page.locator('.toast-error').filter({ hasText: 'صفحه را نبندید' })).toBeVisible();
  await expect(page.locator('.toast-error').getByRole('button', { name: 'دریافت پشتیبان' })).toBeVisible();
  await expect(page.locator('.toast-success')).toHaveCount(0);
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(dialog.getByRole('button', { name: 'نگهداشتن نسخهٔ این دستگاه' })).toBeVisible();
  expect(await page.evaluate(() => window.didTriggerClearanceStorageFailure())).toBe(true);
  expect(clearanceUpdates).toBe(0);

  const storedCase = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]')
      .find((row) => row.id === '70000000-0000-4000-8000-000000000051'),
  );
  expect(storedCase).toMatchObject({
    status: 'in_progress',
    next_action: 'Local next action',
    _pending_sync: true,
    _sync_conflict: {
      remoteRow: {
        status: 'action_required',
        next_action: 'Server next action',
        sync_revision: 2,
      },
    },
  });
});

for (const freshReadFailure of ['server-error', 'network-interruption']) {
test(`clearance server choice can retry after a ${freshReadFailure}`, async ({ page }) => {
  const caseId = '70000000-0000-4000-8000-000000000021';
  const localCase = {
    id: caseId,
    vehicle_id: null,
    vehicle_plate: 'TRACK-LOCAL-02',
    container_number: 'TRACK-LOCAL-CONT-02',
    status: 'in_progress',
    delay_reason: 'Local delay reason',
    missing_documents: '',
    next_action: 'Local next action',
    assigned_to: '',
    target_date: '',
    tracking_code: '70000000-0000-4000-8000-000000000022',
    archived: false,
    created_at: '2026-11-02T10:00:00.000Z',
    updated_at: '2026-11-02T10:00:00.000Z',
    sync_revision: 1,
    _sync_base_revision: 1,
    _pending_sync: true,
  };
  const initialRemoteCase = {
    ...localCase,
    vehicle_plate: 'TRACK-SERVER-02',
    status: 'action_required',
    delay_reason: 'Server delay reason',
    next_action: 'Server next action',
    sync_revision: 2,
  };
  const latestRemoteCase = {
    ...initialRemoteCase,
    status: 'at_customs',
    delay_reason: 'Latest server delay reason',
    next_action: 'Latest server next action',
    sync_revision: 3,
  };
  const freshServerReads = [];
  const serverWrites = [];
  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(authorizedUser),
      });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      const isTrackingTable = table === 'clearance_tracking_cases';
      const isTargetCase = url.searchParams.get('id') === `eq.${caseId}`;
      if (isTrackingTable && isTargetCase && route.request().method() === 'GET') {
        freshServerReads.push({ method: route.request().method(), query: url.search });
        if (freshServerReads.length === 1 && freshReadFailure === 'network-interruption') {
          return route.abort();
        }
        if (freshServerReads.length === 1) {
          return route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ code: 'TEST_READ_FAILURE', message: 'Tracking read unavailable' }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(latestRemoteCase),
        });
      }
      if (isTrackingTable && route.request().method() !== 'GET') {
        serverWrites.push({ method: route.request().method(), query: url.search });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(isTrackingTable ? [initialRemoteCase] : []),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, trackingCase }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'tracking-conflict-refresh-fixture-token',
      refresh_token: 'tracking-conflict-refresh-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_partner_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([]));
    localStorage.setItem('gomrok_clearance_tracking_cases', JSON.stringify([trackingCase]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, { fixtureUser: authorizedUser, trackingCase: localCase });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');

  const resolveButton = page.getByRole('button', { name: 'حل 1 تعارض همگام‌سازی' });
  await expect(resolveButton).toBeVisible();
  await resolveButton.click();
  const dialog = page.getByRole('dialog', { name: 'تعارض همگام‌سازی' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Local next action');
  await expect(dialog).toContainText('Server next action');

  const originalCase = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]')
      .find((row) => row.id === '70000000-0000-4000-8000-000000000021'),
  );
  await dialog.getByRole('button', { name: 'استفاده از نسخهٔ سرور' }).click();
  await expect.poll(() => freshServerReads.length).toBe(1);
  expect(freshServerReads[0]).toEqual({
    method: 'GET',
    query: `?select=*&id=eq.${caseId}`,
  });

  await expect(page.locator('#toastContainer')).toContainText(
    'نسخهٔ تازهٔ سرور خوانده نشد؛ هر دو نسخه محفوظ‌اند.',
  );
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Local next action');
  await expect(dialog).toContainText('Server next action');
  await expect(dialog.getByRole('button', { name: 'استفاده از نسخهٔ سرور' })).toBeEnabled();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');
  const preservedAfterFailure = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]')
      .find((row) => row.id === '70000000-0000-4000-8000-000000000021'),
  );
  expect(preservedAfterFailure).toEqual(originalCase);

  await dialog.getByRole('button', { name: 'استفاده از نسخهٔ سرور' }).click();
  await expect.poll(() => freshServerReads.length).toBe(2);
  expect(freshServerReads[1]).toEqual({
    method: 'GET',
    query: `?select=*&id=eq.${caseId}`,
  });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Local next action');
  await expect(dialog).toContainText('Latest server next action');
  await expect(dialog).toContainText('Latest server delay reason');
  await expect(page.locator('#dashboardConflictCount')).toHaveText('1');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('1');
  expect(serverWrites).toHaveLength(0);

  const preservedCase = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]')
      .find((row) => row.id === '70000000-0000-4000-8000-000000000021'),
  );
  expect(preservedCase).toMatchObject({
    status: 'in_progress',
    delay_reason: 'Local delay reason',
    next_action: 'Local next action',
    _pending_sync: true,
    _sync_conflict: {
      reason: 'remote_changed',
      remoteRow: {
        status: 'at_customs',
        delay_reason: 'Latest server delay reason',
        next_action: 'Latest server next action',
        sync_revision: 3,
      },
    },
  });
});
}

test('dashboard counts and compares simultaneous conflicts from different collections', async ({ page }) => {
  const dailyTransactionId = '70000000-0000-4000-8000-000000000011';
  const trackingCaseId = '70000000-0000-4000-8000-000000000012';
  const localTransaction = {
    id: dailyTransactionId,
    transaction_type: 'expense',
    category: 'other',
    amount: 120,
    currency: 'AFN',
    transaction_date: '2026-11-02',
    description: 'Local cashbook note',
    sync_revision: 1,
    _sync_base_revision: 1,
    _pending_sync: true,
  };
  const remoteTransaction = {
    id: dailyTransactionId,
    transaction_type: 'expense',
    category: 'other',
    amount: 90,
    currency: 'AFN',
    transaction_date: '2026-11-02',
    description: 'Server cashbook note',
    sync_revision: 2,
  };
  const localCase = {
    id: trackingCaseId,
    vehicle_id: null,
    vehicle_plate: 'MULTI-LOCAL-01',
    container_number: 'MULTI-LOCAL-CONT',
    status: 'in_progress',
    next_action: 'Local tracking action',
    tracking_code: '70000000-0000-4000-8000-000000000013',
    archived: false,
    created_at: '2026-11-02T10:00:00.000Z',
    updated_at: '2026-11-02T10:00:00.000Z',
    sync_revision: 1,
    _sync_base_revision: 1,
    _pending_sync: true,
  };
  const remoteCase = {
    id: trackingCaseId,
    vehicle_id: null,
    vehicle_plate: 'MULTI-SERVER-01',
    container_number: 'MULTI-SERVER-CONT',
    status: 'action_required',
    next_action: 'Server tracking action',
    tracking_code: '70000000-0000-4000-8000-000000000013',
    archived: false,
    created_at: '2026-11-02T10:00:00.000Z',
    updated_at: '2026-11-02T10:00:00.000Z',
    sync_revision: 2,
  };

  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(authorizedUser),
      });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      const rows = table === 'daily_transactions'
        ? [remoteTransaction]
        : table === 'clearance_tracking_cases' ? [remoteCase] : [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(rows),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, transaction, trackingCase }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'multi-conflict-fixture-token',
      refresh_token: 'multi-conflict-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_partner_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([transaction]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([]));
    localStorage.setItem('gomrok_clearance_tracking_cases', JSON.stringify([trackingCase]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, {
    fixtureUser: authorizedUser,
    transaction: localTransaction,
    trackingCase: localCase,
  });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('2');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('2');
  await expect(page.locator('#syncText')).toContainText('2 تعارض همگام‌سازی');
  await expect(page.locator('#syncBadge')).not.toHaveClass(/online/);

  const resolveButton = page.getByRole('button', { name: 'حل 2 تعارض همگام‌سازی' });
  await expect(resolveButton).toBeVisible();
  await resolveButton.click();
  const dialog = page.getByRole('dialog', { name: 'تعارض همگام‌سازی' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('دفتر روزانه');
  await expect(dialog).toContainText('پروندهٔ ترخیص');
  await expect(dialog).toContainText('Local cashbook note');
  await expect(dialog).toContainText('Server cashbook note');
  await expect(dialog).toContainText('Local tracking action');
  await expect(dialog).toContainText('Server tracking action');
});

test('dashboard counts and compares multiple simultaneous conflicts in one collection', async ({ page }) => {
  const localTransactions = [
    {
      id: '70000000-0000-4000-8000-000000000031',
      transaction_type: 'expense',
      category: 'other',
      amount: 120,
      currency: 'AFN',
      transaction_date: '2026-11-02',
      description: 'Local cashbook entry one',
      sync_revision: 1,
      _sync_base_revision: 1,
      _pending_sync: true,
    },
    {
      id: '70000000-0000-4000-8000-000000000032',
      transaction_type: 'expense',
      category: 'other',
      amount: 240,
      currency: 'AFN',
      transaction_date: '2026-11-03',
      description: 'Local cashbook entry two',
      sync_revision: 1,
      _sync_base_revision: 1,
      _pending_sync: true,
    },
  ];
  const remoteTransactions = [
    {
      ...localTransactions[0],
      amount: 90,
      description: 'Server cashbook entry one',
      sync_revision: 2,
    },
    {
      ...localTransactions[1],
      amount: 180,
      description: 'Server cashbook entry two',
      sync_revision: 2,
    },
  ];
  for (const transaction of remoteTransactions) {
    delete transaction._sync_base_revision;
    delete transaction._pending_sync;
  }

  await page.clock.install({ time: new Date('2026-11-04T10:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(authorizedUser),
      });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(table === 'daily_transactions' ? remoteTransactions : []),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, transactions }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'multi-ledger-conflict-fixture-token',
      refresh_token: 'multi-ledger-conflict-fixture-refresh',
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
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_remittance_receipts', JSON.stringify([]));
    localStorage.setItem('gomrok_clearance_tracking_cases', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, { fixtureUser: authorizedUser, transactions: localTransactions });

  await page.goto('/');
  await expect(page.locator('#dashboardView')).toBeVisible();
  await expect(page.locator('#dashboardConflictCount')).toHaveText('2');
  await expect(page.locator('#dashboardPendingCount')).toHaveText('2');
  await expect(page.locator('#syncText')).toContainText('2 تعارض همگام‌سازی');

  const resolveButton = page.getByRole('button', { name: 'حل 2 تعارض همگام‌سازی' });
  await expect(resolveButton).toBeVisible();
  await resolveButton.click();
  const dialog = page.getByRole('dialog', { name: 'تعارض همگام‌سازی' });
  await expect(dialog).toBeVisible();
  const comparisons = dialog.locator('.settings-note');
  await expect(comparisons).toHaveCount(2);
  await expect(comparisons.nth(0)).toContainText('Local cashbook entry one');
  await expect(comparisons.nth(0)).toContainText('Server cashbook entry one');
  await expect(comparisons.nth(0)).toContainText('120');
  await expect(comparisons.nth(0)).toContainText('90');
  await expect(comparisons.nth(1)).toContainText('Local cashbook entry two');
  await expect(comparisons.nth(1)).toContainText('Server cashbook entry two');
  await expect(comparisons.nth(1)).toContainText('240');
  await expect(comparisons.nth(1)).toContainText('180');
});
