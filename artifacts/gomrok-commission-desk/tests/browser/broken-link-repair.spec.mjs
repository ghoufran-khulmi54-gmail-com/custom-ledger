import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { formatReportDate } from '../../partner-domain.js';

const user = {
  id: 'broken-link-repair-fixture-user',
  email: 'broken-link-fixture@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};
const missingRemittanceId = '00000000-0000-4000-8000-00000000a101';
const secondMissingRemittanceId = '00000000-0000-4000-8000-00000000a202';
const stillMissingRemittanceId = '00000000-0000-4000-8000-00000000a303';
const missingVehicleId = '00000000-0000-4000-8000-00000000b101';
const replacementVehicleId = '00000000-0000-4000-8000-00000000b909';
const replacementRemittanceId = '00000000-0000-4000-8000-00000000a909';
const missingInvoiceId = '00000000-0000-4000-8000-00000000c101';
const replacementInvoiceId = '00000000-0000-4000-8000-00000000c909';
const mixedCaseInvoicePaymentId = '10000000-0000-4000-8000-000000000014';
const newlyBrokenExpenseId = '10000000-0000-4000-8000-000000000008';
const approvedSarafRemittanceLinkId = '10000000-0000-4000-8000-000000000010';
const newlyArrivedSarafLinkId = '10000000-0000-4000-8000-000000000011';

test('repair preserves ledger entries, requires a backup, and syncs only approved null links', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const writes = [];
  const pageErrors = [];
  let confirmationMessage = '';
  let delayNextRemittanceSyncRead = false;
  let delayedRemittanceSyncReadReached = false;
  let makeMissingRemittanceAvailableDuringSync = false;
  let addNewBrokenLinkDuringSync = false;
  let addNewSarafLinkDuringSync = false;
  let addNewVehicleExpenseDuringSync = false;
  let releaseDelayedRemittanceSyncRead;
  let delayNextDailySyncRead = false;
  let delayedDailySyncReadReached = false;
  let releaseDelayedDailySyncRead;
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (request.method() === 'GET') {
        const idFilter = url.searchParams.get('id') || '';
        const vehicles = [{
          id: replacementVehicleId,
          plate_number: 'BLH464',
          container_number: '',
          customer_name: 'Replacement fixture',
          pre_entry_date: '2026-10-20',
          truck_commission: 0,
          license_fee: 0,
          driver_balance: 0,
          loading_cost: 0,
          border_expense: 0,
          staff_expense: 0,
          unloading_expense: 0,
          notes: '',
          created_at: '2026-10-20T00:00:00.000Z',
          updated_at: '2026-10-20T00:00:00.000Z',
          sync_revision: 1,
        }];
        const remittances = [{
          id: replacementRemittanceId,
          remittance_number: 'H-909',
          remittance_date: '2026-10-20',
          total_amount: 0,
          notes: '',
          created_at: '2026-10-20T00:00:00.000Z',
          updated_at: '2026-10-20T00:00:00.000Z',
          sync_revision: 1,
        }];
        const currentRemittances = makeMissingRemittanceAvailableDuringSync
          ? [...remittances, {
            id: missingRemittanceId,
            remittance_number: 'H-101',
            remittance_date: '2026-10-19',
            total_amount: 1250,
            notes: 'Remittance restored during sync',
            created_at: '2026-10-19T00:00:00.000Z',
            updated_at: '2026-10-19T00:00:00.000Z',
            sync_revision: 1,
          }]
          : remittances;
        const invoices = [{
          id: replacementInvoiceId,
          invoice_number: 'INV-909',
          customer_name: 'Replacement customer',
          amount: 1500,
          invoice_date: '2026-10-20',
          due_date: '',
          description: 'Replacement fixture invoice',
          vehicle_id: null,
          created_at: '2026-10-20T00:00:00.000Z',
          updated_at: '2026-10-20T00:00:00.000Z',
          sync_revision: 1,
        }];
        if (table === 'truck_commissions') {
          const rows = idFilter
            ? (idFilter.includes(replacementVehicleId) ? vehicles : [])
            : vehicles;
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
        }
        if (table === 'remittances') {
          if (delayNextRemittanceSyncRead && !idFilter &&
              url.searchParams.get('select') === '*') {
            delayNextRemittanceSyncRead = false;
            delayedRemittanceSyncReadReached = true;
            await new Promise((resolve) => { releaseDelayedRemittanceSyncRead = resolve; });
          }
          const rows = idFilter
            ? currentRemittances.filter((remittance) => idFilter.includes(remittance.id))
            : currentRemittances;
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
        }
        if (table === 'customer_invoices') {
          const rows = idFilter
            ? (idFilter.includes(replacementInvoiceId) ? invoices : [])
            : invoices;
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
        }
        if (table === 'saraf_transactions') {
          const newlyArrivedSarafTransaction = {
            id: newlyArrivedSarafLinkId,
            transaction_type: 'repayment',
            amount: 610,
            transaction_date: '2026-11-14',
            description: 'New Saraf entry linked during repair sync',
            remittance_id: stillMissingRemittanceId,
            updated_at: '2026-11-14T00:00:00.000Z',
            sync_revision: 1,
          };
          const sarafTransactions = addNewSarafLinkDuringSync
            ? [newlyArrivedSarafTransaction]
            : [];
          const rows = idFilter
            ? sarafTransactions.filter((row) => idFilter.includes(row.id))
            : sarafTransactions;
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
        }
        if (table === 'daily_transactions') {
          if (delayNextDailySyncRead && !idFilter &&
              url.searchParams.get('select') === '*') {
            delayNextDailySyncRead = false;
            delayedDailySyncReadReached = true;
            await new Promise((resolve) => { releaseDelayedDailySyncRead = resolve; });
          }
          const syncedExpense = {
            id: '10000000-0000-4000-8000-000000000002',
            transaction_type: 'expense',
            category: 'other_expense',
            partner_id: null,
            customer_invoice_id: null,
            vehicle_id: replacementVehicleId,
            amount: 200,
            transaction_date: '2026-11-06',
            description: 'Repair fixture daily expense',
            updated_at: '2026-11-06T00:00:00.000Z',
            sync_revision: 1,
          };
          const newlyBrokenExpense = {
            id: newlyBrokenExpenseId,
            transaction_type: 'expense',
            category: 'other_expense',
            partner_id: null,
            customer_invoice_id: null,
            vehicle_id: null,
            funding_remittance_id: stillMissingRemittanceId,
            amount: 940,
            transaction_date: '2026-11-12',
            description: 'New expense linked during repair sync',
            updated_at: '2026-11-12T00:00:00.000Z',
            sync_revision: 1,
          };
          const newlyAddedVehicleExpense = {
            id: '10000000-0000-4000-8000-000000000009',
            transaction_type: 'expense',
            category: 'other_expense',
            partner_id: null,
            customer_invoice_id: null,
            vehicle_id: missingVehicleId,
            amount: 1110,
            transaction_date: '2026-11-13',
            description: 'Added during relink confirmation',
            updated_at: '2026-11-13T00:00:00.000Z',
            sync_revision: 1,
          };
          const dailyTransactions = addNewBrokenLinkDuringSync
            ? [syncedExpense, newlyBrokenExpense]
            : [syncedExpense];
          if (addNewVehicleExpenseDuringSync) {
            dailyTransactions.push(newlyAddedVehicleExpense);
            addNewVehicleExpenseDuringSync = false;
          }
          const rows = idFilter
            ? dailyTransactions.filter((row) => idFilter.includes(row.id))
            : dailyTransactions;
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      if (['POST', 'PATCH'].includes(request.method())) {
        const received = request.postDataJSON();
        const rows = Array.isArray(received) ? received : [received];
        writes.push({ table, method: request.method(), rows });
        const saved = rows.map((row) => ({ ...row, sync_revision: 1 }));
        return route.fulfill({
          status: request.method() === 'POST' ? 201 : 200,
          contentType: 'application/json',
          body: JSON.stringify(saved.length === 1 ? saved[0] : saved),
        });
      }
      return route.fulfill({ status: 204, body: '' });
    }
    return route.abort();
  });

  await page.addInitScript(({
    fixtureUser,
    missingRemittanceId,
    secondMissingRemittanceId,
    stillMissingRemittanceId,
    missingVehicleId,
    replacementVehicleId,
    missingInvoiceId,
    mixedCaseInvoicePaymentId,
    approvedSarafRemittanceLinkId,
  }) => {
    if (sessionStorage.getItem('broken-link-repair-fixture-seeded')) return;
    sessionStorage.setItem('broken-link-repair-fixture-seeded', 'true');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([
      {
        id: '10000000-0000-4000-8000-000000000001',
        transaction_type: 'repayment',
        amount: 1250,
        transaction_date: '2026-11-06',
        description: 'Repair fixture Saraf entry',
        remittance_id: missingRemittanceId,
        _pending_sync: true,
      },
      {
        id: '10000000-0000-4000-8000-000000000003',
        transaction_type: 'repayment',
        amount: 700,
        transaction_date: '2026-11-07',
        description: 'Repair fixture relink entry',
        remittance_id: secondMissingRemittanceId,
        _pending_sync: true,
      },
      {
        id: approvedSarafRemittanceLinkId,
        transaction_type: 'repayment',
        amount: 560,
        transaction_date: '2026-11-13',
        description: 'Approved Saraf repair fixture',
        remittance_id: stillMissingRemittanceId,
        _pending_sync: true,
      },
    ]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([
      {
        id: '10000000-0000-4000-8000-000000000002',
        transaction_type: 'expense',
        category: 'other_expense',
        amount: 200,
        transaction_date: '2026-11-06',
        description: 'Repair fixture daily expense',
        vehicle_id: missingVehicleId,
        _pending_sync: false,
      },
      {
        id: '10000000-0000-4000-8000-000000000005',
        transaction_type: 'expense',
        category: 'other_expense',
        amount: 325,
        transaction_date: '2026-11-09',
        description: 'Repair fixture remaining expense',
        vehicle_id: missingVehicleId,
        _pending_sync: true,
      },
      {
        id: '10000000-0000-4000-8000-000000000012',
        transaction_type: 'expense',
        category: 'other_expense',
        amount: 460,
        transaction_date: '2026-11-12',
        description: 'Uppercase vehicle UUID fixture',
        vehicle_id: missingVehicleId.toUpperCase(),
        _pending_sync: true,
      },
      {
        id: '10000000-0000-4000-8000-000000000013',
        transaction_type: 'partner_settlement',
        amount: 100,
        transaction_date: '2026-11-12',
        description: 'Mixed-case vehicle allocation fixture',
        vehicle_allocations: [
          { vehicle_id: missingVehicleId.toUpperCase(), amount: 65, note: 'broken link' },
          { vehicle_id: replacementVehicleId, amount: 35, note: 'existing link' },
        ],
        _pending_sync: true,
      },
      {
        id: '10000000-0000-4000-8000-000000000004',
        transaction_type: 'customer_payment',
        category: 'customer_payment',
        customer_invoice_id: missingInvoiceId,
        amount: 450,
        transaction_date: '2026-11-08',
        description: 'Missing invoice payment fixture',
        _pending_sync: true,
      },
      {
        id: mixedCaseInvoicePaymentId,
        transaction_type: 'customer_payment',
        category: 'customer_payment',
        customer_invoice_id: missingInvoiceId.toUpperCase(),
        amount: 275,
        transaction_date: '2026-11-09',
        description: 'Mixed-case missing invoice payment fixture',
        _pending_sync: true,
      },
      {
        id: '10000000-0000-4000-8000-000000000006',
        transaction_type: 'expense',
        category: 'other_expense',
        amount: 525,
        transaction_date: '2026-11-10',
        description: 'Still missing remittance fixture',
        funding_remittance_id: stillMissingRemittanceId,
        _pending_sync: true,
      },
      {
        id: '10000000-0000-4000-8000-000000000007',
        transaction_type: 'expense',
        category: 'other_expense',
        amount: 875,
        transaction_date: '2026-11-11',
        description: 'Shared broken remittance daily expense',
        funding_remittance_id: secondMissingRemittanceId.toUpperCase(),
        _pending_sync: true,
      },
    ]));
  }, {
    fixtureUser: user,
    missingRemittanceId,
    secondMissingRemittanceId,
    stillMissingRemittanceId,
    missingVehicleId,
    replacementVehicleId,
    missingInvoiceId,
    mixedCaseInvoicePaymentId,
    approvedSarafRemittanceLinkId,
  });

  await page.goto('/');
  await expect(page.locator('#btnNewRecord')).toBeVisible();
  await expect.poll(async () => page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return rows.map(({ id, vehicle_id }) => ({ id, vehicle_id }));
  })).toEqual([
    { id: '10000000-0000-4000-8000-000000000002', vehicle_id: replacementVehicleId },
    { id: '10000000-0000-4000-8000-000000000005', vehicle_id: missingVehicleId },
    { id: '10000000-0000-4000-8000-000000000012', vehicle_id: missingVehicleId.toUpperCase() },
    { id: '10000000-0000-4000-8000-000000000013', vehicle_id: undefined },
    { id: '10000000-0000-4000-8000-000000000004', vehicle_id: undefined },
    { id: mixedCaseInvoicePaymentId, vehicle_id: undefined },
    { id: '10000000-0000-4000-8000-000000000006', vehicle_id: undefined },
    { id: '10000000-0000-4000-8000-000000000007', vehicle_id: undefined },
  ]);
  const syncedExpense = await page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return rows.find((row) => row.id === '10000000-0000-4000-8000-000000000002');
  });
  expect(syncedExpense).toMatchObject({
    vehicle_id: replacementVehicleId,
    amount: 200,
    transaction_date: '2026-11-06',
    description: 'Repair fixture daily expense',
  });
  await page.locator('#btnOpenSettingsMobile').click();
  await expect(page.locator('#brokenLinkRepairPanel')).toBeVisible();
  await expect(page.locator('#brokenVehicleRelinkList')).toContainText('00a101');
  await expect(page.locator('#brokenVehicleRelinkList')).toContainText('00b101');
  await expect(page.locator('#brokenVehicleRelinkList')).toContainText('00c101');
  await expect(page.locator('#btnUnlinkApprovedBrokenLinks')).toBeDisabled();

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnBackupExport').click();
  const backup = await downloadPromise;
  expect(backup.suggestedFilename()).toMatch(/^gomrok-backup-.*\.json$/);
  await page.locator('#brokenLinkRepairBackupConfirmed').check();
  await expect(page.locator('#btnUnlinkApprovedBrokenLinks')).toBeEnabled();

  page.on('dialog', (dialog) => {
    confirmationMessage = dialog.message();
    return dialog.accept();
  });
  const vehicleSelect = page.locator('[data-broken-parent-type="vehicle"]');
  await expect(vehicleSelect).toBeVisible();
  await expect(vehicleSelect.locator('xpath=..')).toContainText('— 3 پیوند');
  await vehicleSelect.selectOption(replacementVehicleId);
  delayNextRemittanceSyncRead = true;
  delayNextDailySyncRead = true;
  await page.locator('#btnSyncNowSettings').click();
  await expect.poll(() => delayedRemittanceSyncReadReached).toBe(true);
  await vehicleSelect.locator('xpath=..').getByRole('button', { name: 'پیوند به موتر انتخاب‌شده' }).click();
  addNewVehicleExpenseDuringSync = true;
  releaseDelayedRemittanceSyncRead();
  await expect.poll(() => delayedDailySyncReadReached).toBe(true);
  await expect.poll(async () => page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return rows.find((row) => row.id === '10000000-0000-4000-8000-000000000005')?.vehicle_id;
  })).toBe(missingVehicleId);
  releaseDelayedDailySyncRead();
  await expect.poll(async () => page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return rows.find((row) => row.id === '10000000-0000-4000-8000-000000000005')?.vehicle_id;
  })).toBe(replacementVehicleId);
  await expect.poll(async () => {
    const saved = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'));
    return saved[0]?.vehicle_id;
  }).toBe(replacementVehicleId);
  const relinkedLocally = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'));
  expect(relinkedLocally.find((row) => row.id === '10000000-0000-4000-8000-000000000002')).toMatchObject({
    vehicle_id: replacementVehicleId,
    amount: 200,
    transaction_date: '2026-11-06',
    description: 'Repair fixture daily expense',
  });
  expect(relinkedLocally.find((row) => row.id === '10000000-0000-4000-8000-000000000005')).toMatchObject({
    vehicle_id: replacementVehicleId,
    amount: 325,
    transaction_date: '2026-11-09',
    description: 'Repair fixture remaining expense',
  });
  expect(relinkedLocally.find((row) => row.id === '10000000-0000-4000-8000-000000000012')).toMatchObject({
    vehicle_id: replacementVehicleId,
    amount: 460,
    transaction_date: '2026-11-12',
    description: 'Uppercase vehicle UUID fixture',
  });
  expect(relinkedLocally.find((row) => row.id === '10000000-0000-4000-8000-000000000013')).toMatchObject({
    vehicle_allocations: [
      { vehicle_id: replacementVehicleId, amount: 65, note: 'broken link' },
      { vehicle_id: replacementVehicleId, amount: 35, note: 'existing link' },
    ],
    amount: 100,
    transaction_date: '2026-11-12',
    description: 'Mixed-case vehicle allocation fixture',
  });
  expect(relinkedLocally.find((row) => row.id === '10000000-0000-4000-8000-000000000009')).toMatchObject({
    vehicle_id: missingVehicleId,
    amount: 1110,
    transaction_date: '2026-11-13',
    description: 'Added during relink confirmation',
  });

  const repairedVehicleLedgerBeforeReload = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  });
  await page.reload();
  await expect(page.locator('#btnNewRecord')).toBeVisible();
  const repairedVehicleLedgerAfterReload = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'));
  expect(repairedVehicleLedgerAfterReload).toEqual(repairedVehicleLedgerBeforeReload);
  expect(repairedVehicleLedgerAfterReload.find((row) => row.id === '10000000-0000-4000-8000-000000000002'))
    .toMatchObject({
      vehicle_id: replacementVehicleId,
      amount: 200,
      transaction_date: '2026-11-06',
      description: 'Repair fixture daily expense',
    });
  expect(repairedVehicleLedgerAfterReload.find((row) => row.id === '10000000-0000-4000-8000-000000000005'))
    .toMatchObject({
      vehicle_id: replacementVehicleId,
      amount: 325,
      transaction_date: '2026-11-09',
      description: 'Repair fixture remaining expense',
    });
  expect(repairedVehicleLedgerAfterReload.find((row) => row.id === '10000000-0000-4000-8000-000000000012'))
    .toMatchObject({
      vehicle_id: replacementVehicleId,
      amount: 460,
      transaction_date: '2026-11-12',
      description: 'Uppercase vehicle UUID fixture',
    });
  expect(repairedVehicleLedgerAfterReload.find((row) => row.id === '10000000-0000-4000-8000-000000000013'))
    .toMatchObject({
      vehicle_allocations: [
        { vehicle_id: replacementVehicleId, amount: 65, note: 'broken link' },
        { vehicle_id: replacementVehicleId, amount: 35, note: 'existing link' },
      ],
      amount: 100,
      transaction_date: '2026-11-12',
      description: 'Mixed-case vehicle allocation fixture',
    });
  expect(repairedVehicleLedgerAfterReload.find((row) => row.id === '10000000-0000-4000-8000-000000000009'))
    .toMatchObject({
      vehicle_id: missingVehicleId,
      amount: 1110,
      transaction_date: '2026-11-13',
      description: 'Added during relink confirmation',
    });
  await page.evaluate(() => { delete navigator.onLine; });

  await page.locator('#btnOpenSettingsMobile').click();
  await page.locator('#brokenLinkRepairBackupConfirmed').check();
  const invoiceSelect = page.locator(
    `[data-broken-parent-type="customer_invoice"][data-broken-parent-id="${missingInvoiceId}"]`,
  );
  await expect(invoiceSelect).toBeVisible();
  await expect(invoiceSelect.locator('xpath=..')).toContainText('— 2 پیوند');
  await invoiceSelect.selectOption(replacementInvoiceId);
  const paymentsBeforeConfirmation = await page.evaluate((mixedCaseId) => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return [
      rows.find((row) => row.id === '10000000-0000-4000-8000-000000000004'),
      rows.find((row) => row.id === mixedCaseId),
    ];
  }, mixedCaseInvoicePaymentId);
  expect(paymentsBeforeConfirmation.map((row) => row.customer_invoice_id)).toEqual([
    missingInvoiceId,
    missingInvoiceId.toUpperCase(),
  ]);
  await invoiceSelect.locator('xpath=..')
    .getByRole('button', { name: 'پیوند به فاکتور انتخاب‌شده' }).click();
  expect(confirmationMessage).toContain('فاکتور');
  expect(confirmationMessage).toContain('مبلغ، تاریخ و شرح');
  await expect.poll(async () => page.evaluate((mixedCaseId) => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return [
      rows.find((row) => row.id === '10000000-0000-4000-8000-000000000004'),
      rows.find((row) => row.id === mixedCaseId),
    ];
  }, mixedCaseInvoicePaymentId)).toEqual([
    expect.objectContaining({
      customer_invoice_id: replacementInvoiceId,
      amount: 450,
      transaction_date: '2026-11-08',
      description: 'Missing invoice payment fixture',
    }),
    expect.objectContaining({
      customer_invoice_id: replacementInvoiceId,
      amount: 275,
      transaction_date: '2026-11-09',
      description: 'Mixed-case missing invoice payment fixture',
    }),
  ]);

  await page.locator('#brokenLinkRepairBackupConfirmed').check();
  const remittanceSelect = page.locator(
    `[data-broken-parent-type="remittance"][data-broken-parent-id="${secondMissingRemittanceId}"]`,
  );
  await expect(remittanceSelect).toHaveCount(1);
  await remittanceSelect.selectOption(replacementRemittanceId);
  await expect(remittanceSelect.locator('xpath=..')).toContainText('— 2 پیوند');
  await remittanceSelect.locator('xpath=..')
    .getByRole('button', { name: 'پیوند به حواله انتخاب‌شده' }).click();
  await expect.poll(async () => {
    const saved = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]'));
    return saved.find((row) => row.id === '10000000-0000-4000-8000-000000000003')?.remittance_id;
  }).toBe(replacementRemittanceId);
  await expect.poll(async () => page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return rows.find((row) => row.id === '10000000-0000-4000-8000-000000000007')
      ?.funding_remittance_id;
  })).toBe(replacementRemittanceId);
  const sharedRemittanceRows = await page.evaluate(() => ({
    saraf: JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]')
      .find((row) => row.id === '10000000-0000-4000-8000-000000000003'),
    daily: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .find((row) => row.id === '10000000-0000-4000-8000-000000000007'),
  }));
  expect(sharedRemittanceRows.saraf).toMatchObject({
    remittance_id: replacementRemittanceId,
    amount: 700,
    transaction_date: '2026-11-07',
    description: 'Repair fixture relink entry',
  });
  expect(sharedRemittanceRows.daily).toMatchObject({
    funding_remittance_id: replacementRemittanceId,
    amount: 875,
    transaction_date: '2026-11-11',
    description: 'Shared broken remittance daily expense',
  });

  await page.locator('#brokenLinkRepairBackupConfirmed').check();
  makeMissingRemittanceAvailableDuringSync = true;
  delayedRemittanceSyncReadReached = false;
  delayNextRemittanceSyncRead = true;
  await page.locator('#btnSyncNowSettings').click();
  await expect.poll(() => delayedRemittanceSyncReadReached).toBe(true);
  await page.locator('#btnUnlinkApprovedBrokenLinks').click();
  expect(confirmationMessage).toContain('پیوندهای مستقیمِ 3 شناسهٔ ناموجود جدا شود؟');
  addNewBrokenLinkDuringSync = true;
  const beforeDelayedUnlink = await page.evaluate(() => ({
    saraf: JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]'),
    daily: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
  }));
  expect(beforeDelayedUnlink.saraf[0].remittance_id).toBe(missingRemittanceId);
  expect(beforeDelayedUnlink.saraf.find((row) => row.id === approvedSarafRemittanceLinkId)
    .remittance_id).toBe(stillMissingRemittanceId);
  expect(beforeDelayedUnlink.daily.find((row) => row.id === '10000000-0000-4000-8000-000000000006')
    .funding_remittance_id).toBe(stillMissingRemittanceId);
  addNewSarafLinkDuringSync = true;
  releaseDelayedRemittanceSyncRead();
  await expect.poll(async () => {
    const saved = await page.evaluate(() => ({
      saraf: JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]'),
      daily: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
    }));
    return {
      sarafLink: saved.saraf.find((row) => row.id === '10000000-0000-4000-8000-000000000001')
        ?.remittance_id,
      approvedSarafLink: saved.saraf.find((row) => row.id === approvedSarafRemittanceLinkId)
        ?.remittance_id,
      newlyArrivedSarafLink: saved.saraf.find((row) => row.id === newlyArrivedSarafLinkId)
        ?.remittance_id,
      restoredLink: saved.daily.find((row) => row.id === '10000000-0000-4000-8000-000000000006')
        ?.funding_remittance_id,
    };
  }).toEqual({
    sarafLink: missingRemittanceId,
    approvedSarafLink: null,
    newlyArrivedSarafLink: stillMissingRemittanceId,
    restoredLink: null,
  });
  const savedLocally = await page.evaluate(() => ({
    saraf: JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]'),
    daily: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
  }));
  expect(savedLocally.saraf).toHaveLength(4);
  expect(savedLocally.saraf.find((row) => row.id === '10000000-0000-4000-8000-000000000001'))
    .toMatchObject({
      remittance_id: missingRemittanceId,
      amount: 1250,
      transaction_date: '2026-11-06',
      description: 'Repair fixture Saraf entry',
    });
  expect(savedLocally.saraf.find((row) => row.id === '10000000-0000-4000-8000-000000000003'))
    .toMatchObject({
      remittance_id: replacementRemittanceId,
      amount: 700,
      transaction_date: '2026-11-07',
      description: 'Repair fixture relink entry',
      _pending_sync: false,
    });
  expect(savedLocally.saraf.find((row) => row.id === approvedSarafRemittanceLinkId))
    .toMatchObject({
      remittance_id: null,
      amount: 560,
      transaction_date: '2026-11-13',
      description: 'Approved Saraf repair fixture',
    });
  expect(savedLocally.saraf.find((row) => row.id === newlyArrivedSarafLinkId))
    .toMatchObject({
      remittance_id: stillMissingRemittanceId,
      amount: 610,
      transaction_date: '2026-11-14',
      description: 'New Saraf entry linked during repair sync',
      _pending_sync: false,
    });
  expect(savedLocally.daily).toHaveLength(9);
  expect(savedLocally.daily.find((row) => row.id === '10000000-0000-4000-8000-000000000002')).toMatchObject({
    vehicle_id: replacementVehicleId,
    amount: 200,
    transaction_date: '2026-11-06',
    description: 'Repair fixture daily expense',
  });
  expect(savedLocally.daily.find((row) => row.id === '10000000-0000-4000-8000-000000000005')).toMatchObject({
    vehicle_id: replacementVehicleId,
    amount: 325,
    transaction_date: '2026-11-09',
    description: 'Repair fixture remaining expense',
  });
  expect(savedLocally.daily.find((row) => row.id === '10000000-0000-4000-8000-000000000012')).toMatchObject({
    vehicle_id: replacementVehicleId,
    amount: 460,
    transaction_date: '2026-11-12',
    description: 'Uppercase vehicle UUID fixture',
  });
  expect(savedLocally.daily.find((row) => row.id === '10000000-0000-4000-8000-000000000013')).toMatchObject({
    vehicle_allocations: [
      { vehicle_id: replacementVehicleId, amount: 65, note: 'broken link' },
      { vehicle_id: replacementVehicleId, amount: 35, note: 'existing link' },
    ],
    amount: 100,
    transaction_date: '2026-11-12',
    description: 'Mixed-case vehicle allocation fixture',
  });
  expect(savedLocally.daily.find((row) => row.id === '10000000-0000-4000-8000-000000000004')).toMatchObject({
    customer_invoice_id: replacementInvoiceId,
    amount: 450,
    transaction_date: '2026-11-08',
    description: 'Missing invoice payment fixture',
  });
  expect(savedLocally.daily.find((row) => row.id === '10000000-0000-4000-8000-000000000006')).toMatchObject({
    funding_remittance_id: null,
    amount: 525,
    transaction_date: '2026-11-10',
    description: 'Still missing remittance fixture',
  });
  expect(savedLocally.daily.find((row) => row.id === newlyBrokenExpenseId)).toMatchObject({
    funding_remittance_id: stillMissingRemittanceId,
    amount: 940,
    transaction_date: '2026-11-12',
    description: 'New expense linked during repair sync',
  });
  expect(savedLocally.daily.find((row) => row.id === '10000000-0000-4000-8000-000000000007')).toMatchObject({
    funding_remittance_id: replacementRemittanceId,
    amount: 875,
    transaction_date: '2026-11-11',
    description: 'Shared broken remittance daily expense',
    _pending_sync: false,
  });
  const writesBeforeRepairSync = writes.length;
  await page.locator('#btnSyncNowSettings').click();
  await expect.poll(() => writes.slice(writesBeforeRepairSync)
    .filter((item) => item.table === 'daily_transactions')
    .flatMap((item) => item.rows)
    .some((row) => row.id === '10000000-0000-4000-8000-000000000006')).toBe(true);
  await expect.poll(() => writes.filter((item) => item.table === 'daily_transactions')
    .flatMap((item) => item.rows)
    .some((row) => row.id === '10000000-0000-4000-8000-000000000004')).toBe(true);
  const sarafWrites = writes.filter((item) => item.table === 'saraf_transactions');
  const sarafRowsWritten = sarafWrites.flatMap((item) => item.rows);
  expect(sarafRowsWritten.find((row) => row.id === '10000000-0000-4000-8000-000000000003')
    ?.remittance_id).toBe(replacementRemittanceId);
  expect(sarafRowsWritten.filter((row) => row.id === approvedSarafRemittanceLinkId).at(-1))
    .toMatchObject({
      remittance_id: null,
      amount: 560,
      transaction_date: '2026-11-13',
      description: 'Approved Saraf repair fixture',
    });
  expect(sarafRowsWritten.some((row) => row.id === newlyArrivedSarafLinkId)).toBe(false);
  const dailyWrites = writes.filter((item) => item.table === 'daily_transactions');
  expect(dailyWrites.flatMap((item) => item.rows)
    .find((row) => row.id === '10000000-0000-4000-8000-000000000007')).toMatchObject({
      funding_remittance_id: replacementRemittanceId,
      amount: 875,
      transaction_date: '2026-11-11',
      description: 'Shared broken remittance daily expense',
    });
  const expenseWrite = dailyWrites.flatMap((item) => item.rows)
    .filter((row) => row.id === '10000000-0000-4000-8000-000000000005')
    .at(-1);
  expect(expenseWrite).toMatchObject({
    vehicle_id: replacementVehicleId,
    amount: 325,
    transaction_date: '2026-11-09',
    description: 'Repair fixture remaining expense',
  });
  const stillBrokenLinkWrite = dailyWrites.flatMap((item) => item.rows)
    .filter((row) => row.id === '10000000-0000-4000-8000-000000000006')
    .at(-1);
  expect(stillBrokenLinkWrite).toMatchObject({
    funding_remittance_id: null,
    amount: 525,
    transaction_date: '2026-11-10',
    description: 'Still missing remittance fixture',
  });
  expect(writes.slice(writesBeforeRepairSync)
    .filter((item) => item.table === 'daily_transactions')
    .flatMap((item) => item.rows)
    .find((row) => row.id === '10000000-0000-4000-8000-000000000006'))
    .toMatchObject({
      funding_remittance_id: null,
      amount: 525,
      transaction_date: '2026-11-10',
      description: 'Still missing remittance fixture',
    });
  expect(dailyWrites.flatMap((item) => item.rows)
    .some((row) => row.id === '10000000-0000-4000-8000-000000000002')).toBe(false);
  const invoicePaymentWrites = dailyWrites.flatMap((item) => item.rows)
    .filter((row) => [
      '10000000-0000-4000-8000-000000000004',
      mixedCaseInvoicePaymentId,
    ].includes(row.id));
  expect(invoicePaymentWrites).toEqual(expect.arrayContaining([
    expect.objectContaining({
      id: '10000000-0000-4000-8000-000000000004',
      customer_invoice_id: replacementInvoiceId,
      amount: 450,
      transaction_date: '2026-11-08',
      description: 'Missing invoice payment fixture',
    }),
    expect.objectContaining({
      id: mixedCaseInvoicePaymentId,
      customer_invoice_id: replacementInvoiceId,
      amount: 275,
      transaction_date: '2026-11-09',
      description: 'Mixed-case missing invoice payment fixture',
    }),
  ]));

  const repairedDailyLedgerBeforeReload = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  });
  await page.reload();
  await expect(page.locator('#btnNewRecord')).toBeVisible();
  const repairedDailyLedgerAfterReload = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'));
  expect(repairedDailyLedgerAfterReload).toEqual(repairedDailyLedgerBeforeReload);
  expect(repairedDailyLedgerAfterReload.find((row) => row.id === '10000000-0000-4000-8000-000000000002'))
    .toMatchObject({
      vehicle_id: replacementVehicleId,
      amount: 200,
      transaction_date: '2026-11-06',
      description: 'Repair fixture daily expense',
    });
  await expect.poll(async () => page.evaluate((newSarafId) => {
    const saraf = JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]')
      .find((row) => row.id === '10000000-0000-4000-8000-000000000003');
    const newSaraf = JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]')
      .find((row) => row.id === newSarafId);
    const daily = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .find((row) => row.id === '10000000-0000-4000-8000-000000000007');
    return {
      saraf: saraf && {
        remittance_id: saraf.remittance_id,
        amount: saraf.amount,
        transaction_date: saraf.transaction_date,
        description: saraf.description,
      },
      newSaraf: newSaraf && {
        remittance_id: newSaraf.remittance_id,
        amount: newSaraf.amount,
        transaction_date: newSaraf.transaction_date,
        description: newSaraf.description,
      },
      daily: daily && {
        funding_remittance_id: daily.funding_remittance_id,
        amount: daily.amount,
        transaction_date: daily.transaction_date,
        description: daily.description,
      },
    };
  }, newlyArrivedSarafLinkId)).toEqual({
    saraf: {
      remittance_id: replacementRemittanceId,
      amount: 700,
      transaction_date: '2026-11-07',
      description: 'Repair fixture relink entry',
    },
    newSaraf: {
      remittance_id: stillMissingRemittanceId,
      amount: 610,
      transaction_date: '2026-11-14',
      description: 'New Saraf entry linked during repair sync',
    },
    daily: {
      funding_remittance_id: replacementRemittanceId,
      amount: 875,
      transaction_date: '2026-11-11',
      description: 'Shared broken remittance daily expense',
    },
  });

  // Keep the round-trip focused on the repaired pair; this larger test fixture
  // intentionally contains other broken references for its unlink scenarios.
  await page.evaluate(({ replacementRemittanceId }) => {
    const remittances = JSON.parse(localStorage.getItem('gomrok_remittances') || '[]');
    const saraf = JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]');
    const daily = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    const keep = (rows, id) => rows.filter((row) => row.id === id);
    const values = {
      gomrok_records: [{
        id: '00000000-0000-4000-8000-00000000b909',
        plate_number: 'BLH464',
        customer_name: 'Replacement fixture',
        remittance_id: replacementRemittanceId,
        truck_commission: 700,
      }],
      gomrok_remittances: keep(remittances, replacementRemittanceId),
      gomrok_partners: [],
      gomrok_partner_transactions: [],
      gomrok_saraf_transactions: [
        {
          id: '10000000-0000-4000-8000-000000000012',
          transaction_type: 'advance',
          amount: 700,
          transaction_date: '2026-11-06',
          description: 'Repair fixture Saraf advance',
          remittance_id: replacementRemittanceId,
        },
        ...keep(saraf, '10000000-0000-4000-8000-000000000003'),
      ],
      gomrok_daily_transactions: keep(daily, '10000000-0000-4000-8000-000000000007'),
      gomrok_customer_invoices: [],
      gomrok_remittance_receipts: [],
      gomrok_clearance_tracking_cases: [],
    };
    for (const [key, value] of Object.entries(values)) {
      localStorage.setItem(key, JSON.stringify(value));
    }
  }, { replacementRemittanceId });
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator('#btnNewRecord')).toBeVisible();

  await page.locator('#btnOpenSettingsMobile').click();
  const repairedBackupDownload = page.waitForEvent('download');
  await page.locator('#btnBackupExport').click();
  const repairedBackup = await repairedBackupDownload;
  const repairedBackupData = JSON.parse(await readFile(await repairedBackup.path(), 'utf8'));
  const backupSaraf = repairedBackupData.data.sarafTransactions.find(
    (row) => row.id === '10000000-0000-4000-8000-000000000003',
  );
  const backupDaily = repairedBackupData.data.dailyTransactions.find(
    (row) => row.id === '10000000-0000-4000-8000-000000000007',
  );
  expect(repairedBackupData.data.remittances.some((row) => row.id === replacementRemittanceId)).toBe(true);
  expect(backupSaraf).toMatchObject({
    remittance_id: replacementRemittanceId,
    amount: 700,
    transaction_date: '2026-11-07',
    description: 'Repair fixture relink entry',
  });
  expect(backupDaily).toMatchObject({
    funding_remittance_id: replacementRemittanceId,
    amount: 875,
    transaction_date: '2026-11-11',
    description: 'Shared broken remittance daily expense',
  });

  await page.evaluate(() => {
    for (const key of [
      'gomrok_records',
      'gomrok_remittances',
      'gomrok_partners',
      'gomrok_partner_transactions',
      'gomrok_saraf_transactions',
      'gomrok_daily_transactions',
      'gomrok_customer_invoices',
      'gomrok_remittance_receipts',
      'gomrok_clearance_tracking_cases',
      'gomrok_audit_events',
    ]) {
      localStorage.setItem(key, '[]');
    }
  });
  await page.reload();
  await expect(page.locator('#btnNewRecord')).toBeVisible();
  await page.locator('#btnOpenSettingsMobile').click();
  await page.locator('#btnBackupRestore').click();
  await page.locator('#backupFileInput').setInputFiles({
    name: repairedBackup.suggestedFilename(),
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(repairedBackupData)),
  });
  await expect(page.locator('#backupPreviewDetails')).toBeVisible();
  await page.locator('#backupRestoreConfirm').click();
  await expect(page.locator('.toast-success').last()).toContainText('بازگردانی بدون حذف');

  const restoredPair = await page.evaluate(() => ({
    remittance: JSON.parse(localStorage.getItem('gomrok_remittances') || '[]')
      .find((row) => row.id === '00000000-0000-4000-8000-00000000a909'),
    saraf: JSON.parse(localStorage.getItem('gomrok_saraf_transactions') || '[]')
      .find((row) => row.id === '10000000-0000-4000-8000-000000000003'),
    daily: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .find((row) => row.id === '10000000-0000-4000-8000-000000000007'),
  }));
  expect(restoredPair.remittance).toMatchObject({ id: replacementRemittanceId });
  expect(restoredPair.saraf).toMatchObject({
    remittance_id: replacementRemittanceId,
    amount: 700,
    transaction_date: '2026-11-07',
    description: 'Repair fixture relink entry',
  });
  expect(restoredPair.daily).toMatchObject({
    funding_remittance_id: replacementRemittanceId,
    amount: 875,
    transaction_date: '2026-11-11',
    description: 'Shared broken remittance daily expense',
  });

  await page.goto('/?view=saraf');
  await expect(page.locator('#sarafView')).toBeVisible();
  const repairedSarafRow = page.locator('#sarafTransactionsBody tr')
    .filter({ hasText: 'Repair fixture relink entry' });
  await expect(repairedSarafRow).toHaveCount(1);
  await expect(repairedSarafRow).toContainText('H-909');
  await expect(repairedSarafRow).toContainText('700');
  await expect(repairedSarafRow).toContainText('Repair fixture relink entry');
  await expect(repairedSarafRow.locator('td').nth(0))
    .toHaveText(formatReportDate('2026-11-07'));

  await page.goto('/?view=daily&allDates=1&currency=AFN');
  await expect(page.locator('#dailyView')).toBeVisible();
  const repairedDailyRow = page.locator('#dailyTransactionsBody tr')
    .filter({ hasText: 'Shared broken remittance daily expense' });
  await expect(repairedDailyRow).toHaveCount(1);
  await expect(repairedDailyRow).toContainText('H-909');
  await expect(repairedDailyRow).toContainText('875');
  await expect(repairedDailyRow).toContainText('Shared broken remittance daily expense');
  await expect(repairedDailyRow.locator('td').nth(0))
    .toHaveText(formatReportDate('2026-11-11'));
  expect(pageErrors).toEqual([]);
});

