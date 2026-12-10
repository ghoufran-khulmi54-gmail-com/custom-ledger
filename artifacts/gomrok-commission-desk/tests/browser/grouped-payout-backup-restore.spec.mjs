import { expect, test } from '@playwright/test';
import { createAccountingBackup } from '../../backup-domain.js';

const user = {
  id: 'grouped-payout-backup-fixture',
  email: 'grouped-payout-backup@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

const partnerIds = [
  '30000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000002',
  '30000000-0000-4000-8000-000000000003',
];
const remittanceId = '41000000-0000-4000-8000-000000000001';
const vehicleIds = [
  '41000000-0000-4000-8000-000000000002',
  '41000000-0000-4000-8000-000000000003',
];
const payoutId = '41000000-0000-4000-8000-000000000004';
const payoutGroupId = '41000000-0000-4000-8000-000000000005';
const payoutDescription = 'Grouped payout restored from backup';

function makeBackup() {
  const remittance = {
    id: remittanceId,
    remittance_number: 'BACKUP-GROUP-01',
    remittance_date: '2026-11-14',
    sender_name: 'Backup fixture',
    receiver_name: 'Backup fixture',
    total_amount: 10000,
    notes: '',
  };
  return createAccountingBackup({
    records: vehicleIds.map((id, index) => ({
      id,
      plate_number: `BACKUP-GROUP-${index + 1}`,
      container_number: `BACKUP-CONT-${index + 1}`,
      customer_name: `Test customer ${index + 1}`,
      remittance_id: remittanceId,
      truck_commission: 5000,
      license_fee: 0,
      driver_balance: 0,
      loading_cost: 0,
      border_expense: 0,
      staff_expense: 0,
      unloading_expense: 0,
      notes: '',
    })),
    remittances: [remittance],
    partners: partnerIds.map((id, index) => ({
      id,
      name: ['غفران', 'شریک دوم', 'شریک سوم'][index],
      share_percent: [52, 42, 6][index],
    })),
    partnerTransactions: [],
    sarafTransactions: [],
    dailyTransactions: [{
      id: payoutId,
      payout_group_id: payoutGroupId,
      transaction_type: 'partner_settlement',
      category: 'partner_settlement',
      partner_id: partnerIds[0],
      customer_invoice_id: null,
      vehicle_id: null,
      amount: 600,
      transaction_date: '2026-11-14',
      description: payoutDescription,
      created_at: '2026-11-14T12:00:00.000Z',
      updated_at: '2026-11-14T12:00:00.000Z',
      vehicle_allocations: [
        { vehicle_id: vehicleIds[0], amount: 350 },
        { vehicle_id: vehicleIds[1], amount: 250 },
      ],
    }],
    customerInvoices: [],
    remittanceReceipts: [],
    clearanceTrackingCases: [],
    localAuditEvents: [],
  });
}

async function openDailyPage(page) {
  const partners = partnerIds.map((id, index) => ({
    id,
    name: ['غفران', 'شریک دوم', 'شریک سوم'][index],
    share_percent: [52, 42, 6][index],
  }));
  await page.clock.install({ time: new Date('2026-11-14T12:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (!url.pathname.startsWith('/rest/v1/')) return route.abort();
    const table = url.pathname.split('/').at(-1);
    if (request.method() === 'GET') {
      const rows = table === 'partners' ? partners : [];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
    }
    if (request.method() === 'DELETE') return route.fulfill({ status: 204 });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
  });
  await page.addInitScript((fixtureUser) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'grouped-payout-backup-fixture-token',
      refresh_token: 'grouped-payout-backup-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
  }, user);

  await page.goto('/?view=daily');
  await expect(page.locator('#dailyView')).toBeVisible();
  await expect(page.locator('#syncText')).toHaveText('همگام با سرور');
  await page.context().setOffline(true);
}

async function openSettings(page) {
  await page.locator('#btnOpenSettings:visible, #btnOpenSettingsMobile:visible').first().click();
  await expect(page.locator('#settingsModal')).toBeVisible();
}

async function restoreBackupFromFile(page, backup, filename = 'grouped-payout-backup.json') {
  await openSettings(page);
  await page.locator('#btnBackupRestore').click();
  const download = page.waitForEvent('download');
  await page.locator('#backupFileInput').setInputFiles({
    name: filename,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(page.locator('#backupPreviewDetails')).toBeVisible();
  await page.locator('#backupRestoreConfirm').click();
  await download;
  await expect(page.locator('.toast-success').last()).toContainText('بازگردانی بدون حذف');
  await page.locator('#btnCloseSettingsModal').click();
}

async function snapshotAndTrackLocalWrites(page) {
  return page.evaluate(() => {
    const keys = {
      records: 'gomrok_records',
      remittances: 'gomrok_remittances',
      dailyTransactions: 'gomrok_daily_transactions',
    };
    const values = Object.fromEntries(Object.entries(keys).map(([name, key]) => [
      name, JSON.parse(localStorage.getItem(key) || '[]'),
    ]));
    window.__restoreStorageWrites = [];
    window.__trackRestoreStorageWrites = true;
    for (const method of ['setItem', 'removeItem', 'clear']) {
      const original = Storage.prototype[method];
      Storage.prototype[method] = function (...args) {
        if (window.__trackRestoreStorageWrites) {
          window.__restoreStorageWrites.push({ method, key: args[0] ?? null });
        }
        return original.apply(this, args);
      };
    }
    return values;
  });
}

test('the payout split preview is readable on mobile and can be cancelled safely', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDailyPage(page);
  const before = await snapshotAndTrackLocalWrites(page);
  let downloadCount = 0;
  page.on('download', () => { downloadCount += 1; });

  await openSettings(page);
  await page.locator('#btnBackupRestore').click();
  await page.locator('#backupFileInput').setInputFiles({
    name: 'grouped-payout-preview.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(makeBackup())),
  });

  const preview = page.locator('#backupPreviewDetails');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('۶۰۰');
  await expect(preview).toContainText('BACKUP-GROUP-1');
  await expect(preview).toContainText('۳۵۰');
  await expect(preview).toContainText('BACKUP-GROUP-2');
  await expect(preview).toContainText('۲۵۰');
  expect(await preview.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => window.__restoreStorageWrites)).toEqual([]);
  expect(downloadCount).toBe(0);

  await page.locator('#backupRestoreCancel').click();
  await expect(preview).toBeHidden();
  await expect(page.locator('#backupStatusText')).toContainText('هیچ داده‌ای تغییر نکرد');
  expect(await page.evaluate(() => window.__restoreStorageWrites)).toEqual([]);
  expect(downloadCount).toBe(0);
  const after = await page.evaluate(() => ({
    records: JSON.parse(localStorage.getItem('gomrok_records') || '[]'),
    remittances: JSON.parse(localStorage.getItem('gomrok_remittances') || '[]'),
    dailyTransactions: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
  }));
  expect(after).toEqual(before);
  await page.locator('#btnCloseSettingsModal').click();
  await page.context().setOffline(false);
});

test('a grouped payout survives a full backup restore and remains editable and deletable', async ({ page }) => {
  await openDailyPage(page);
  const backup = makeBackup();
  await restoreBackupFromFile(page, backup);

  const restored = await page.evaluate((id) => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return rows.find((row) => row.id === id);
  }, payoutId);
  expect(restored).toMatchObject({
    id: payoutId,
    payout_group_id: payoutGroupId,
    transaction_type: 'partner_settlement',
    partner_id: partnerIds[0],
    amount: 600,
    _pending_sync: true,
  });
  expect(restored.vehicle_allocations).toEqual([
    { vehicle_id: vehicleIds[0], amount: 350 },
    { vehicle_id: vehicleIds[1], amount: 250 },
  ]);

  const payoutRow = page.locator('#dailyTransactionsBody tr').filter({ hasText: payoutDescription });
  await expect(payoutRow).toHaveCount(1);
  await expect(payoutRow).toContainText('BACKUP-GROUP-1: 350');
  await expect(payoutRow).toContainText('BACKUP-GROUP-2: 250');
  await expect(payoutRow).toContainText('600');

  await payoutRow.locator('[data-daily-action="edit"]').click();
  await expect(page.locator('#dailyTransactionAmount')).toHaveValue('600');
  await page.locator('#dailyTransactionAmount').fill('700');
  await page.locator('#dailyTransactionDescription').fill('Edited restored grouped payout');
  await page.locator('#dailySaveButton').click();
  const edited = await page.evaluate((id) =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]').find((row) => row.id === id),
  payoutId);
  expect(edited).toMatchObject({
    id: payoutId,
    payout_group_id: payoutGroupId,
    amount: 700,
    _pending_sync: true,
  });
  expect(edited.vehicle_allocations.reduce((sum, allocation) => sum + allocation.amount, 0)).toBe(700);
  expect(edited.vehicle_allocations.map((allocation) => allocation.vehicle_id).sort()).toEqual([...vehicleIds].sort());

  const editedRow = page.locator('#dailyTransactionsBody tr').filter({ hasText: 'Edited restored grouped payout' });
  await expect(editedRow).toHaveCount(1);
  page.once('dialog', (dialog) => dialog.accept());
  await editedRow.locator('[data-daily-action="delete"]').click();
  await expect(editedRow).toHaveCount(0);
  const deletionState = await page.evaluate((id) => ({
    rowExists: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .some((row) => row.id === id),
    deletionQueued: JSON.parse(localStorage.getItem('gomrok_daily_transaction_deletes') || '[]').includes(id),
  }), payoutId);
  expect(deletionState).toEqual({ rowExists: false, deletionQueued: true });
  await page.context().setOffline(false);
});

