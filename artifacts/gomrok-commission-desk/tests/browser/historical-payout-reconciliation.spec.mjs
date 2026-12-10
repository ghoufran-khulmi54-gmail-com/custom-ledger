import { expect, test } from '@playwright/test';

const partnerId = '30000000-0000-4000-8000-000000000001';
const remittanceId = '61000000-0000-4000-8000-000000000002';
const vehicleIds = [
  '61000000-0000-4000-8000-000000000003',
  '61000000-0000-4000-8000-000000000004',
];
const payoutId = '61000000-0000-4000-8000-000000000005';
const payoutDescription = 'Historical payout awaiting vehicle links';
const payoutAmount = 500;

const remittance = {
  id: remittanceId,
  remittance_number: 'HISTORICAL-PAYOUT-01',
  remittance_date: '2026-11-14',
  sender_name: 'Historical payout fixture',
  receiver_name: 'Historical payout fixture',
  total_amount: 4000,
  notes: '',
  sync_revision: 1,
  _pending_sync: false,
};

const vehicles = vehicleIds.map((id, index) => ({
  id,
  plate_number: `HISTORICAL-${index + 1}`,
  container_number: `HISTORICAL-CONT-${index + 1}`,
  customer_name: `Fixture customer ${index + 1}`,
  remittance_id: remittanceId,
  remittance_number: remittance.remittance_number,
  remittance_date: remittance.remittance_date,
  truck_commission: index === 0 ? 1000 : 3000,
  license_fee: 0,
  driver_balance: 0,
  loading_cost: 0,
  border_expense: 0,
  staff_expense: 0,
  unloading_expense: 0,
  sync_revision: 1,
  _pending_sync: false,
}));

const partner = {
  id: partnerId,
  name: 'غفران',
  share_percent: 52,
};

const historicalPayout = {
  id: payoutId,
  payout_group_id: payoutId,
  transaction_type: 'partner_settlement',
  category: 'partner_settlement',
  partner_id: partnerId,
  customer_invoice_id: null,
  vehicle_id: null,
  vehicle_allocations: null,
  amount: payoutAmount,
  transaction_date: '2026-11-14',
  description: payoutDescription,
  created_at: '2026-11-14T12:00:00.000Z',
  updated_at: '2026-11-14T12:00:00.000Z',
  sync_revision: 1,
  _pending_sync: false,
};

function makeUser(role) {
  return {
    id: `historical-payout-${role}-fixture`,
    email: `historical-payout-${role}@example.invalid`,
    app_metadata: { provider: 'email', providers: ['email'], authorized: true, role },
    user_metadata: {},
    aud: 'authenticated',
    role: 'authenticated',
  };
}

async function openPartnerHistory(page, role) {
  const user = makeUser(role);
  const serverPayouts = [{ ...historicalPayout }];
  const payoutUpdates = [];
  const serverRows = {
    daily_transactions: serverPayouts,
    partners: [partner],
    remittances: [remittance],
    truck_commissions: vehicles,
  };

  await page.clock.install({ time: new Date('2026-11-14T12:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(user),
      });
    }
    if (!url.pathname.startsWith('/rest/v1/')) return route.abort();

    const table = url.pathname.split('/').at(-1);
    if (request.method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(serverRows[table] || []),
      });
    }
    if (request.method() === 'PATCH' && table === 'daily_transactions') {
      const payload = JSON.parse(request.postData() || '{}');
      payoutUpdates.push(payload);
      const saved = { ...serverPayouts[0], ...payload, sync_revision: 2 };
      serverPayouts.splice(0, 1, saved);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(saved),
      });
    }
    if (request.method() === 'DELETE') return route.fulfill({ status: 204 });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });

  await page.addInitScript(({ fixtureUser }) => {
    if (sessionStorage.getItem('historical-payout-reconciliation-seeded')) return;
    sessionStorage.setItem('historical-payout-reconciliation-seeded', 'true');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'historical-payout-reconciliation-fixture-token',
      refresh_token: 'historical-payout-reconciliation-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify(vehicles));
    localStorage.setItem('gomrok_remittances', JSON.stringify([remittance]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([historicalPayout]));
    localStorage.setItem('gomrok_daily_transaction_deletes', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([]));
  }, { fixtureUser: user });

  await page.goto('/?view=partners');
  await expect(page.locator('#partnersView')).toBeVisible();
  await expect(page.locator('#syncText')).toHaveText('همگام با سرور');
  return { payoutUpdates, serverPayouts };
}

function partnerBalanceCard(page) {
  return page.locator('#partnerAccountShareBalances article')
    .filter({ hasText: partner.name });
}