test('unlink repair removes only repaired links from the refreshed candidate list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const missingRemittanceId = '00000000-0000-4000-8000-00000000e101';
  const missingInvoiceId = '00000000-0000-4000-8000-00000000e202';
  const replacementInvoiceId = '00000000-0000-4000-8000-00000000e909';
  const expenseId = '10000000-0000-4000-8000-000000000094';
  const paymentId = '10000000-0000-4000-8000-000000000095';
  const replacementInvoice = {
    id: replacementInvoiceId,
    invoice_number: 'INV-909',
    customer_name: 'Unrelated candidate fixture',
    amount: 500,
    invoice_date: '2026-11-15',
    due_date: '',
    description: 'Replacement invoice fixture',
    vehicle_id: null,
    created_at: '2026-11-15T00:00:00.000Z',
    updated_at: '2026-11-15T00:00:00.000Z',
    sync_revision: 1,
  };

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (request.method() === 'GET') {
        if (table === 'customer_invoices') {
          const idFilter = url.searchParams.get('id') || '';
          const rows = idFilter
            ? (idFilter.includes(replacementInvoiceId) ? [replacementInvoice] : [])
            : [replacementInvoice];
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      if (['POST', 'PATCH'].includes(request.method())) {
        const received = request.postDataJSON();
        const rows = Array.isArray(received) ? received : [received];
        return route.fulfill({
          status: request.method() === 'POST' ? 201 : 200,
          contentType: 'application/json',
          body: JSON.stringify(rows.map((row) => ({ ...row, sync_revision: 1 }))),
        });
      }
      return route.fulfill({ status: 204, body: '' });
    }
    return route.abort();
  });

  await page.addInitScript(({
    fixtureUser,
    missingRemittanceId,
    missingInvoiceId,
    replacementInvoice,
    expenseId,
    paymentId,
  }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([{
      ...replacementInvoice,
      _pending_sync: false,
    }]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([
      {
        id: expenseId,
        transaction_type: 'expense',
        category: 'other_expense',
        partner_id: null,
        customer_invoice_id: null,
        vehicle_id: null,
        funding_remittance_id: missingRemittanceId,
        amount: 640,
        transaction_date: '2026-11-14',
        description: 'Approved unlink fixture',
        _pending_sync: true,
      },
      {
        id: paymentId,
        transaction_type: 'customer_payment',
        category: 'customer_payment',
        partner_id: null,
        customer_invoice_id: missingInvoiceId,
        vehicle_id: null,
        funding_remittance_id: null,
        amount: 125,
        transaction_date: '2026-11-15',
        description: 'Unrelated invoice candidate fixture',
        _pending_sync: true,
      },
    ]));
  }, {
    fixtureUser: user,
    missingRemittanceId,
    missingInvoiceId,
    replacementInvoice,
    expenseId,
    paymentId,
  });

  await page.goto('/');
  await expect(page.locator('#btnNewRecord')).toBeVisible();
  await page.locator('#btnOpenSettingsMobile').click();
  const candidateList = page.locator('#brokenVehicleRelinkList');
  await expect(candidateList).toContainText(missingRemittanceId.slice(-6));
  await expect(candidateList).toContainText(missingInvoiceId.slice(-6));
  const unrelatedInvoiceSelect = page.locator(
    `[data-broken-parent-type="customer_invoice"][data-broken-parent-id="${missingInvoiceId}"]`,
  );
  await expect(unrelatedInvoiceSelect).toBeVisible();
  await expect(unrelatedInvoiceSelect.locator('option')).toHaveCount(2);

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnBackupExport').click();
  await downloadPromise;
  await page.locator('#brokenLinkRepairBackupConfirmed').check();
  await expect(page.locator('#btnUnlinkApprovedBrokenLinks')).toBeEnabled();

  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#btnUnlinkApprovedBrokenLinks').click();
  await expect.poll(() => page.evaluate((id) => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return rows.find((row) => row.id === id)?.funding_remittance_id ?? null;
  }, expenseId)).toBeNull();
  await expect(candidateList).not.toContainText(missingRemittanceId.slice(-6));
  await expect(candidateList).toContainText(missingInvoiceId.slice(-6));
  await expect(unrelatedInvoiceSelect.locator('option')).toHaveCount(2);

  await page.locator('#btnCloseSettingsModal').click();
  await page.locator('#btnOpenSettingsMobile').click();
  await expect(candidateList).not.toContainText(missingRemittanceId.slice(-6));
  await expect(candidateList).toContainText(missingInvoiceId.slice(-6));
  await expect(unrelatedInvoiceSelect).toBeVisible();
  await expect(unrelatedInvoiceSelect.locator('option')).toHaveCount(2);
});