const malformedGroupedPayoutCases = [
  {
    label: 'identifies an invalid vehicle row without exposing its record ID',
    section: 'موترها',
    row: 2,
    privateId: vehicleIds[1],
    error: 'نام مشتری و پلاک موتر لازم است.',
    damage(backup) {
      backup.data.records[1].customer_name = '';
    },
  },
  {
    label: 'rejects an allocation total that does not match the payout',
    section: 'دفتر روزانه',
    row: 1,
    error: 'جمع پیوندهای موتر باید برابر مبلغ تسویه باشد.',
    damage(backup) {
      backup.data.dailyTransactions[0].amount = 601;
    },
  },
  {
    label: 'rejects an allocation linked to a missing vehicle',
    section: 'دفتر روزانه',
    row: 1,
    error: 'موتر پیوندشده به تسویه پیدا نشد یا تکراری است.',
    damage(backup) {
      backup.data.dailyTransactions[0].vehicle_allocations[1].vehicle_id =
        '41000000-0000-4000-8000-000000000099';
    },
  },
  {
    label: 'rejects credential fields without exposing their name, value, or record ID',
    section: 'موترها',
    row: 2,
    error: 'فایل پشتیبان دارای فیلد غیرمجاز یا اطلاعات محرمانه است.',
    privateId: 'private-backup-record-id-7f31',
    privateData: ['api_secret', 'private-backup-secret-value-91ac'],
    damage(backup) {
      backup.data.records[1].id = 'private-backup-record-id-7f31';
      backup.data.records[1].api_secret = 'private-backup-secret-value-91ac';
    },
  },
];