test('an admin reviews and saves a historical payout allocation without changing its value', async ({ page }) => {
  const { payoutUpdates, serverPayouts } = await openPartnerHistory(page, 'admin');
  const payoutRow = page.locator('#partnerSettlementHistoryBody tr').filter({ hasText: payoutDescription });
  await expect(payoutRow).toHaveCount(1);
  await expect(payoutRow).toContainText('بدون پیوند');
  await expect(payoutRow).toContainText('500');

  const balanceCard = partnerBalanceCard(page);
  const balanceBefore = {
    outstanding: await balanceCard.locator('.kpi-value').innerText(),
    totals: await balanceCard.locator('.kpi-meta').innerText(),
  };
  await payoutRow.locator('[data-partner-settlement-reconcile]').click();
  const panel = page.locator('#partnerSettlementReconcilePanel');
  await expect(panel).toBeVisible();
  await expect(page.locator('#partnerSettlementReconcilePayout')).toContainText(payoutDescription);
  await expect(page.locator('#partnerSettlementReconcilePayout')).toContainText('500');
  await expect(page.locator('#btnSavePartnerSettlementReconcile')).toBeDisabled();

  const firstVehicle = page.locator(`[data-partner-reconcile-vehicle][value="${vehicleIds[0]}"]`);
  const secondVehicle = page.locator(`[data-partner-reconcile-vehicle][value="${vehicleIds[1]}"]`);
  await firstVehicle.check();
  await secondVehicle.check();
  const preview = page.locator('#partnerSettlementReconcilePreview');
  await expect(preview).toContainText('ماندهٔ کلی');
  await expect(preview).toContainText('پیش از پیوند');
  await expect(preview).toContainText('پس از پیوند');
  await expect(preview).toContainText('HISTORICAL-1: 125');
  await expect(preview).toContainText('HISTORICAL-2: 375');
  await expect(page.locator('#btnSavePartnerSettlementReconcile')).toBeEnabled();

  await page.locator('#btnSavePartnerSettlementReconcile').click();
  await expect(panel).toBeHidden();
  await expect(payoutRow).toHaveCount(1);
  await expect(payoutRow).toContainText('HISTORICAL-1 · 125');
  await expect(payoutRow).toContainText('HISTORICAL-2 · 375');
  await expect(payoutRow).toContainText('500');

  await expect.poll(() => payoutUpdates.length).toBe(1);
  expect(payoutUpdates[0]).toMatchObject({
    amount: payoutAmount,
    description: payoutDescription,
    partner_id: partnerId,
    vehicle_id: null,
    vehicle_allocations: [
      { vehicle_id: vehicleIds[0], amount: 125 },
      { vehicle_id: vehicleIds[1], amount: 375 },
    ],
  });
  const savedPayout = await page.evaluate((id) =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .find((row) => row.id === id), payoutId);
  expect(savedPayout).toMatchObject({
    id: payoutId,
    payout_group_id: payoutId,
    amount: payoutAmount,
    description: payoutDescription,
    partner_id: partnerId,
    _pending_sync: false,
  });
  expect(savedPayout.vehicle_allocations).toEqual([
    { vehicle_id: vehicleIds[0], amount: 125 },
    { vehicle_id: vehicleIds[1], amount: 375 },
  ]);
  expect(serverPayouts).toHaveLength(1);
  expect(serverPayouts[0]).toMatchObject({
    id: payoutId,
    amount: payoutAmount,
    description: payoutDescription,
    vehicle_allocations: [
      { vehicle_id: vehicleIds[0], amount: 125 },
      { vehicle_id: vehicleIds[1], amount: 375 },
    ],
  });

  await expect(balanceCard.locator('.kpi-value')).toHaveText(balanceBefore.outstanding);
  await expect(balanceCard.locator('.kpi-meta')).toHaveText(balanceBefore.totals);

  const auditRow = page.locator('#historyBody tr').filter({ hasText: payoutId });
  await expect(auditRow).toHaveCount(1);
  await expect(auditRow.locator('.history-summary')).toContainText('vehicle_allocations');
  await expect(auditRow.locator('.history-summary')).toContainText(vehicleIds[0]);

  await balanceCard.locator('[data-settle-partner]').click();
  await expect(page.locator('#dailyView')).toBeVisible();
  const remainingVehicleBalances = page.locator('#dailySettlementVehicleOptions');
  await expect(remainingVehicleBalances).toContainText('HISTORICAL-1');
  await expect(remainingVehicleBalances).toContainText('395 افغانی');
  await expect(remainingVehicleBalances).toContainText('HISTORICAL-2');
  await expect(remainingVehicleBalances).toContainText('1,185 افغانی');
});

test('staff cannot open or save historical payout reconciliation', async ({ page }) => {
  const { payoutUpdates, serverPayouts } = await openPartnerHistory(page, 'staff');
  const payoutRow = page.locator('#partnerSettlementHistoryBody tr').filter({ hasText: payoutDescription });
  await expect(payoutRow).toHaveCount(1);
  const reconcileButton = payoutRow.locator('[data-partner-settlement-reconcile]');
  await expect(reconcileButton).toBeDisabled();
  await expect(page.locator('#partnerSettlementReconcilePanel')).toBeHidden();

  await reconcileButton.evaluate((button) => button.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true }),
  ));
  await expect(page.locator('#partnerSettlementReconcilePanel')).toBeHidden();
  expect(payoutUpdates).toHaveLength(0);
  const savedPayout = await page.evaluate((id) =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .find((row) => row.id === id), payoutId);
  expect(savedPayout).toMatchObject({
    id: payoutId,
    amount: payoutAmount,
    description: payoutDescription,
    vehicle_id: null,
    vehicle_allocations: null,
    _pending_sync: false,
  });
  expect(serverPayouts).toHaveLength(1);
  expect(serverPayouts[0]).toMatchObject({
    id: payoutId,
    amount: payoutAmount,
    vehicle_allocations: null,
  });
  expect(JSON.parse(await page.evaluate(() =>
    localStorage.getItem('gomrok_audit_events') || '[]'))).toEqual([]);
});