test('dismissing unlink confirmation preserves ledger data during a delayed sync', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const missingId = '00000000-0000-4000-8000-00000000d101';
  const expenseId = '10000000-0000-4000-8000-000000000091';
  let delayNextRemittanceRead = false;
  let delayedRemittanceReadReached = false;
  let releaseDelayedRemittanceRead;
  let confirmationMessage = '';

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (request.method() === 'GET') {
        if (table === 'remittances' && delayNextRemittanceRead &&
            url.searchParams.get('select') === '*') {
          delayNextRemittanceRead = false;
          delayedRemittanceReadReached = true;
          await new Promise((resolve) => { releaseDelayedRemittanceRead = resolve; });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      if (['POST', 'PATCH'].includes(request.method())) {
        const received = request.postDataJSON();
        const rows = Array.isArray(received) ? received : [received];
        return route.fulfill({
          status: request.method() === 'POST' ? 201 : 200,
          contentType: 'application/json',
          body: JSON.stringify(rows.map((row) => ({ ...row, sync_revision: 1 }))),
        });
      }
      return route.fulfill({ status: 204, body: '' });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, missingRemittanceId, transactionId }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([{
      id: transactionId,
      transaction_type: 'expense',
      category: 'other_expense',
      partner_id: null,
      customer_invoice_id: null,
      vehicle_id: null,
      funding_remittance_id: missingRemittanceId,
      amount: 640,
      transaction_date: '2026-11-14',
      description: 'Cancelled unlink fixture',
      _pending_sync: true,
    }]));
  }, {
    fixtureUser: user,
    missingRemittanceId: missingId,
    transactionId: expenseId,
  });

  await page.goto('/');
  await expect(page.locator('#btnNewRecord')).toBeVisible();
  await page.locator('#btnOpenSettingsMobile').click();
  await expect(page.locator('#brokenLinkRepairPanel')).toBeVisible();
  await expect(page.locator('#brokenLinkRepairPanel')).toContainText('00d101');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnBackupExport').click();
  await downloadPromise;
  await page.locator('#brokenLinkRepairBackupConfirmed').check();
  await expect(page.locator('#btnUnlinkApprovedBrokenLinks')).toBeEnabled();

  const syncSentinel = 'WAITING FOR CANCELLED UNLINK SYNC';
  await page.locator('#syncText').evaluate((element, sentinel) => {
    element.textContent = sentinel;
  }, syncSentinel);
  delayNextRemittanceRead = true;
  await page.locator('#btnSyncNowSettings').click();
  await expect.poll(() => delayedRemittanceReadReached).toBe(true);

  const snapshot = async () => page.evaluate((id) => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    const row = rows.find((candidate) => candidate.id === id);
    return row && {
      id: row.id,
      vehicle_id: row.vehicle_id ?? null,
      partner_id: row.partner_id ?? null,
      funding_remittance_id: row.funding_remittance_id ?? null,
      customer_invoice_id: row.customer_invoice_id ?? null,
      amount: row.amount,
      transaction_date: row.transaction_date,
      description: row.description,
    };
  }, expenseId);
  const beforeDismissal = await snapshot();
  expect(beforeDismissal).toMatchObject({
    funding_remittance_id: missingId,
    amount: 640,
    transaction_date: '2026-11-14',
    description: 'Cancelled unlink fixture',
  });

  page.on('dialog', async (dialog) => {
    confirmationMessage = dialog.message();
    await dialog.dismiss();
  });
  await page.locator('#btnUnlinkApprovedBrokenLinks').click();
  expect(confirmationMessage).toContain('پیوندهای مستقیمِ');
  expect(await snapshot()).toEqual(beforeDismissal);

  releaseDelayedRemittanceRead();
  await expect(page.locator('#syncText')).not.toHaveText(syncSentinel);
  await page.waitForTimeout(150);
  expect(await snapshot()).toEqual(beforeDismissal);
});