for (const scenario of malformedGroupedPayoutCases) {
  test(`${scenario.label} before confirmation or local writes`, async ({ page }) => {
    await openDailyPage(page);
    await restoreBackupFromFile(page, makeBackup());

    const before = await snapshotAndTrackLocalWrites(page);
    expect(before.records).toHaveLength(2);
    expect(before.remittances).toHaveLength(1);
    expect(before.dailyTransactions).toHaveLength(1);

    let confirmationCount = 0;
    let downloadCount = 0;
    page.on('dialog', async (dialog) => {
      confirmationCount += 1;
      await dialog.dismiss();
    });
    page.on('download', () => { downloadCount += 1; });

    const malformed = makeBackup();
    scenario.damage(malformed);
    await page.locator('#backupFileInput').setInputFiles({
      name: 'damaged-grouped-payout.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(malformed)),
    });

    const actionableMessage = `بخش ${scenario.section}، ردیف ${scenario.row}: ${scenario.error}`;
    await expect(page.locator('#backupStatusText')).toContainText(actionableMessage);
    await expect(page.locator('.toast-error').last()).toContainText(actionableMessage);
    const statusMessage = await page.locator('#backupStatusText').textContent() || '';
    const toastMessage = await page.locator('.toast-error').last().textContent() || '';
    expect(statusMessage).toContain(actionableMessage);
    expect(toastMessage).toContain(actionableMessage);
    if (scenario.privateId) {
      expect(statusMessage).not.toContain(scenario.privateId);
      expect(toastMessage).not.toContain(scenario.privateId);
    }
    for (const privateValue of scenario.privateData || []) {
      expect(statusMessage).not.toContain(privateValue);
      expect(toastMessage).not.toContain(privateValue);
    }
    expect(confirmationCount).toBe(0);
    expect(downloadCount).toBe(0);
    expect(await page.evaluate(() => window.__restoreStorageWrites)).toEqual([]);

    const after = await page.evaluate(() => ({
      records: JSON.parse(localStorage.getItem('gomrok_records') || '[]'),
      remittances: JSON.parse(localStorage.getItem('gomrok_remittances') || '[]'),
      dailyTransactions: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
    }));
    expect(after).toEqual(before);
  });
}
