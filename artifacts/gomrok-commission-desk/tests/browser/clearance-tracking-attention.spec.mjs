import { expect, test } from '@playwright/test';
import { createAccountingBackup } from '../../backup-domain.js';
import { DEFAULT_PARTNERS } from '../../partner-domain.js';

const user = {
  id: 'clearance-attention-fixture-user',
  email: 'clearance-attention@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

const vehicleIds = [
  '40000000-0000-4000-8000-000000000011',
  '40000000-0000-4000-8000-000000000012',
  '40000000-0000-4000-8000-000000000013',
];
const vehicles = vehicleIds.map((id, index) => ({
  id,
  plate: `ATTENTION-TEST-${index + 1}`,
  driver_name: '',
  driver_phone: '',
  customer: `Test customer ${index + 1}`,
  container_number: `TEST-CONT-${index + 1}`,
  cargo: '',
  hangar: '',
  decision: '',
  pre_entry_date: '2026-11-01',
  gate_entry_date: '',
  inspection_date: '',
  loading_date: '',
  exit_date: '',
  remittance_date: '',
  staff_expense: 0,
  loading_cost: 0,
  unloading_expense: 0,
  driver_balance: 0,
  truck_commission: 0,
  license_fee: 0,
  border_expense: 0,
  paid_to: '',
  paid_date: '',
  notes: '',
  sync_revision: 1,
}));

const trackingCases = [
  {
    id: '50000000-0000-4000-8000-000000000011',
    vehicle_id: vehicleIds[0],
    vehicle_plate: 'ATTENTION-TEST-1',
    container_number: 'TEST-CONT-1',
    status: 'waiting_documents',
    delay_reason: 'Internal test detail',
    missing_documents: 'کاپی جواز',
    next_action: 'درخواست سند از مشتری',
    assigned_to: 'Test staff',
    target_date: '1405/08/14',
    tracking_code: '60000000-0000-4000-8000-000000000011',
    archived: false,
    created_at: '2026-11-04T10:00:00.000Z',
    updated_at: '2026-11-05T10:00:00.000Z',
    sync_revision: 1,
  },
  {
    id: '50000000-0000-4000-8000-000000000012',
    vehicle_id: vehicleIds[1],
    vehicle_plate: 'ATTENTION-TEST-2',
    container_number: 'TEST-CONT-2',
    status: 'action_required',
    delay_reason: '',
    missing_documents: '',
    next_action: '',
    assigned_to: '',
    target_date: '1405/08/16',
    tracking_code: '60000000-0000-4000-8000-000000000012',
    archived: false,
    created_at: '2026-11-04T10:00:00.000Z',
    updated_at: '2026-11-05T10:00:00.000Z',
    sync_revision: 1,
  },
  {
    id: '50000000-0000-4000-8000-000000000013',
    vehicle_id: vehicleIds[2],
    vehicle_plate: 'ATTENTION-TEST-3',
    container_number: 'TEST-CONT-3',
    status: 'cleared',
    delay_reason: '',
    missing_documents: '',
    next_action: '',
    assigned_to: '',
    target_date: '1405/08/14',
    tracking_code: '60000000-0000-4000-8000-000000000013',
    archived: false,
    created_at: '2026-11-04T10:00:00.000Z',
    updated_at: '2026-11-05T10:00:00.000Z',
    sync_revision: 1,
  },
];

const partners = [
  ['30000000-0000-4000-8000-000000000001', 'غفران', 52],
  ['30000000-0000-4000-8000-000000000002', 'شریک دوم', 42],
  ['30000000-0000-4000-8000-000000000003', 'شریک سوم', 6],
].map(([id, name, share_percent]) => ({ id, name, share_percent }));

const existingRemittance = {
  id: '70000000-0000-4000-8000-000000000001',
  remittance_number: 'ATTENTION-REMITTANCE',
  remittance_date: '2026-11-01',
  sender_name: 'Fixture sender',
  receiver_name: 'Fixture receiver',
  total_amount: 1000,
  notes: '',
};
const existingDailyEntry = {
  id: '70000000-0000-4000-8000-000000000002',
  transaction_type: 'income',
  category: 'daily_income',
  amount: 75,
  transaction_date: '2026-11-05',
  description: 'Existing fixture income',
  partner_id: null,
  customer_invoice_id: null,
  vehicle_id: null,
};

async function openTrackingView(page, { withFinancialRows = false } = {}) {
  await page.clock.install({ time: new Date('2026-11-06T09:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      const rows = table === 'truck_commissions' ? vehicles
        : table === 'clearance_tracking_cases' ? trackingCases
          : table === 'partners' ? partners
            : table === 'remittances' && withFinancialRows ? [existingRemittance]
              : table === 'daily_transactions' && withFinancialRows ? [existingDailyEntry]
            : [];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
    }
    return route.abort();
  });
  await page.addInitScript((fixtureUser) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'clearance-attention-fixture-token',
      refresh_token: 'clearance-attention-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
  }, user);

  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto('/index.html?view=tracking');
  await expect(page.locator('#trackingView')).toBeVisible();
  await expect.poll(() => page.evaluate(() => ({
    records: JSON.parse(localStorage.getItem('gomrok_records') || '[]').length,
    remittances: JSON.parse(localStorage.getItem('gomrok_remittances') || '[]').length,
    dailyTransactions: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]').length,
    trackingCases: JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]').length,
  }))).toMatchObject({
    records: 3,
    remittances: withFinancialRows ? 1 : 0,
    dailyTransactions: withFinancialRows ? 1 : 0,
    trackingCases: 3,
  });
  await page.context().setOffline(true);
}