test('invoice relink changes only the payment approved before a paused sync', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const missingInvoiceId = '00000000-0000-4000-8000-00000000e101';
  const replacementInvoiceId = '00000000-0000-4000-8000-00000000e909';
  const approvedPaymentId = '10000000-0000-4000-8000-000000000121';
  const laterPaymentId = '10000000-0000-4000-8000-000000000122';
  let delayNextDailyRead = false;
  let delayedDailyReadReached = false;
  let releaseDelayedDailyRead;
  let addPaymentDuringPausedRead = false;
  const writes = [];

  const replacementInvoice = {
    id: replacementInvoiceId,
    invoice_number: 'INV-909',
    customer_name: 'Invoice repair customer',
    amount: 1500,
    invoice_date: '2026-11-01',
    due_date: '',
    description: 'Replacement invoice',
    vehicle_id: null,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    sync_revision: 1,
  };
  const laterPayment = {
    id: laterPaymentId,
    transaction_type: 'customer_payment',
    category: 'customer_payment',
    partner_id: null,
    customer_invoice_id: missingInvoiceId,
    vehicle_id: null,
    funding_remittance_id: null,
    amount: 275,
    transaction_date: '2026-11-09',
    description: 'Payment added during paused sync',
    updated_at: '2026-11-09T00:00:00.000Z',
    sync_revision: 1,
  };

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (request.method() === 'GET') {
        const idFilter = url.searchParams.get('id') || '';
        if (table === 'customer_invoices') {
          const rows = !idFilter || idFilter.includes(replacementInvoiceId)
            ? [replacementInvoice] : [];
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
        }
        if (table === 'daily_transactions') {
          if (delayNextDailyRead && !idFilter && url.searchParams.get('select') === '*') {
            delayNextDailyRead = false;
            delayedDailyReadReached = true;
            await new Promise((resolve) => { releaseDelayedDailyRead = resolve; });
          }
          const rows = addPaymentDuringPausedRead ? [laterPayment] : [];
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      if (['POST', 'PATCH'].includes(request.method())) {
        const received = request.postDataJSON();
        const rows = Array.isArray(received) ? received : [received];
        writes.push({ table, rows });
        const saved = rows.map((row) => ({ ...row, sync_revision: 1 }));
        return route.fulfill({
          status: request.method() === 'POST' ? 201 : 200,
          contentType: 'application/json',
          body: JSON.stringify(saved.length === 1 ? saved[0] : saved),
        });
      }
      return route.fulfill({ status: 204, body: '' });
    }
    return route.abort();
  });

  await page.addInitScript(({
    fixtureUser,
    missingInvoiceId: missingId,
    replacementInvoice,
    approvedPaymentId: paymentId,
  }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([{
      ...replacementInvoice,
      _pending_sync: false,
      _sync_base_revision: 1,
    }]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([{
      id: paymentId,
      transaction_type: 'customer_payment',
      category: 'customer_payment',
      partner_id: null,
      customer_invoice_id: missingId,
      vehicle_id: null,
      funding_remittance_id: null,
      amount: 450,
      transaction_date: '2026-11-08',
      description: 'Payment approved before sync',
      _pending_sync: true,
      _sync_base_revision: null,
    }]));
  }, {
    fixtureUser: user,
    missingInvoiceId,
    replacementInvoice,
    approvedPaymentId,
  });

  await page.goto('/');
  await expect(page.locator('#btnNewRecord')).toBeVisible();
  await expect(page.locator('#syncText')).toContainText('daily_transactions: INVOICE_PENDING');
  await page.locator('#btnOpenSettingsMobile').click();
  const invoiceSelect = page.locator(
    `[data-broken-parent-type="customer_invoice"][data-broken-parent-id="${missingInvoiceId}"]`,
  );
  await expect(invoiceSelect).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnBackupExport').click();
  await downloadPromise;
  await page.locator('#brokenLinkRepairBackupConfirmed').check();
  await invoiceSelect.selectOption(replacementInvoiceId);

  const syncSentinel = 'WAITING_FOR_APPROVED_INVOICE_PAYMENT_SYNC';
  await page.locator('#syncText').evaluate((element, sentinel) => {
    element.textContent = sentinel;
  }, syncSentinel);
  delayNextDailyRead = true;
  await page.locator('#btnSyncNowSettings').click();
  await expect.poll(() => delayedDailyReadReached).toBe(true);

  page.once('dialog', (dialog) => dialog.accept());
  await invoiceSelect.locator('xpath=..')
    .getByRole('button', { name: 'پیوند به فاکتور انتخاب‌شده' }).click();
  addPaymentDuringPausedRead = true;
  releaseDelayedDailyRead();

  await expect(page.locator('#syncText')).not.toHaveText(syncSentinel);
  await expect.poll(async () => page.evaluate(({
    approvedId,
    lateId,
    missingId,
    replacementId,
  }) => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    const approved = rows.find((row) => row.id === approvedId);
    const late = rows.find((row) => row.id === lateId);
    return {
      approved: approved && {
        customer_invoice_id: approved.customer_invoice_id,
        amount: approved.amount,
        transaction_date: approved.transaction_date,
        description: approved.description,
      },
      late: late && {
        customer_invoice_id: late.customer_invoice_id,
        amount: late.amount,
        transaction_date: late.transaction_date,
        description: late.description,
      },
      expectedIds: [missingId, replacementId],
    };
  }, {
    approvedId: approvedPaymentId,
    lateId: laterPaymentId,
    missingId: missingInvoiceId,
    replacementId: replacementInvoiceId,
  })).toEqual({
    approved: {
      customer_invoice_id: replacementInvoiceId,
      amount: 450,
      transaction_date: '2026-11-08',
      description: 'Payment approved before sync',
    },
    late: {
      customer_invoice_id: missingInvoiceId,
      amount: 275,
      transaction_date: '2026-11-09',
      description: 'Payment added during paused sync',
    },
    expectedIds: [missingInvoiceId, replacementInvoiceId],
  });
  await expect(invoiceSelect.locator('xpath=..')).toContainText('— 1 پیوند');
  expect(writes.flatMap((write) => write.rows).some((row) => row.id === laterPaymentId)).toBe(false);
});

