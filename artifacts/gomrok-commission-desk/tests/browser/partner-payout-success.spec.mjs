import { expect, test } from '@playwright/test';

const user = {
  id: 'partner-payout-success-browser-fixture',
  email: 'partner-payout-success-fixture@example.invalid',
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

test('a successful partner payout reduces only the selected balance and is recorded once', async ({ page }) => {
  const remittance = {
    id: '40000000-0000-4000-8000-000000000001',
    remittance_number: 'PAYOUT-SUCCESS-01',
    remittance_date: '2026-11-01',
    sender_name: 'Payout success sender',
    receiver_name: 'Payout success receiver',
    total_amount: 10000,
    notes: '',
    _pending_sync: false,
  };
  const record = {
    id: '40000000-0000-4000-8000-000000000002',
    plate_number: 'PAYOUT-SUCCESS-001',
    container_number: 'PAYOUT-SUCCESS-CONTAINER',
    customer_name: 'Payout success customer',
    remittance_id: remittance.id,
    remittance_number: remittance.remittance_number,
    remittance_date: remittance.remittance_date,
    truck_commission: 7000,
    license_fee: 0,
    driver_balance: 0,
    loading_cost: 0,
    border_expense: 1000,
    staff_expense: 0,
    unloading_expense: 0,
    _pending_sync: false,
  };
  const secondRecord = {
    ...record,
    id: '40000000-0000-4000-8000-000000000003',
    plate_number: 'PAYOUT-SUCCESS-002',
    container_number: 'PAYOUT-SUCCESS-CONTAINER-2',
    truck_commission: 3000,
    border_expense: 0,
  };
  const previousPayout = {
    id: 'previous-partner-payout',
    payout_group_id: 'previous-partner-payout',
    transaction_type: 'partner_settlement',
    category: 'partner_settlement',
    partner_id: partnerIds[0],
    customer_invoice_id: null,
    vehicle_id: null,
    vehicle_allocations: [
      { vehicle_id: '40000000-0000-4000-8000-000000000002', amount: 666.67 },
      { vehicle_id: '40000000-0000-4000-8000-000000000003', amount: 333.33 },
    ],
    amount: 1000,
    transaction_date: '2026-11-01',
    description: 'Previous payout to another partner',
    created_at: '2026-10-31T12:00:00.000Z',
    updated_at: '2026-10-31T12:00:00.000Z',
    _pending_sync: false,
  };
  const personalTransaction = {
    id: '50000000-0000-4000-8000-000000000001',
    partner_id: partnerIds[0],
    transaction_type: 'income',
    amount: 123456,
    currency: 'AFN',
    transaction_date: '2026-11-01',
    description: 'Personal ledger only',
    created_at: '2026-11-01T12:00:00.000Z',
    updated_at: '2026-11-01T12:00:00.000Z',
    _pending_sync: false,
  };
  const usdDailyExpense = {
    id: '50000000-0000-4000-8000-000000000002',
    transaction_type: 'expense',
    category: 'other_expense',
    vehicle_id: record.id,
    amount: 5000,
    currency: 'USD',
    transaction_date: '2026-11-01',
    description: 'USD amount must not reduce AFN share',
    created_at: '2026-11-01T12:00:00.000Z',
    updated_at: '2026-11-01T12:00:00.000Z',
    _pending_sync: false,
  };
  const priorAudit = [{
    id: 'previous-partner-payout-audit',
    actor_id: user.id,
    action: 'INSERT',
    entity: 'daily_transactions',
    record_id: previousPayout.id,
    summary: 'Previous partner payout',
    occurred_at: '2026-10-31T12:00:00.000Z',
  }];
  const payoutDescription = 'Successful payout for partner two';
  const dailyInsertRequests = [];
  let createdDailyRows = 0;
  let dailyServerRows = [previousPayout, usdDailyExpense];
  let releaseDelayedPayoutSave;
  let signalPayoutSaveStarted;
  const delayedPayoutSave = new Promise((resolve) => { releaseDelayedPayoutSave = resolve; });
  const payoutSaveStarted = new Promise((resolve) => { signalPayoutSaveStarted = resolve; });
  const partnerServerRows = [personalTransaction];
  const partnerDirectory = partnerIds.map((id, index) => ({
    id,
    name: ['غفران', 'شریک دوم', 'شریک سوم'][index],
    share_percent: [52, 42, 6][index],
  }));

  await page.clock.install({ time: new Date('2026-11-01T12:00:00.000Z') });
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

    if (url.pathname.endsWith('/daily_transactions') && request.method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(dailyServerRows),
      });
    }
    if (url.pathname.endsWith('/daily_transactions') && request.method() === 'DELETE') {
      const ids = url.searchParams.get('id') || '';
      dailyServerRows = dailyServerRows.filter((row) => !ids.includes(row.id));
      return route.fulfill({ status: 204 });
    }
    if (url.pathname.endsWith('/partner_transactions') && request.method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(partnerServerRows),
      });
    }
    if (url.pathname.endsWith('/partners') && request.method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(partnerDirectory),
      });
    }
    if (url.pathname.endsWith('/remittances') && request.method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([remittance]) });
    }
    if (url.pathname.endsWith('/truck_commissions') && request.method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([record, secondRecord]) });
    }
    if (request.method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }

    const payload = JSON.parse(request.postData() || '{}');
    if (url.pathname.endsWith('/daily_transactions') && request.method() === 'POST') {
      dailyInsertRequests.push(payload);
      if (payload.description === payoutDescription) {
        signalPayoutSaveStarted();
        await delayedPayoutSave;
      }
    }
    const fallbackId = url.pathname.endsWith('/remittances')
      ? '40000000-0000-4000-8000-000000000001'
      : url.pathname.endsWith('/truck_commissions')
        ? '40000000-0000-4000-8000-000000000002'
        : url.pathname.endsWith('/daily_transactions')
          ? `40000000-0000-4000-8000-${String(10 + ++createdDailyRows).padStart(12, '0')}`
          : payload.id || '40000000-0000-4000-8000-000000000003';
    const saved = { ...payload, id: payload.id || fallbackId, sync_revision: 1 };
    if (url.pathname.endsWith('/daily_transactions')) dailyServerRows.push(saved);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(saved),
    });
  });

  await page.addInitScript(({ seededRecords, seededRemittance, seededPayout, seededUsdExpense, seededAudit, fixtureUser }) => {
    if (localStorage.getItem('partner-payout-success-fixture-seeded')) return;
    localStorage.setItem('partner-payout-success-fixture-seeded', 'true');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'partner-payout-success-fixture-token',
      refresh_token: 'partner-payout-success-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify(seededRecords));
    localStorage.setItem('gomrok_remittances', JSON.stringify([seededRemittance]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([seededPayout, seededUsdExpense]));
    localStorage.setItem('gomrok_daily_transaction_deletes', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify(seededAudit));
  }, {
    seededRecords: [record, secondRecord],
    seededRemittance: remittance,
    seededPayout: previousPayout,
    seededUsdExpense: usdDailyExpense,
    seededAudit: priorAudit,
    fixtureUser: user,
  });

  await page.goto('/?view=partners');
  const balances = page.locator('#partnerAccountShareBalances');
  await expect(page.locator('#partnersView')).toBeVisible();
  await expect(page.locator('#ghofranView')).toBeHidden();
  await expect(balances).toContainText('غفران');
  await expect(page.locator('#syncText')).toHaveText('همگام با سرور');
  const readBalances = () => page.evaluate(() => Object.fromEntries(
    Array.from(document.querySelectorAll('#partnerAccountShareBalances [data-settle-partner]'), (button) => [
      button.dataset.settlePartner,
      button.closest('article').querySelector('.kpi-value').textContent.trim(),
    ]),
  ));
  const beforeBalances = await readBalances();
  expect(beforeBalances).toEqual({
    [partnerIds[0]]: '3,680',
    [partnerIds[1]]: '3,780',
    [partnerIds[2]]: '540',
  });
  const persistedUsdDailyExpense = await page.evaluate((id) =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .some((row) => row.id === id && row.currency === 'USD'), usdDailyExpense.id);
  expect(persistedUsdDailyExpense).toBe(true);

  await page.goto('/?view=ghofran');
  await expect(page.locator('#ghofranView')).toBeVisible();
  await expect(page.locator('#partnersView')).toBeHidden();
  await expect(page.locator('#partnerAccountIncome')).toHaveText('123,456');
  await expect(page.locator('#partnerCombinedPersonalAfnBalance')).toHaveText('123,456');
  await expect(page.locator('#partnerCombinedCompanyShareBalance')).toHaveText('3,680');
  await expect(page.locator('#partnerCombinedAfnBalance')).toHaveText('127,136');
  await expect(page.locator('#partnerTransactionsBody')).toContainText('Personal ledger only');
  await page.locator('#partnerHistoryStart').evaluate((input) => {
    input.value = '2026-11-02';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('#partnerAccountIncome')).toHaveText('0');
  await expect(page.locator('#partnerCombinedAfnBalance')).toHaveText('127,136');
  await page.locator('#btnClearPartnerHistoryFilter').click();
  await expect(page.locator('#partnerAccountIncome')).toHaveText('123,456');
  await page.context().setOffline(true);
  await page.locator('#partnerTransactionCurrency').selectOption('USD');
  await page.locator('#partnerTransactionAmount').fill('75');
  await page.locator('#partnerTransactionDescription').fill('Offline USD test');
  await page.locator('#partnerTransactionDate').evaluate((input) => {
    input.value = '2026-11-01';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.locator('#partnerTransactionForm button[type="submit"]').click();
  await expect(page.locator('.toast-success')).toContainText('تراکنش شخصی ذخیره شد.');
  await expect(page.locator('#partnerTransactionsBody')).toContainText('دالر');
  await expect(page.locator('#partnerCombinedAfnBalance')).toHaveText('127,136');
  const offlineUsdRows = await page.evaluate(() => JSON.parse(localStorage.getItem('gomrok_partner_transactions') || '[]'));
  expect(offlineUsdRows.find((row) => row.description === 'Offline USD test')).toMatchObject({
    currency: 'USD',
    amount: 75,
    _pending_sync: true,
  });
  await page.context().setOffline(false);
  const preservedPersonalRows = await page.evaluate(() => JSON.parse(localStorage.getItem('gomrok_partner_transactions') || '[]'));
  expect(preservedPersonalRows.filter((row) => row.id === personalTransaction.id)).toHaveLength(1);

  await page.goto('/?view=partners');
  await expect(page.locator('#partnersView')).toBeVisible();
  expect(await readBalances()).toEqual(beforeBalances);

  await balances.locator(`[data-settle-partner="${partnerIds[1]}"]`).click();
  await expect(page).toHaveURL(/view=daily/);
  await expect(page.locator('#dailyTransactionForm')).toBeVisible();
  await expect(page.locator('#dailyTransactionType')).toHaveValue('partner_settlement');
  await expect(page.locator('#dailyTransactionPartner')).toHaveValue(partnerIds[1]);
  await expect(page.locator('#dailySettlementVehiclesGroup')).toBeVisible();
  const settlementVehicleChoices = page.locator('#dailySettlementVehicleOptions input[data-settlement-vehicle]');
  await expect(settlementVehicleChoices).toHaveCount(2);
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(1);

  await settlementVehicleChoices.nth(0).check();
  await settlementVehicleChoices.nth(1).check();
  await page.locator('#dailyTransactionAmount').fill('500');
  await page.locator('#dailyTransactionDescription').fill(payoutDescription);
  await page.locator('#dailySaveButton').click();
  await payoutSaveStarted;
  await expect(page.locator('#dailySaveButton')).toBeDisabled();
  await page.locator('#dailyTransactionForm').evaluate((form, { partnerId, payoutDescription }) => {
    const transactionType = form.querySelector('#dailyTransactionType');
    transactionType.value = 'partner_settlement';
    transactionType.dispatchEvent(new Event('change', { bubbles: true }));
    const partner = form.querySelector('#dailyTransactionPartner');
    partner.value = partnerId;
    partner.dispatchEvent(new Event('change', { bubbles: true }));
    form.querySelectorAll('#dailySettlementVehicleOptions input[data-settlement-vehicle]')
      .forEach((input) => { input.checked = true; });
    form.querySelector('#dailyTransactionAmount').value = '500';
    form.querySelector('#dailyTransactionDescription').value = payoutDescription;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  }, { partnerId: partnerIds[1], payoutDescription });
  const payoutRowsWhileSaveIsDelayed = await page.evaluate((description) =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .filter((transaction) => transaction.description === description),
  payoutDescription);
  expect(payoutRowsWhileSaveIsDelayed).toHaveLength(1);
  expect(dailyInsertRequests.filter((row) => row.description === payoutDescription)).toHaveLength(1);
  expect(await readBalances()).toEqual({
    [partnerIds[0]]: beforeBalances[partnerIds[0]],
    [partnerIds[1]]: '3,280',
    [partnerIds[2]]: beforeBalances[partnerIds[2]],
  });
  await page.locator('#dailyTransactionForm').evaluate((form) => {
    form.reset();
    const type = form.querySelector('#dailyTransactionType');
    type.value = 'income';
    type.dispatchEvent(new Event('change', { bubbles: true }));
    form.querySelector('#dailyTransactionDate').value = '2026-11-01';
  });
  releaseDelayedPayoutSave();
  await expect.poll(() => dailyServerRows.filter((row) => row.description === payoutDescription)).toHaveLength(1);
  await expect(page.locator('#dailySaveButton')).toBeEnabled();

  await expect(page.locator('.toast-success').last()).toContainText('2 موتر');
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(2);
  const payoutRow = page.locator('#dailyTransactionsBody tr').filter({ hasText: payoutDescription });
  await expect(payoutRow).toHaveCount(1);
  await expect(payoutRow).toContainText('PAYOUT-SUCCESS-001: 333.33 افغانی');
  await expect(payoutRow).toContainText('PAYOUT-SUCCESS-002: 166.67 افغانی');
  const savedPayout = await page.evaluate((description) => {
    const transactions = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return transactions.filter((transaction) => transaction.description === description);
  }, payoutDescription);
  expect(savedPayout).toHaveLength(1);
  expect(savedPayout[0].vehicle_id).toBeNull();
  expect(savedPayout[0].payout_group_id).toBe(savedPayout[0].id);
  expect(savedPayout[0].amount).toBe(500);
  expect(savedPayout[0].vehicle_allocations.map((allocation) => allocation.vehicle_id).sort())
    .toEqual([record.id, secondRecord.id].sort());
  expect(savedPayout[0].vehicle_allocations.map((row) => row.amount).sort((a, b) => a - b))
    .toEqual([166.67, 333.33]);
  expect(savedPayout[0].transaction_type === 'partner_settlement' &&
    savedPayout[0].category === 'partner_settlement' && savedPayout[0].partner_id === partnerIds[1]).toBe(true);
  expect(savedPayout[0]).toMatchObject({
    transaction_type: 'partner_settlement',
    category: 'partner_settlement',
    partner_id: partnerIds[1],
  });
  await expect.poll(() => dailyInsertRequests.length).toBe(1);
  expect(dailyInsertRequests).toHaveLength(1);
  expect(dailyInsertRequests[0].amount).toBe(500);
  expect(dailyInsertRequests[0].payout_group_id).toBe(savedPayout[0].id);
  expect(dailyInsertRequests[0].vehicle_allocations.map((allocation) => allocation.vehicle_id).sort())
    .toEqual([record.id, secondRecord.id].sort());

  const afterBalances = await readBalances();
  expect(afterBalances).toEqual({
    [partnerIds[0]]: beforeBalances[partnerIds[0]],
    [partnerIds[1]]: '3,280',
    [partnerIds[2]]: beforeBalances[partnerIds[2]],
  });

  const payoutAudit = await page.evaluate((transactionIds) => {
    const audit = JSON.parse(localStorage.getItem('gomrok_audit_events') || '[]');
    return audit.filter((event) => transactionIds.includes(event.record_id));
  }, savedPayout.map((row) => row.id));
  expect(payoutAudit).toHaveLength(1);
  expect(payoutAudit).toContainEqual(expect.objectContaining({
    actor_id: user.id,
    action: 'INSERT',
    entity: 'daily_transactions',
    record_id: savedPayout[0].id,
  }));

  await page.context().setOffline(true);
  await payoutRow.locator('[data-daily-action="edit"]').click();
  await expect(page.locator('#dailySettlementVehiclesGroup')).toBeVisible();
  await expect(page.locator('#dailyTransactionAmount')).toHaveValue('500');
  await page.locator('#dailyTransactionAmount').fill('600');
  await page.locator('#dailyTransactionDescription').fill('Updated payout for selected vehicles');
  await page.locator('#dailySaveButton').click();
  const updatedPayout = await page.evaluate((id) =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]').find((row) => row.id === id),
  savedPayout[0].id);
  expect(updatedPayout).toMatchObject({
    id: savedPayout[0].id,
    payout_group_id: savedPayout[0].id,
    amount: 600,
    _pending_sync: true,
  });
  expect(updatedPayout.vehicle_allocations.reduce((sum, item) => sum + item.amount, 0)).toBe(600);
  await page.reload();
  const recoveredPayout = await page.evaluate((id) =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]').find((row) => row.id === id),
  savedPayout[0].id);
  expect(recoveredPayout).toMatchObject({
    payout_group_id: savedPayout[0].id,
    amount: 600,
    _pending_sync: true,
  });

  const recoveredRow = page.locator('#dailyTransactionsBody tr')
    .filter({ hasText: 'Updated payout for selected vehicles' });
  await expect(recoveredRow).toHaveCount(1);
  page.once('dialog', (dialog) => dialog.accept());
  await recoveredRow.locator('[data-daily-action="delete"]').click();
  await expect(recoveredRow).toHaveCount(0);
  await expect.poll(() => page.evaluate((id) => ({
    present: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .some((row) => row.id === id),
    queued: JSON.parse(localStorage.getItem('gomrok_daily_transaction_deletes') || '[]').includes(id),
  }), savedPayout[0].id)).toEqual({ present: false, queued: true });
  await page.reload();
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transaction_deletes') || '[]').length,
  )).toBe(1);
  await page.context().setOffline(false);
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transaction_deletes') || '[]').length,
  )).toBe(0);
  expect(dailyServerRows.some((row) => row.id === savedPayout[0].id)).toBe(false);

  const finalPayoutDescription = 'Final payout for selected vehicles';
  await page.locator('#dailyTransactionType').selectOption('partner_settlement');
  await page.locator('#dailyTransactionPartner').selectOption(partnerIds[1]);
  const remainingVehicleChoices = page.locator('#dailySettlementVehicleOptions input[data-settlement-vehicle]');
  await expect(remainingVehicleChoices).toHaveCount(2);
  await remainingVehicleChoices.nth(0).check();
  await remainingVehicleChoices.nth(1).check();
  await page.locator('#dailyTransactionAmount').fill('3780');
  await page.locator('#dailyTransactionDescription').fill(finalPayoutDescription);
  await page.locator('#dailySaveButton').click();
  await expect(page.locator('.toast-success').last()).toContainText('2 موتر');
  await expect.poll(() => dailyInsertRequests.length).toBe(2);
  expect(dailyInsertRequests.reduce((sum, row) => sum + row.amount, 0)).toBe(4280);

  const finalBalances = await readBalances();
  expect(finalBalances[partnerIds[1]]).toBe('0');
  await page.goto('/?view=daily');
  await page.locator('#dailyTransactionType').selectOption('partner_settlement');
  await page.locator('#dailyTransactionPartner').selectOption(partnerIds[1]);
  const settledVehicleChoices = page.locator('#dailySettlementVehicleOptions input[data-settlement-vehicle]');
  await expect(settledVehicleChoices).toHaveCount(2);
  await expect(settledVehicleChoices.nth(0)).toBeDisabled();
  await expect(settledVehicleChoices.nth(1)).toBeDisabled();
  await expect(page.locator('#dailySettlementVehicleOptions')).toContainText('0 افغانی · تسویه شد');

  await page.goto('/?view=partners');
  await page.locator('#btnPreviewFullPartnerSettlement').click();
  await expect(page.locator('#fullPartnerSettlementPreview')).toBeVisible();
  await expect(page.locator('#fullPartnerSettlementTotal')).toHaveText('4,220 افغانی');
  await expect(page.locator('#fullPartnerSettlementBreakdown')).toContainText('غفران');
  await expect(page.locator('#fullPartnerSettlementBreakdown')).toContainText('3,680 افغانی');
  await expect(page.locator('#fullPartnerSettlementBreakdown')).toContainText('540 افغانی');
  await expect(page.locator('#btnConfirmFullPartnerSettlement')).toBeEnabled();
  page.once('dialog', async (dialog) => {
    expect(dialog.message()).toContain('4,220');
    expect(dialog.message()).toContain('غفران');
    expect(dialog.message()).toContain('شریک سوم');
    await dialog.accept();
  });
  await page.locator('#btnConfirmFullPartnerSettlement').click();
  await expect(page.locator('.toast-success').last()).toContainText('تسویهٔ کامل 2 شریک');
  await expect.poll(() => dailyInsertRequests.length).toBe(4);
  await expect.poll(async () => {
    const rows = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'));
    return rows.filter((row) => row.description.startsWith('تسویهٔ کامل گروهی شرکا')).length;
  }).toBe(2);
  expect(await readBalances()).toEqual({
    [partnerIds[0]]: '0',
    [partnerIds[1]]: '0',
    [partnerIds[2]]: '0',
  });
  const fullSettlementRows = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]')
      .filter((row) => row.description.startsWith('تسویهٔ کامل گروهی شرکا')));
  expect(fullSettlementRows.map((row) => [row.partner_id, row.amount]).sort())
    .toEqual([[partnerIds[0], 3680], [partnerIds[2], 540]].sort());
  for (const row of fullSettlementRows) {
    expect(row.transaction_type).toBe('partner_settlement');
    expect(row.vehicle_allocations.reduce((sum, allocation) => sum + allocation.amount, 0))
      .toBe(row.amount);
    expect(row._pending_sync).toBe(false);
  }
  const batchAudit = await page.evaluate((rowIds) =>
    JSON.parse(localStorage.getItem('gomrok_audit_events') || '[]')
      .filter((event) => rowIds.includes(event.record_id)), fullSettlementRows.map((row) => row.id));
  expect(batchAudit).toHaveLength(2);
  await page.goto('/?view=partners');
  await expect(page.locator('#partnersView')).toBeVisible();
  await expect.poll(readBalances).toEqual({
    [partnerIds[0]]: '0',
    [partnerIds[1]]: '0',
    [partnerIds[2]]: '0',
  });

  await page.evaluate(() => {
    localStorage.removeItem('gomrok_flashcard_progress');
    localStorage.removeItem('gomrok_flashcard_history');
  });
  await page.context().setOffline(true);
  await page.goto('/?view=training');
  await expect(page.locator('#trainingView')).toBeVisible();
  await expect(page.locator('#trainingCardFront')).not.toBeEmpty();
  await page.locator('#btnFlipTrainingCard').click();
  await expect(page.locator('#trainingCardBack')).toBeVisible();
  await page.locator('[data-training-grade="4"]').click();
  const savedLearningProgress = await page.evaluate(() => ({
    progress: JSON.parse(localStorage.getItem('gomrok_flashcard_progress') || '{}'),
    history: JSON.parse(localStorage.getItem('gomrok_flashcard_history') || '{}'),
  }));
  expect(Object.keys(savedLearningProgress.progress)).toHaveLength(1);
  expect(Object.values(savedLearningProgress.history)[0].reviewed).toBe(1);

  await page.locator('#btnAccountingQuizMode').click();
  await expect(page.locator('#trainingQuizPanel')).toBeVisible();
  await expect(page.locator('#trainingQuizQuestion')).not.toBeEmpty();
  await page.locator('[data-quiz-choice="0"]').click();
  await expect(page.locator('#trainingQuizFeedback')).not.toBeEmpty();
  await expect(page.locator('#btnNextQuizQuestion')).toBeEnabled();
});