async function snapshotAndTrackLocalWrites(page) {
  return page.evaluate(() => {
    const keys = {
      records: 'gomrok_records',
      remittances: 'gomrok_remittances',
      dailyTransactions: 'gomrok_daily_transactions',
      clearanceTrackingCases: 'gomrok_clearance_tracking_cases',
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

function makeTrackingBackup({ trackingCode = '60000000-0000-4000-8000-000000000021',
  vehicleId = '71000000-0000-4000-8000-000000000001',
  trackingVehicleId = vehicleId } = {}) {
  const remittanceId = '71000000-0000-4000-8000-000000000002';
  return createAccountingBackup({
    records: [{
      id: vehicleId,
      plate_number: 'RESTORE-TRACKING-1',
      customer_name: 'Restore fixture customer',
      remittance_id: remittanceId,
      truck_commission: 100,
      license_fee: 0,
      driver_balance: 0,
      loading_cost: 0,
    }],
    remittances: [{
      id: remittanceId,
      remittance_number: 'RESTORE-TRACKING-REMITTANCE',
      remittance_date: '2026-11-01',
      sender_name: 'Restore fixture',
      receiver_name: 'Restore fixture',
      total_amount: 100,
    }],
    partners: DEFAULT_PARTNERS,
    partnerTransactions: [],
    sarafTransactions: [],
    dailyTransactions: [{
      id: '71000000-0000-4000-8000-000000000003',
      transaction_type: 'income',
      category: 'daily_income',
      amount: 25,
      transaction_date: '2026-11-05',
      description: 'Restore fixture income',
    }],
    customerInvoices: [],
    remittanceReceipts: [],
    clearanceTrackingCases: [{
      id: '71000000-0000-4000-8000-000000000004',
      vehicle_id: trackingVehicleId,
      vehicle_plate: 'RESTORE-TRACKING-1',
      container_number: '',
      status: 'waiting_documents',
      delay_reason: '',
      missing_documents: '',
      next_action: '',
      assigned_to: '',
      target_date: '',
      tracking_code: trackingCode,
      archived: false,
    }],
    localAuditEvents: [],
  });
}

async function openBackupRestore(page, backup, filename) {
  await page.locator('#btnOpenSettings:visible, #btnOpenSettingsMobile:visible').first().click();
  await expect(page.locator('#settingsModal')).toBeVisible();
  await page.locator('#btnBackupRestore').click();
  await page.locator('#backupFileInput').setInputFiles({
    name: filename,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
}

test('internal tracking alerts show real case gaps without creating records or exposing staff details publicly', async ({ page }) => {
  await openTrackingView(page);
  await expect(page.locator('[data-attention-count]')).toHaveText('2 پرونده');
  await expect(page.locator('[data-attention-case]')).toHaveCount(2);

  const overdueCase = page.locator('[data-attention-case="50000000-0000-4000-8000-000000000011"]');
  await expect(overdueCase).toContainText('ATTENTION-TEST-1');
  await expect(overdueCase).toContainText('در انتظار اسناد');
  await expect(overdueCase).toContainText('کاپی جواز');
  await expect(overdueCase).toContainText('درخواست سند از مشتری');
  await expect(overdueCase).toContainText('مهلت گذشته');

  const missingActionCase = page.locator('[data-attention-case="50000000-0000-4000-8000-000000000012"]');
  await expect(missingActionCase).toContainText('هنوز ثبت نشده است');
  await expect(page.locator('.clearance-attention')).not.toContainText('ATTENTION-TEST-3');
  await expect(page.locator('.clearance-case')).toHaveCount(3);

  const savedCaseIds = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]')
      .map((item) => item.id).sort());
  expect(savedCaseIds).toEqual(trackingCases.map(({ id }) => id).sort());

  await page.locator('[data-attention-filter]').check();
  await expect(page.locator('.clearance-case')).toHaveCount(2);
  await expect(page.locator('[data-action-filter-count]')).toHaveText('2');
  await expect(page.locator('.clearance-case').filter({ hasText: 'ATTENTION-TEST-3' })).toHaveCount(0);

  await page.locator('[data-filter]').selectOption('waiting_documents');
  await expect(page.locator('.clearance-case')).toHaveCount(1);
  await expect(page.locator('[data-attention-count]')).toHaveText('1 پرونده');
  await expect(page.locator('[data-action-filter-count]')).toHaveText('1');

  await page.locator('[data-search]').fill('ATTENTION-TEST-1');
  await expect(page.locator('.clearance-case')).toHaveCount(1);
  await expect(page.locator('[data-attention-case]')).toHaveCount(1);

  await page.locator('[data-search]').fill('NO-MATCH');
  await expect(page.locator('.clearance-case')).toHaveCount(0);
  await expect(page.locator('[data-attention-count]')).toHaveText('0 پرونده');
  await expect(page.locator('[data-action-filter-count]')).toHaveText('0');
});

const invalidTrackingBackups = [
  {
    label: 'malformed tracking code',
    expectedReason: 'کد پیوند عمومی پروندهٔ پیگیری معتبر نیست.',
    makeBackup: () => makeTrackingBackup({ trackingCode: 'not-a-uuid' }),
  },
  {
    label: 'missing vehicle reference',
    expectedReason: 'موتر پیوندشده به پروندهٔ پیگیری پیدا نشد.',
    makeBackup: () => makeTrackingBackup({ trackingVehicleId: '71000000-0000-4000-8000-000000000099' }),
  },
  {
    label: 'empty active-case vehicle link',
    expectedReason: 'پروندهٔ فعال پیگیری باید به موتر پیوند باشد.',
    makeBackup: () => makeTrackingBackup({ trackingVehicleId: null }),
  },
];

for (const scenario of invalidTrackingBackups) {
  test(`rejects a backup with a ${scenario.label} before changing local data`, async ({ page }) => {
    await openTrackingView(page, { withFinancialRows: true });
    const before = await snapshotAndTrackLocalWrites(page);
    expect(before.records).toHaveLength(3);
    expect(before.remittances).toHaveLength(1);
    expect(before.dailyTransactions).toHaveLength(1);
    expect(before.clearanceTrackingCases).toHaveLength(3);

    await openBackupRestore(page, scenario.makeBackup(), 'damaged-tracking-backup.json');

    const actionableMessage = `بخش پرونده‌های پیگیری، ردیف 1: ${scenario.expectedReason}`;
    await expect(page.locator('#backupStatusText')).toContainText(actionableMessage);
    await expect(page.locator('.toast-error').last()).toContainText(actionableMessage);
    await expect(page.locator('#backupPreviewDetails')).toBeHidden();
    await expect(page.locator('#backupPreviewActions')).toBeHidden();
    await expect(page.locator('#backupRestoreConfirm')).toBeHidden();
    expect(await page.evaluate(() => window.__restoreStorageWrites)).toEqual([]);

    const after = await page.evaluate(() => ({
      records: JSON.parse(localStorage.getItem('gomrok_records') || '[]'),
      remittances: JSON.parse(localStorage.getItem('gomrok_remittances') || '[]'),
      dailyTransactions: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
      clearanceTrackingCases: JSON.parse(localStorage.getItem('gomrok_clearance_tracking_cases') || '[]'),
    }));
    expect(after).toEqual(before);
  });
}