test('dismissing relink confirmation preserves data and sync pauses repair safely', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const missingId = '00000000-0000-4000-8000-00000000d202';
  const replacementId = '00000000-0000-4000-8000-00000000d909';
  const expenseId = '10000000-0000-4000-8000-000000000092';
  const secondExpenseId = '10000000-0000-4000-8000-000000000093';
  let delayNextRemittanceRead = false;
  let delayedRemittanceReadReached = false;
  let releaseDelayedRemittanceRead;
  let confirmationMessage = '';
  const replacement = {
    id: replacementId,
    remittance_number: 'H-909',
    remittance_date: '2026-10-20',
    total_amount: 0,
    notes: '',
    created_at: '2026-10-20T00:00:00.000Z',
    updated_at: '2026-10-20T00:00:00.000Z',
    sync_revision: 1,
  };

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (request.method() === 'GET') {
        if (table === 'remittances' && delayNextRemittanceRead &&
            url.searchParams.get('select') === '*') {
          delayNextRemittanceRead = false;
          delayedRemittanceReadReached = true;
          await new Promise((resolve) => { releaseDelayedRemittanceRead = resolve; });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(table === 'remittances' ? [replacement] : []),
        });
      }
      if (['POST', 'PATCH'].includes(request.method())) {
        const received = request.postDataJSON();
        const rows = Array.isArray(received) ? received : [received];
        return route.fulfill({
          status: request.method() === 'POST' ? 201 : 200,
          contentType: 'application/json',
          body: JSON.stringify(rows.map((row) => ({ ...row, sync_revision: 1 }))),
        });
      }
      return route.fulfill({ status: 204, body: '' });
    }
    return route.abort();
  });

  await page.addInitScript(({
    fixtureUser,
    missingRemittanceId,
    syncedRemittance,
    transactionId,
    secondTransactionId,
  }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([{
      ...syncedRemittance,
      _pending_sync: false,
    }]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([
      {
        id: transactionId,
        transaction_type: 'expense',
        category: 'other_expense',
        partner_id: null,
        customer_invoice_id: null,
        vehicle_id: null,
        funding_remittance_id: missingRemittanceId,
        amount: 640,
        transaction_date: '2026-11-14',
        description: 'Cancelled relink fixture',
        _pending_sync: true,
      },
      {
        id: secondTransactionId,
        transaction_type: 'expense',
        category: 'other_expense',
        partner_id: null,
        customer_invoice_id: null,
        vehicle_id: null,
        funding_remittance_id: missingRemittanceId,
        amount: 215,
        transaction_date: '2026-11-15',
        description: 'Second cancelled relink fixture',
        _pending_sync: true,
      },
    ]));
  }, {
    fixtureUser: user,
    missingRemittanceId: missingId,
    syncedRemittance: replacement,
    transactionId: expenseId,
    secondTransactionId: secondExpenseId,
  });

  await page.goto('/');
  await expect(page.locator('#btnNewRecord')).toBeVisible();
  const remittanceParentCheck = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.endsWith('/remittances') &&
      response.request().method() === 'GET' &&
      url.searchParams.get('select') === 'id' &&
      (url.searchParams.get('id') || '').includes(missingId);
  });
  await page.locator('#btnOpenSettingsMobile').click();
  await remittanceParentCheck;
  await expect(page.locator('#brokenLinkRepairSummary'))
    .not.toContainText('در حال بررسی شناسه‌های والد در سرور…');
  await expect(page.locator('#brokenLinkRepairPanel')).toBeVisible();
  await expect(page.locator('#brokenLinkRepairPanel')).toContainText('00d202');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnBackupExport').click();
  await downloadPromise;
  await page.locator('#brokenLinkRepairBackupConfirmed').check();

  const remittanceSelect = page.locator(
    `[data-broken-parent-type="remittance"][data-broken-parent-id="${missingId}"]`,
  );
  await expect(remittanceSelect).toBeVisible();
  await expect(remittanceSelect.locator('xpath=..')).toContainText('— 2 پیوند');
  await remittanceSelect.selectOption(replacementId);

  const snapshot = async () => page.evaluate((ids) => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return ids.map((id) => {
      const row = rows.find((candidate) => candidate.id === id);
      return row && {
        id: row.id,
        vehicle_id: row.vehicle_id ?? null,
        partner_id: row.partner_id ?? null,
        funding_remittance_id: row.funding_remittance_id ?? null,
        customer_invoice_id: row.customer_invoice_id ?? null,
        amount: row.amount,
        transaction_date: row.transaction_date,
        description: row.description,
      };
    });
  }, [expenseId, secondExpenseId]);
  const beforeDismissal = await snapshot();
  const relinkButton = remittanceSelect.locator('xpath=..')
    .getByRole('button', { name: 'پیوند به حواله انتخاب‌شده' });
  await expect(relinkButton).toBeEnabled();
  page.on('dialog', async (dialog) => {
    confirmationMessage = dialog.message();
    await dialog.dismiss();
  });
  await relinkButton.click();
  expect(confirmationMessage).toContain('حواله');
  expect(confirmationMessage).toContain('مبلغ، تاریخ و شرح');
  expect(await snapshot()).toEqual(beforeDismissal);

  const syncSentinel = 'WAITING FOR CANCELLED RELINK SYNC';
  await page.locator('#syncText').evaluate((element, sentinel) => {
    element.textContent = sentinel;
  }, syncSentinel);
  delayNextRemittanceRead = true;
  await page.locator('#btnSyncNowSettings').click();
  await expect.poll(() => delayedRemittanceReadReached).toBe(true);

  expect(beforeDismissal).toEqual([
    {
      id: expenseId,
      vehicle_id: null,
      partner_id: null,
      funding_remittance_id: missingId,
      customer_invoice_id: null,
      amount: 640,
      transaction_date: '2026-11-14',
      description: 'Cancelled relink fixture',
    },
    {
      id: secondExpenseId,
      vehicle_id: null,
      partner_id: null,
      funding_remittance_id: missingId,
      customer_invoice_id: null,
      amount: 215,
      transaction_date: '2026-11-15',
      description: 'Second cancelled relink fixture',
    },
  ]);

  await expect(relinkButton).toBeEnabled();
  await relinkButton.click();
  expect(confirmationMessage).toContain('حواله');
  expect(confirmationMessage).toContain('مبلغ، تاریخ و شرح');
  expect(await snapshot()).toEqual(beforeDismissal);

  releaseDelayedRemittanceRead();
  await expect(page.locator('#syncText')).not.toHaveText(syncSentinel);
  await page.waitForTimeout(150);
  expect(await snapshot()).toEqual(beforeDismissal);
});

test('relinks approved vehicle UUIDs after casing changes during sync only', async ({ page }) => {
  const approvedExpenseId = '10000000-0000-4000-8000-000000000021';
  const newlyAddedExpenseId = '10000000-0000-4000-8000-000000000022';
  const writes = [];
  let delayNextDailyRead = false;
  let delayedDailyReadReached = false;
  let releaseDelayedDailyRead;
  let vehicleUuidCaseChangedBySync = false;

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (!url.pathname.startsWith('/rest/v1/')) return route.abort();

    const table = url.pathname.split('/').at(-1);
    if (request.method() === 'GET') {
      const idFilter = url.searchParams.get('id') || '';
      if (table === 'truck_commissions') {
        const vehicles = [{
          id: replacementVehicleId,
          plate_number: 'BLH464',
          container_number: '',
          customer_name: 'Replacement fixture',
          pre_entry_date: '2026-10-20',
          truck_commission: 0,
          license_fee: 0,
          driver_balance: 0,
          loading_cost: 0,
          border_expense: 0,
          staff_expense: 0,
          unloading_expense: 0,
          notes: '',
          created_at: '2026-10-20T00:00:00.000Z',
          updated_at: '2026-10-20T00:00:00.000Z',
          sync_revision: 1,
        }];
        const rows = idFilter
          ? vehicles.filter((vehicle) => idFilter.includes(vehicle.id))
          : vehicles;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
      }
      if (table === 'daily_transactions') {
        if (delayNextDailyRead && !idFilter && url.searchParams.get('select') === '*') {
          delayNextDailyRead = false;
          delayedDailyReadReached = true;
          await new Promise((resolve) => { releaseDelayedDailyRead = resolve; });
          vehicleUuidCaseChangedBySync = true;
        }
        const rows = [{
          id: approvedExpenseId,
          transaction_type: 'expense',
          category: 'other_expense',
          partner_id: null,
          customer_invoice_id: null,
          vehicle_id: vehicleUuidCaseChangedBySync
            ? missingVehicleId.toUpperCase()
            : missingVehicleId,
          amount: 325,
          transaction_date: '2026-11-09',
          description: 'Approved casing repair',
          updated_at: '2026-11-09T00:00:00.000Z',
          sync_revision: 1,
        }, ...(vehicleUuidCaseChangedBySync ? [{
          id: newlyAddedExpenseId,
          transaction_type: 'expense',
          category: 'other_expense',
          partner_id: null,
          customer_invoice_id: null,
          vehicle_id: missingVehicleId,
          amount: 940,
          transaction_date: '2026-11-10',
          description: 'Added during casing repair',
          updated_at: '2026-11-10T00:00:00.000Z',
          sync_revision: 1,
        }] : [])];
        const matchingRows = idFilter ? rows.filter((row) => idFilter.includes(row.id)) : rows;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(matchingRows) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }

    if (['POST', 'PATCH'].includes(request.method())) {
      const received = request.postDataJSON();
      const rows = Array.isArray(received) ? received : [received];
      writes.push({ table, rows });
      const saved = rows.map((row) => ({ ...row, sync_revision: 1 }));
      return route.fulfill({
        status: request.method() === 'POST' ? 201 : 200,
        contentType: 'application/json',
        body: JSON.stringify(saved.length === 1 ? saved[0] : saved),
      });
    }
    return route.fulfill({ status: 204, body: '' });
  });

  await page.addInitScript(({ fixtureUser, missingId }) => {
    if (sessionStorage.getItem('broken-link-case-race-seeded')) return;
    sessionStorage.setItem('broken-link-case-race-seeded', 'true');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([{
      id: '10000000-0000-4000-8000-000000000021',
      transaction_type: 'expense',
      category: 'other_expense',
      vehicle_id: missingId,
      amount: 325,
      transaction_date: '2026-11-09',
      description: 'Approved casing repair',
      _pending_sync: false,
    }]));
  }, { fixtureUser: user, missingId: missingVehicleId });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('#btnNewRecord')).toBeVisible();
  await page.locator('#btnOpenSettingsMobile').click();
  await expect(page.locator('#brokenLinkRepairPanel')).toBeVisible();
  const backupDownload = page.waitForEvent('download');
  await page.locator('#btnBackupExport').click();
  await backupDownload;
  await page.locator('#brokenLinkRepairBackupConfirmed').check();

  page.on('dialog', (dialog) => dialog.accept());
  const vehicleSelect = page.locator('[data-broken-parent-type="vehicle"]');
  await expect(vehicleSelect).toBeVisible();
  await vehicleSelect.selectOption(replacementVehicleId);
  delayNextDailyRead = true;
  await page.locator('#btnSyncNowSettings').click();
  await expect.poll(() => delayedDailyReadReached).toBe(true);
  await page.locator('#brokenLinkRepairBackupConfirmed').check();
  await vehicleSelect.selectOption(replacementVehicleId);
  await expect(vehicleSelect.locator('xpath=..')
    .getByRole('button', { name: 'پیوند به موتر انتخاب‌شده' })).toBeEnabled();
  await vehicleSelect.locator('xpath=..')
    .getByRole('button', { name: 'پیوند به موتر انتخاب‌شده' }).click();
  releaseDelayedDailyRead();

  await expect.poll(async () => page.evaluate((id) => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return rows.find((row) => row.id === id)?.vehicle_id;
  }, approvedExpenseId)).toBe(replacementVehicleId);
  await expect.poll(() => vehicleUuidCaseChangedBySync).toBe(true);
  const saved = await page.evaluate(({ approvedId, newId }) => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return {
      approved: rows.find((row) => row.id === approvedId),
      newlyAdded: rows.find((row) => row.id === newId),
    };
  }, { approvedId: approvedExpenseId, newId: newlyAddedExpenseId });
  expect(saved.approved).toMatchObject({
    vehicle_id: replacementVehicleId,
    amount: 325,
    transaction_date: '2026-11-09',
    description: 'Approved casing repair',
  });
  expect(saved.newlyAdded).toMatchObject({
    vehicle_id: missingVehicleId,
    amount: 940,
    transaction_date: '2026-11-10',
    description: 'Added during casing repair',
  });
  expect(writes.flatMap((write) => write.rows).some((row) => row.id === newlyAddedExpenseId)).toBe(false);
});

test('does not offer a server-confirmed invoice as a broken-link repair choice', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const existingInvoiceId = '00000000-0000-4000-8000-00000000e808';
  const paymentId = '10000000-0000-4000-8000-000000000148';
  const existingInvoice = {
    id: existingInvoiceId,
    invoice_number: 'INV-808',
    customer_name: 'Existing customer',
    amount: 1800,
    invoice_date: '2026-11-02',
    due_date: '',
    description: 'Invoice confirmed by server',
    vehicle_id: null,
    created_at: '2026-11-02T00:00:00.000Z',
    updated_at: '2026-11-02T00:00:00.000Z',
    sync_revision: 1,
  };
  let serverConfirmedInvoice = false;

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (request.method() === 'GET') {
        if (table === 'customer_invoices') {
          const idFilter = url.searchParams.get('id') || '';
          if (idFilter.includes(existingInvoiceId)) serverConfirmedInvoice = true;
          const rows = !idFilter || idFilter.includes(existingInvoiceId)
            ? [existingInvoice] : [];
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      if (['POST', 'PATCH'].includes(request.method())) {
        return route.fulfill({
          status: request.method() === 'POST' ? 201 : 200,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
      }
      return route.fulfill({ status: 204, body: '' });
    }
    return route.abort();
  });

  await page.addInitScript(({ fixtureUser, invoice, fixturePayment }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([{
      ...invoice,
      _pending_sync: false,
      _sync_base_revision: 1,
    }]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([fixturePayment]));
  }, {
    fixtureUser: user,
    invoice: existingInvoice,
    fixturePayment: {
      id: paymentId,
      transaction_type: 'customer_payment',
      category: 'customer_payment',
      partner_id: null,
      customer_invoice_id: existingInvoiceId,
      vehicle_id: null,
      funding_remittance_id: null,
      amount: 735,
      transaction_date: '2026-11-12',
      description: 'Payment for existing invoice',
      _pending_sync: false,
    },
  });

  await page.goto('/');
  await expect(page.locator('#btnNewRecord')).toBeVisible();
  await page.locator('#btnOpenSettingsMobile').click();
  await expect.poll(() => serverConfirmedInvoice).toBe(true);
  const invoiceSelect = page.locator(
    `[data-broken-parent-type="customer_invoice"][data-broken-parent-id="${existingInvoiceId}"]`,
  );
  await expect(invoiceSelect).toHaveCount(0);
  await expect(page.locator('#brokenVehicleRelinkList')).not.toContainText(existingInvoiceId.slice(-6));

  const savedPayment = await page.evaluate((id) => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    const row = rows.find((candidate) => candidate.id === id);
    return row && {
      customer_invoice_id: row.customer_invoice_id,
      amount: row.amount,
      transaction_date: row.transaction_date,
      description: row.description,
      category: row.category,
      partner_id: row.partner_id,
      vehicle_id: row.vehicle_id,
      funding_remittance_id: row.funding_remittance_id,
    };
  }, paymentId);
  expect(savedPayment).toEqual({
    customer_invoice_id: existingInvoiceId,
    amount: 735,
    transaction_date: '2026-11-12',
    description: 'Payment for existing invoice',
    category: 'customer_payment',
    partner_id: null,
    vehicle_id: null,
    funding_remittance_id: null,
  });
});

test('keeps payments for different missing invoices in separate repair choices', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const firstMissingInvoiceId = '00000000-0000-4000-8000-00000000e101';
  const secondMissingInvoiceId = '00000000-0000-4000-8000-00000000e202';
  const replacementInvoiceId = '00000000-0000-4000-8000-00000000e909';
  const firstPaymentId = '10000000-0000-4000-8000-000000000141';
  const secondPaymentId = '10000000-0000-4000-8000-000000000142';
  const otherInvoicePaymentId = '10000000-0000-4000-8000-000000000143';
  const writes = [];
  const replacementInvoice = {
    id: replacementInvoiceId,
    invoice_number: 'INV-909',
    customer_name: 'Replacement invoice',
    amount: 1500,
    invoice_date: '2026-11-01',
    due_date: '',
    description: 'Invoice available for repair',
    vehicle_id: null,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    sync_revision: 1,
  };
  const payments = [
    {
      id: firstPaymentId,
      transaction_type: 'customer_payment',
      category: 'customer_payment',
      partner_id: null,
      customer_invoice_id: firstMissingInvoiceId,
      vehicle_id: null,
      funding_remittance_id: null,
      amount: 450,
      transaction_date: '2026-11-08',
      description: 'First payment for first missing invoice',
      _pending_sync: true,
    },
    {
      id: secondPaymentId,
      transaction_type: 'customer_payment',
      category: 'customer_payment',
      partner_id: null,
      customer_invoice_id: firstMissingInvoiceId,
      vehicle_id: null,
      funding_remittance_id: null,
      amount: 275,
      transaction_date: '2026-11-09',
      description: 'Second payment for first missing invoice',
      _pending_sync: true,
    },
    {
      id: otherInvoicePaymentId,
      transaction_type: 'customer_payment',
      category: 'customer_payment',
      partner_id: null,
      customer_invoice_id: secondMissingInvoiceId,
      vehicle_id: null,
      funding_remittance_id: null,
      amount: 620,
      transaction_date: '2026-11-10',
      description: 'Payment for second missing invoice',
      _pending_sync: true,
    },
  ];

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (request.method() === 'GET') {
        if (table === 'customer_invoices') {
          const idFilter = url.searchParams.get('id') || '';
          const rows = !idFilter || idFilter.includes(replacementInvoiceId)
            ? [replacementInvoice] : [];
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      if (['POST', 'PATCH'].includes(request.method())) {
        const received = request.postDataJSON();
        const rows = Array.isArray(received) ? received : [received];
        writes.push({ table, rows });
        return route.fulfill({
          status: request.method() === 'POST' ? 201 : 200,
          contentType: 'application/json',
          body: JSON.stringify(rows.map((row) => ({ ...row, sync_revision: 1 }))),
        });
      }
      return route.fulfill({ status: 204, body: '' });
    }
    return route.abort();
  });

  await page.addInitScript(({
    fixtureUser,
    replacementInvoice,
    payments: fixturePayments,
  }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([]));
    localStorage.setItem('gomrok_customer_invoices', JSON.stringify([{
      ...replacementInvoice,
      _pending_sync: false,
      _sync_base_revision: 1,
    }]));
    localStorage.setItem('gomrok_saraf_transactions', JSON.stringify([]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify(fixturePayments));
  }, { fixtureUser: user, replacementInvoice, payments });

  await page.goto('/');
  await expect(page.locator('#btnNewRecord')).toBeVisible();
  const invoiceParentCheck = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.endsWith('/customer_invoices') &&
      response.request().method() === 'GET' &&
      url.searchParams.get('select') === 'id' &&
      (url.searchParams.get('id') || '').includes(firstMissingInvoiceId);
  });
  await page.locator('#btnOpenSettingsMobile').click();
  await invoiceParentCheck;
  await expect(page.locator('#brokenLinkRepairSummary'))
    .not.toContainText('در حال بررسی شناسه‌های والد در سرور…');
  const candidateList = page.locator('#brokenVehicleRelinkList');
  const firstInvoiceSelect = page.locator(
    `[data-broken-parent-type="customer_invoice"][data-broken-parent-id="${firstMissingInvoiceId}"]`,
  );
  const secondInvoiceSelect = page.locator(
    `[data-broken-parent-type="customer_invoice"][data-broken-parent-id="${secondMissingInvoiceId}"]`,
  );
  await expect(firstInvoiceSelect).toBeVisible();
  await expect(secondInvoiceSelect).toBeVisible();
  await expect(firstInvoiceSelect.locator('option')).toHaveCount(2);
  await expect(secondInvoiceSelect.locator('option')).toHaveCount(2);
  await expect(firstInvoiceSelect.locator('xpath=..')).toContainText('— 2 پیوند');
  await expect(secondInvoiceSelect.locator('xpath=..')).toContainText('— 1 پیوند');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnBackupExport').click();
  await downloadPromise;
  await page.locator('#brokenLinkRepairBackupConfirmed').check();
  await firstInvoiceSelect.selectOption(replacementInvoiceId);
  const firstInvoiceRepairButton = firstInvoiceSelect.locator('xpath=..')
    .getByRole('button', { name: 'پیوند به فاکتور انتخاب‌شده' });
  await expect(firstInvoiceRepairButton).toBeEnabled();
  page.once('dialog', (dialog) => dialog.accept());
  await firstInvoiceRepairButton.click();

  await expect.poll(() => page.evaluate(({ firstPaymentId, secondPaymentId, otherInvoicePaymentId }) => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return [firstPaymentId, secondPaymentId, otherInvoicePaymentId].map((id) => {
      const row = rows.find((candidate) => candidate.id === id);
      return row && {
        customer_invoice_id: row.customer_invoice_id,
        amount: row.amount,
        transaction_date: row.transaction_date,
        description: row.description,
        category: row.category,
        partner_id: row.partner_id,
        vehicle_id: row.vehicle_id,
        funding_remittance_id: row.funding_remittance_id,
      };
    });
  }, { firstPaymentId, secondPaymentId, otherInvoicePaymentId })).toEqual([
    {
      customer_invoice_id: replacementInvoiceId,
      amount: 450,
      transaction_date: '2026-11-08',
      description: 'First payment for first missing invoice',
      category: 'customer_payment',
      partner_id: null,
      vehicle_id: null,
      funding_remittance_id: null,
    },
    {
      customer_invoice_id: replacementInvoiceId,
      amount: 275,
      transaction_date: '2026-11-09',
      description: 'Second payment for first missing invoice',
      category: 'customer_payment',
      partner_id: null,
      vehicle_id: null,
      funding_remittance_id: null,
    },
    {
      customer_invoice_id: secondMissingInvoiceId,
      amount: 620,
      transaction_date: '2026-11-10',
      description: 'Payment for second missing invoice',
      category: 'customer_payment',
      partner_id: null,
      vehicle_id: null,
      funding_remittance_id: null,
    },
  ]);
  await expect(candidateList).not.toContainText(firstMissingInvoiceId.slice(-6));
  await expect(candidateList).toContainText(secondMissingInvoiceId.slice(-6));
  await expect(secondInvoiceSelect).toBeVisible();
  expect(writes.flatMap((write) => write.rows).some((row) => row.id === otherInvoicePaymentId)).toBe(false);
});
