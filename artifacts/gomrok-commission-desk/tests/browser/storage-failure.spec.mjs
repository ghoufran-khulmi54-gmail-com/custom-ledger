import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { BACKUP_FORMAT, validateAccountingData } from '../../backup-domain.js';

const existingRecord = {
  id: 'a0d35923-c822-4a37-9a5f-13fa08792332',
  plate_number: 'KEEP-001',
  container_number: 'EXISTING-CONTAINER',
  customer_name: 'Existing customer',
  pre_entry_date: '2026-10-31',
  truck_commission: 1250,
  license_fee: 200,
  driver_balance: 0,
  loading_cost: 0,
  border_expense: 50,
  staff_expense: 0,
  unloading_expense: 0,
  _pending_sync: true,
};
const rejectedPlate = 'FAIL-QUOTA-01';
const rejectedRemittanceNumber = 'FAIL-REM-QUOTA-01';
const existingRemittance = {
  id: 'existing-remittance',
  remittance_number: 'KEEP-REM-01',
  remittance_date: '1405/08/09',
  sender_name: 'Existing sender',
  receiver_name: 'Existing receiver',
  total_amount: 1450,
  notes: '',
  _pending_sync: true,
};
const existingDailyTransaction = {
  id: '4ad1ce99-d185-4a68-905a-17e3dff4d8df',
  transaction_type: 'income',
  category: 'daily_income',
  partner_id: null,
  customer_invoice_id: null,
  vehicle_id: null,
  amount: 875,
  transaction_date: '2026-11-01',
  description: 'Existing daily ledger entry',
  created_at: '2026-10-31T12:00:00.000Z',
  updated_at: '2026-10-31T12:00:00.000Z',
  _pending_sync: false,
};
const existingBorderExpense = {
  id: '5d69d948-8249-4b15-84d7-70dd11ef33a5',
  transaction_type: 'expense',
  category: 'border_consumption',
  partner_id: null,
  customer_invoice_id: null,
  vehicle_id: null,
  amount: 325,
  transaction_date: '2026-11-01',
  description: 'Existing border expense',
  created_at: '2026-10-31T12:00:00.000Z',
  updated_at: '2026-10-31T12:00:00.000Z',
  _pending_sync: false,
};
const rejectedDailyDescription = 'Quota failure daily entry';
const rejectedBorderExpenseDescription = 'Quota failure border expense';
const user = {
  id: 'browser-fixture-user',
  email: 'fixture@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

test('a real vehicle save reports quota failure, preserves prior data, and downloads a valid backup', async ({ page }) => {
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      if (request.method() === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      const payload = JSON.parse(request.postData() || '{}');
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...payload, id: payload.id || existingRecord.id }),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ seededRecord, targetPlate, fixtureUser }) => {
    let quotaFailureArmed = false;
    let quotaFailureThrown = false;
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (quotaFailureArmed && !quotaFailureThrown && key === 'gomrok_records') {
        try {
          const rows = JSON.parse(String(value));
          if (rows.some((row) => row.plate_number === targetPlate)) {
            quotaFailureThrown = true;
            throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
          }
        } catch (error) {
          if (error?.name === 'QuotaExceededError') throw error;
        }
      }
      return originalSetItem.call(this, key, value);
    };
    window.armQuotaFailure = () => { quotaFailureArmed = true; };
    window.didTriggerQuotaFailure = () => quotaFailureThrown;

    if (sessionStorage.getItem('gomrok-browser-quota-fixture')) return;
    sessionStorage.setItem('gomrok-browser-quota-fixture', 'seeded');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([seededRecord]));
  }, { seededRecord: existingRecord, targetPlate: rejectedPlate, fixtureUser: user });

  await page.goto('/');
  await expect(page.locator('#btnNewRecord')).toBeVisible();
  await expect.poll(() => page.locator('#syncText').textContent()).toMatch(/همگام با سرور|محلی‌اند/);

  const before = await page.evaluate(() => Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index);
      return [key, localStorage.getItem(key)];
    }),
  ));

  await page.getByRole('button', { name: 'ثبت موتر جدید', exact: true }).click();
  await page.locator('#inpPlateNumber').fill(rejectedPlate);
  await page.locator('#inpCustomerName').fill('Quota failure test');
  await page.locator('#inpPreEntryDateShamsi').fill('1405/08/10');
  await page.evaluate(() => window.armQuotaFailure());
  await page.locator('#btnSaveRecord').click();

  const errorToast = page.locator('.toast-error').filter({ hasText: 'ذخیره نشد' });
  await expect(errorToast).toBeVisible();
  await expect(errorToast).toContainText('ثبت در صف ارسال نیست');
  await expect(errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true })).toBeVisible();
  await expect(page.locator('.toast-success')).toHaveCount(0);
  await expect(page.locator('#recordModal')).toHaveClass(/open/);
  await expect(page.locator('#recordsTableBody')).not.toContainText(rejectedPlate);
  expect(await page.evaluate(() => window.didTriggerQuotaFailure())).toBe(true);

  const after = await page.evaluate(() => Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index);
      return [key, localStorage.getItem(key)];
    }),
  ));
  expect(after).toEqual(before);

  const downloadPromise = page.waitForEvent('download');
  await errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^gomrok-before-storage-retry-.*\.json$/);
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(backup.format).toBe(BACKUP_FORMAT);
  expect(backup.version).toBe(1);
  expect(() => validateAccountingData(backup.data)).not.toThrow();
  expect(backup.data.records.map((record) => record.id)).toEqual([existingRecord.id]);
  expect(backup.data.records.some((record) => record.plate_number === rejectedPlate)).toBe(false);
});

test('a real remittance save rolls back on quota failure without queueing or auditing it', async ({ page }) => {
  const serverRemittanceId = 'ad3ef6c2-36c4-4af8-a8ea-1a56b98d7ce1';
  const linkedRecord = {
    ...existingRecord,
    remittance_id: existingRemittance.id,
    remittance_number: existingRemittance.remittance_number,
    remittance_date: existingRemittance.remittance_date,
    _pending_sync: true,
  };
  const priorAudit = [{
    id: 'existing-audit-event',
    actor_id: user.id,
    action: 'INSERT',
    entity: 'remittances',
    record_id: existingRemittance.id,
    summary: 'Existing remittance',
    occurred_at: '2026-10-31T12:00:00.000Z',
  }];
  let remittanceWriteRequests = 0;
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      if (url.pathname.endsWith('/remittances') && request.method() !== 'GET') {
        remittanceWriteRequests += 1;
      }
      if (request.method() === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      const payload = JSON.parse(request.postData() || '{}');
      const id = payload.id || (url.pathname.endsWith('/remittances')
        ? serverRemittanceId
        : existingRecord.id);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...payload, id }),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ seededRecord, seededRemittance, seededAudit, rejectedNumber, fixtureUser }) => {
    let quotaFailureArmed = false;
    let quotaFailureThrown = false;
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (quotaFailureArmed && !quotaFailureThrown && key === 'gomrok_remittances') {
        try {
          const rows = JSON.parse(String(value));
          if (rows.some((row) => row.remittance_number === rejectedNumber)) {
            quotaFailureThrown = true;
            throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
          }
        } catch (error) {
          if (error?.name === 'QuotaExceededError') throw error;
        }
      }
      return originalSetItem.call(this, key, value);
    };
    window.armQuotaFailure = () => { quotaFailureArmed = true; };
    window.didTriggerQuotaFailure = () => quotaFailureThrown;

    if (sessionStorage.getItem('gomrok-browser-remittance-quota-fixture')) return;
    sessionStorage.setItem('gomrok-browser-remittance-quota-fixture', 'seeded');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([seededRecord]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([seededRemittance]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify(seededAudit));
  }, {
    seededRecord: linkedRecord,
    seededRemittance: existingRemittance,
    seededAudit: priorAudit,
    rejectedNumber: rejectedRemittanceNumber,
    fixtureUser: user,
  });

  await page.goto('/?view=remittances');
  await expect(page.locator('#btnNewRemittance')).toBeVisible();
  await expect.poll(() => page.locator('#syncText').textContent())
    .toMatch(/همگام با سرور|محلی‌اند/);
  await expect(page.locator('#remittancesTableBody tr')).toHaveCount(1);
  const beforeTable = await page.locator('#remittancesTableBody').innerText();
  const beforeStorage = await page.evaluate(() => Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index);
      return [key, localStorage.getItem(key)];
    }),
  ));
  const writesBeforeSave = remittanceWriteRequests;

  await page.locator('#btnNewRemittance').click();
  await page.locator('#remittanceNumber').fill(rejectedRemittanceNumber);
  await page.evaluate(() => window.armQuotaFailure());
  await page.locator('#btnSaveRemittance').click();

  const errorToast = page.locator('.toast-error').filter({ hasText: 'ذخیره نشد' });
  await expect(errorToast).toBeVisible();
  await expect(errorToast).toContainText('ثبت در صف ارسال نیست');
  await expect(errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true })).toBeVisible();
  await expect(page.locator('.toast-success')).toHaveCount(0);
  await expect(page.locator('#remittanceModal')).toHaveClass(/open/);
  await expect(page.locator('#remittancesTableBody')).not.toContainText(rejectedRemittanceNumber);
  await expect(page.locator('#remittancesTableBody')).toHaveCount(1);
  expect(await page.locator('#remittancesTableBody').innerText()).toBe(beforeTable);
  expect(await page.evaluate(() => window.didTriggerQuotaFailure())).toBe(true);
  expect(remittanceWriteRequests).toBe(writesBeforeSave);

  const afterStorage = await page.evaluate(() => Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index);
      return [key, localStorage.getItem(key)];
    }),
  ));
  expect(afterStorage).toEqual(beforeStorage);
  expect(JSON.parse(afterStorage.gomrok_audit_events)).toEqual(priorAudit);

  const downloadPromise = page.waitForEvent('download');
  await errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^gomrok-before-storage-retry-.*\.json$/);
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(backup.format).toBe(BACKUP_FORMAT);
  expect(backup.version).toBe(1);
  expect(() => validateAccountingData(backup.data)).not.toThrow();
  expect(backup.data.remittances.map((remittance) => remittance.remittance_number))
    .toEqual([existingRemittance.remittance_number]);
  expect(backup.data.records.map((record) => record.id)).toEqual([linkedRecord.id]);
  expect(backup.data.localAuditEvents).toEqual(priorAudit);
});

test('editing a remittance preserves linked vehicles and totals after quota failure', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-01T12:00:00.000Z') });
  const linkedRecord = {
    ...existingRecord,
    remittance_id: existingRemittance.id,
    remittance_number: existingRemittance.remittance_number,
    remittance_date: existingRemittance.remittance_date,
    remittance: 1450,
    total_expenses: 50,
    net_profit: 1400,
    stage: 'حواله شد',
    _pending_sync: false,
  };
  const savedRemittance = { ...existingRemittance, _pending_sync: false };
  const priorAudit = [{
    id: 'existing-remittance-edit-audit',
    actor_id: user.id,
    action: 'INSERT',
    entity: 'remittances',
    record_id: existingRemittance.id,
    summary: 'Existing remittance',
    occurred_at: '2026-10-31T12:00:00.000Z',
  }];
  let remittanceWriteRequests = 0;
  let vehicleWriteRequests = 0;

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      if (request.method() !== 'GET' && url.pathname.endsWith('/remittances')) remittanceWriteRequests += 1;
      if (request.method() !== 'GET' && url.pathname.endsWith('/truck_commissions')) vehicleWriteRequests += 1;
      if (request.method() === 'GET') {
        const rows = url.pathname.endsWith('/remittances')
          ? [savedRemittance]
          : url.pathname.endsWith('/truck_commissions')
            ? [linkedRecord]
            : [];
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
      }
      const payload = JSON.parse(request.postData() || '{}');
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...payload, id: payload.id || existingRemittance.id }),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ seededRecord, seededRemittance, seededAudit, attemptedNumber, fixtureUser }) => {
    let quotaFailureArmed = false;
    let quotaFailureThrown = false;
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (quotaFailureArmed && !quotaFailureThrown && key === 'gomrok_remittances') {
        try {
          const rows = JSON.parse(String(value));
          if (rows.some((row) => row.remittance_number === attemptedNumber)) {
            quotaFailureThrown = true;
            throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
          }
        } catch (error) {
          if (error?.name === 'QuotaExceededError') throw error;
        }
      }
      return originalSetItem.call(this, key, value);
    };
    window.armQuotaFailure = () => { quotaFailureArmed = true; };
    window.didTriggerQuotaFailure = () => quotaFailureThrown;

    if (sessionStorage.getItem('gomrok-browser-remittance-edit-quota-fixture')) return;
    sessionStorage.setItem('gomrok-browser-remittance-edit-quota-fixture', 'seeded');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([seededRecord]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([seededRemittance]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify(seededAudit));
  }, {
    seededRecord: linkedRecord,
    seededRemittance: savedRemittance,
    seededAudit: priorAudit,
    attemptedNumber: 'EDIT-FAIL-QUOTA-01',
    fixtureUser: user,
  });

  await page.goto('/?view=remittances');
  await expect(page.locator('#btnNewRemittance')).toBeVisible();
  await expect.poll(() => page.locator('#syncText').textContent())
    .toMatch(/همگام با سرور|محلی‌اند/);
  await expect(page.locator('#remittancesTableBody tr')).toHaveCount(1);

  const beforeTable = await page.locator('#remittancesTableBody').innerText();
  expect(beforeTable).toContain(linkedRecord.plate_number);
  expect(beforeTable).toContain('1,450');
  expect(beforeTable).toContain('1,400');
  const beforeStorage = await page.evaluate(() => Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index);
      return [key, localStorage.getItem(key)];
    }),
  ));
  const writesBeforeEdit = { remittanceWriteRequests, vehicleWriteRequests };

  await page.locator('[data-remittance-action="edit"]').click();
  await expect(page.locator('#remittanceModal')).toHaveClass(/open/);
  await page.locator('#remittanceNumber').fill('EDIT-FAIL-QUOTA-01');
  await page.locator('#remittanceDateShamsi').fill('1405/08/10');
  await page.locator('#remittanceSender').fill('Changed sender');
  await page.evaluate(() => window.armQuotaFailure());
  await page.locator('#btnSaveRemittance').click();

  const errorToast = page.locator('.toast-error').filter({ hasText: 'ذخیره نشد' });
  await expect(errorToast).toBeVisible();
  await expect(errorToast).toContainText('ثبت در صف ارسال نیست');
  await expect(errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true })).toBeVisible();
  await expect(page.locator('.toast-success')).toHaveCount(0);
  await expect(page.locator('#remittanceModal')).toHaveClass(/open/);
  await expect(page.locator('#remittancesTableBody')).not.toContainText('EDIT-FAIL-QUOTA-01');
  await expect(page.locator('#remittancesTableBody tr')).toHaveCount(1);
  expect(await page.locator('#remittancesTableBody').innerText()).toBe(beforeTable);
  expect(await page.evaluate(() => window.didTriggerQuotaFailure())).toBe(true);
  expect({ remittanceWriteRequests, vehicleWriteRequests }).toEqual(writesBeforeEdit);

  const afterStorage = await page.evaluate(() => Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index);
      return [key, localStorage.getItem(key)];
    }),
  ));
  expect(afterStorage).toEqual(beforeStorage);
  const storedRemittance = JSON.parse(afterStorage.gomrok_remittances)[0];
  const storedRecord = JSON.parse(afterStorage.gomrok_records)[0];
  const priorStoredRecord = JSON.parse(beforeStorage.gomrok_records)[0];
  expect(storedRemittance).toEqual(savedRemittance);
  expect(storedRecord).toEqual(priorStoredRecord);
  expect(storedRecord.remittance_number).toBe(existingRemittance.remittance_number);
  expect(storedRecord.remittance_date).toBe(existingRemittance.remittance_date);
  expect(storedRecord.remittance).toBe(linkedRecord.remittance);
  expect(storedRecord.net_profit).toBe(linkedRecord.net_profit);
  expect(storedRemittance._pending_sync).toBe(false);
  expect(storedRecord._pending_sync).toBe(false);
  expect(JSON.parse(afterStorage.gomrok_audit_events)).toEqual(priorAudit);

  const downloadPromise = page.waitForEvent('download');
  await errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^gomrok-before-storage-retry-.*\.json$/);
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(backup.format).toBe(BACKUP_FORMAT);
  expect(backup.version).toBe(1);
  expect(() => validateAccountingData(backup.data)).not.toThrow();
  expect(backup.data.remittances).toHaveLength(1);
  expect(backup.data.remittances[0]).toMatchObject({
    id: savedRemittance.id,
    remittance_number: savedRemittance.remittance_number,
    remittance_date: savedRemittance.remittance_date,
    total_amount: savedRemittance.total_amount,
  });
  expect(backup.data.records).toHaveLength(1);
  expect(backup.data.records[0]).toMatchObject({
    id: priorStoredRecord.id,
    remittance_id: priorStoredRecord.remittance_id,
    remittance_number: priorStoredRecord.remittance_number,
    remittance_date: priorStoredRecord.remittance_date,
    truck_commission: priorStoredRecord.truck_commission,
    license_fee: priorStoredRecord.license_fee,
    border_expense: priorStoredRecord.border_expense,
  });
  expect(backup.data.localAuditEvents).toEqual(priorAudit);
  expect(backup.pendingDeletes.pendingRemittanceDeletes).toEqual([]);

  await page.reload();
  await expect(page.locator('#btnNewRemittance')).toBeVisible();
  await expect(page.locator('#remittancesTableBody tr')).toHaveCount(1);
  await expect.poll(() => page.locator('#syncText').textContent())
    .toMatch(/همگام با سرور|محلی‌اند/);
  expect(await page.locator('#remittancesTableBody').innerText()).toBe(beforeTable);
  expect({ remittanceWriteRequests, vehicleWriteRequests }).toEqual(writesBeforeEdit);

  const afterReloadStorage = await page.evaluate(() => Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index);
      return [key, localStorage.getItem(key)];
    }),
  ));
  expect(afterReloadStorage.gomrok_remittances).toBe(beforeStorage.gomrok_remittances);
  expect(afterReloadStorage.gomrok_records).toBe(beforeStorage.gomrok_records);
  expect(afterReloadStorage.gomrok_audit_events).toBe(beforeStorage.gomrok_audit_events);
  expect(afterReloadStorage.gomrok_remittances).not.toContain('EDIT-FAIL-QUOTA-01');
  expect(afterReloadStorage.gomrok_records).not.toContain('EDIT-FAIL-QUOTA-01');
  expect(afterReloadStorage.gomrok_audit_events).not.toContain('EDIT-FAIL-QUOTA-01');
  expect(JSON.parse(afterReloadStorage.gomrok_remittances)).toEqual([savedRemittance]);
  expect(JSON.parse(afterReloadStorage.gomrok_records))
    .toEqual(JSON.parse(afterStorage.gomrok_records));
  expect(JSON.parse(afterReloadStorage.gomrok_records)[0]).toMatchObject(linkedRecord);
  expect(JSON.parse(afterReloadStorage.gomrok_audit_events)).toEqual(priorAudit);
  expect(JSON.parse(afterReloadStorage.gomrok_remittances)[0]._pending_sync).toBe(false);
  expect(JSON.parse(afterReloadStorage.gomrok_records)[0]._pending_sync).toBe(false);
});

test('a successful remittance edit updates every linked vehicle, totals, and history once', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-01T12:00:00.000Z') });
  const remittanceId = 'b1d35923-c822-4a37-9a5f-13fa08792332';
  const linkedRecords = [
    {
      ...existingRecord,
      id: 'c1d35923-c822-4a37-9a5f-13fa08792332',
      plate_number: 'SUCCESS-REM-001',
      container_number: 'SUCCESS-CONTAINER-001',
      customer_name: 'First linked customer',
      pre_entry_date: '2026-11-01',
      remittance_id: remittanceId,
      remittance_number: 'SUCCESS-REM-OLD',
      remittance_date: '1405/08/09',
      remittance: 1450,
      _pending_sync: false,
    },
    {
      ...existingRecord,
      id: 'd1d35923-c822-4a37-9a5f-13fa08792332',
      plate_number: 'SUCCESS-REM-002',
      container_number: 'SUCCESS-CONTAINER-002',
      customer_name: 'Second linked customer',
      pre_entry_date: '2026-11-01',
      truck_commission: 2000,
      remittance_id: remittanceId,
      remittance_number: 'SUCCESS-REM-OLD',
      remittance_date: '1405/08/09',
      remittance: 2200,
      _pending_sync: false,
    },
  ];
  const seededRemittance = {
    ...existingRemittance,
    id: remittanceId,
    remittance_number: 'SUCCESS-REM-OLD',
    remittance_date: '1405/08/09',
    total_amount: 3650,
    _pending_sync: false,
  };
  const serverRows = {
    remittances: [{ ...seededRemittance, sync_revision: 1 }],
    truck_commissions: linkedRecords.map((record) => ({
      ...record,
      plate: record.plate_number,
      customer: record.customer_name,
      sync_revision: 1,
    })),
  };
  let remittanceWriteRequests = 0;
  let vehicleWriteRequests = 0;

  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (!url.pathname.startsWith('/rest/v1/')) return route.abort();

    const table = url.pathname.split('/').pop();
    if (request.method() === 'GET') {
      const rows = serverRows[table] || [];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
    }

    if (request.method() === 'PATCH' && table === 'remittances') remittanceWriteRequests += 1;
    if (request.method() === 'PATCH' && table === 'truck_commissions') vehicleWriteRequests += 1;
    const payload = JSON.parse(request.postData() || '{}');
    const matchId = (url.searchParams.get('id') || '').replace(/^eq\./, '');
    const rows = serverRows[table] || [];
    const index = rows.findIndex((row) => row.id === matchId);
    const saved = index >= 0
      ? { ...rows[index], ...payload }
      : { ...payload, id: payload.id || remittanceId };
    if (index >= 0) rows[index] = saved;
    else rows.push(saved);
    serverRows[table] = rows;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(saved) });
  });

  await page.addInitScript(({ records, remittance, fixtureUser }) => {
    if (sessionStorage.getItem('gomrok-browser-remittance-success-fixture')) return;
    sessionStorage.setItem('gomrok-browser-remittance-success-fixture', 'seeded');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify(records));
    localStorage.setItem('gomrok_remittances', JSON.stringify([remittance]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify([{
      id: 'success-remittance-prior-audit',
      actor_id: fixtureUser.id,
      action: 'INSERT',
      entity: 'remittances',
      record_id: remittance.id,
      summary: 'Initial remittance',
      occurred_at: '2026-10-31T12:00:00.000Z',
    }]));
  }, { records: linkedRecords, remittance: seededRemittance, fixtureUser: user });

  await page.goto('/?view=remittances');
  await expect(page.locator('#btnNewRemittance')).toBeVisible();
  await expect.poll(() => page.locator('#syncText').textContent()).toContain('همگام با سرور');
  await expect(page.locator('#remittancesTableBody tr')).toHaveCount(1);
  await expect(page.locator('#remittancesTableBody tr').first()).toContainText('SUCCESS-REM-OLD');
  await expect(page.locator('#remittancesTableBody tr').first()).toContainText('SUCCESS-REM-001');
  await expect(page.locator('#remittancesTableBody tr').first()).toContainText('SUCCESS-REM-002');

  await page.locator('[data-remittance-action="edit"]').click();
  await expect(page.locator('#remittanceModal')).toHaveClass(/open/);
  await page.locator('#remittanceNumber').fill('SUCCESS-REM-UPDATED');
  await page.locator('#remittanceDateShamsi').fill('1405/08/11');
  await page.locator('#btnSaveRemittance').click();
  await expect(page.locator('.toast-success').filter({ hasText: 'حواله ویرایش شد' })).toBeVisible();
  await expect(page.locator('#syncText')).toContainText('همگام با سرور');
  await expect(page.locator('#remittanceModal')).not.toHaveClass(/open/);
  await expect(page.locator('#remittancesTableBody tr').first()).toContainText('SUCCESS-REM-UPDATED');
  await expect(page.locator('#remittancesTableBody tr').first()).toContainText('1405/08/11');
  await expect(page.locator('#remittancesTableBody tr').first()).toContainText('3,650');

  const afterEdit = await page.evaluate(() => ({
    records: JSON.parse(localStorage.getItem('gomrok_records') || '[]'),
    remittances: JSON.parse(localStorage.getItem('gomrok_remittances') || '[]'),
    audit: JSON.parse(localStorage.getItem('gomrok_audit_events') || '[]'),
  }));
  expect(afterEdit.records).toHaveLength(2);
  for (const record of afterEdit.records) {
    expect(record).toMatchObject({
      remittance_id: remittanceId,
      remittance_number: 'SUCCESS-REM-UPDATED',
      remittance_date: '1405/08/11',
      _pending_sync: false,
    });
  }
  expect(afterEdit.remittances).toHaveLength(1);
  expect(afterEdit.remittances[0]).toMatchObject({
    remittance_number: 'SUCCESS-REM-UPDATED',
    remittance_date: '1405/08/11',
    total_amount: 3650,
    _pending_sync: false,
  });
  expect(afterEdit.audit).toHaveLength(2);
  const editEvents = afterEdit.audit.filter((event) =>
    event.action === 'UPDATE' && event.entity === 'remittances' && event.record_id === remittanceId);
  expect(editEvents).toHaveLength(1);
  expect(editEvents[0].summary).toContain('SUCCESS-REM-UPDATED');
  expect(editEvents[0].summary).toContain('1405/08/11');
  expect(remittanceWriteRequests).toBe(1);
  expect(vehicleWriteRequests).toBe(2);
  expect(serverRows.remittances[0]).toMatchObject({
    remittance_number: 'SUCCESS-REM-UPDATED',
    remittance_date: '1405/08/11',
    total_amount: 3650,
  });
  expect(serverRows.truck_commissions).toHaveLength(2);
  for (const record of serverRows.truck_commissions) {
    expect(record).toMatchObject({
      remittance_id: remittanceId,
      remittance_date: '1405/08/11',
    });
  }

  await page.goto('/?view=dashboard');
  await expect(page.locator('#recordsTableBody tr')).toHaveCount(2);
  for (const plate of ['SUCCESS-REM-001', 'SUCCESS-REM-002']) {
    const vehicleRow = page.locator('#recordsTableBody tr').filter({ hasText: plate });
    await expect(vehicleRow).toContainText('SUCCESS-REM-UPDATED');
    await vehicleRow.locator('[data-record-action="edit"]').click();
    await expect(page.locator('#recordModal')).toHaveClass(/open/);
    await expect(page.locator('#inpRemittanceId option:checked'))
      .toHaveText('SUCCESS-REM-UPDATED — 1405/08/11');
    await page.locator('#btnCancelRecord').click();
  }

  await page.goto('/?view=history');
  const historyRows = page.locator('#historyBody tr');
  await expect(historyRows).toHaveCount(2);
  const editHistoryRow = historyRows.filter({ hasText: 'SUCCESS-REM-UPDATED' });
  await expect(editHistoryRow).toHaveCount(1);
  await expect(editHistoryRow).toContainText('1405/08/11');
  await expect(editHistoryRow).toContainText('ویرایش');
});

test('a real daily ledger save stays out of storage and the upload queue after quota failure', async ({ page }) => {
  const priorAudit = [{
    id: 'existing-daily-audit-event',
    actor_id: user.id,
    action: 'INSERT',
    entity: 'daily_transactions',
    record_id: existingDailyTransaction.id,
    summary: 'Existing daily ledger entry',
    occurred_at: '2026-10-31T12:00:00.000Z',
  }];
  let dailyWriteRequests = 0;
  await page.clock.install({ time: new Date('2026-11-01T12:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      if (url.pathname.endsWith('/daily_transactions')) {
        if (request.method() !== 'GET') dailyWriteRequests += 1;
        if (request.method() === 'GET') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify([existingDailyTransaction]),
          });
        }
      }
      if (request.method() === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      const payload = JSON.parse(request.postData() || '{}');
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...payload, id: payload.id || existingDailyTransaction.id }),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ seededTransaction, seededAudit, rejectedDescription, fixtureUser }) => {
    let quotaFailureArmed = false;
    let quotaFailureThrown = false;
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (quotaFailureArmed && !quotaFailureThrown && key === 'gomrok_daily_transactions') {
        try {
          const rows = JSON.parse(String(value));
          if (rows.some((row) => row.description === rejectedDescription)) {
            quotaFailureThrown = true;
            throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
          }
        } catch (error) {
          if (error?.name === 'QuotaExceededError') throw error;
        }
      }
      return originalSetItem.call(this, key, value);
    };
    window.armQuotaFailure = () => { quotaFailureArmed = true; };
    window.didTriggerQuotaFailure = () => quotaFailureThrown;

    if (sessionStorage.getItem('gomrok-browser-daily-quota-fixture')) return;
    sessionStorage.setItem('gomrok-browser-daily-quota-fixture', 'seeded');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([seededTransaction]));
    localStorage.setItem('gomrok_daily_transaction_deletes', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify(seededAudit));
  }, {
    seededTransaction: existingDailyTransaction,
    seededAudit: priorAudit,
    rejectedDescription: rejectedDailyDescription,
    fixtureUser: user,
  });

  await page.goto('/?view=daily');
  await expect(page.locator('#dailyTransactionForm')).toBeVisible();
  await expect.poll(() => page.locator('#syncText').textContent())
    .toContain('همگام با سرور');
  await expect(page.locator('#dailyTransactionsBody')).toContainText(existingDailyTransaction.description);
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(1);

  const before = await page.evaluate(() => ({
    transactions: localStorage.getItem('gomrok_daily_transactions'),
    queue: localStorage.getItem('gomrok_daily_transaction_deletes'),
    audit: localStorage.getItem('gomrok_audit_events'),
  }));
  const writesBeforeSave = dailyWriteRequests;

  await page.locator('#dailyTransactionType').selectOption('income');
  await page.locator('#dailyTransactionAmount').fill('245');
  await page.locator('#dailyTransactionDescription').fill(rejectedDailyDescription);
  await page.evaluate(() => window.armQuotaFailure());
  await page.locator('#dailySaveButton').click();

  const errorToast = page.locator('.toast-error').filter({ hasText: 'ذخیره نشد' });
  await expect(errorToast).toBeVisible({ timeout: 5000 });
  await expect(errorToast).toContainText('ثبت در صف ارسال نیست');
  await expect(errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true })).toBeVisible();
  await expect(page.locator('.toast-success')).toHaveCount(0);
  await expect(page.locator('#dailyTransactionsBody')).toContainText(existingDailyTransaction.description);
  await expect(page.locator('#dailyTransactionsBody')).not.toContainText(rejectedDailyDescription);
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(1);
  expect(await page.evaluate(() => window.didTriggerQuotaFailure())).toBe(true);
  expect(dailyWriteRequests).toBe(writesBeforeSave);

  const after = await page.evaluate(() => ({
    transactions: localStorage.getItem('gomrok_daily_transactions'),
    queue: localStorage.getItem('gomrok_daily_transaction_deletes'),
    audit: localStorage.getItem('gomrok_audit_events'),
  }));
  expect(after).toEqual(before);
  expect(JSON.parse(after.transactions)).toEqual([existingDailyTransaction]);
  expect(JSON.parse(after.transactions).some((row) => row.description === rejectedDailyDescription)).toBe(false);
  expect(JSON.parse(after.audit)).toEqual(priorAudit);

  const downloadPromise = page.waitForEvent('download');
  await errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^gomrok-before-storage-retry-.*\.json$/);
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(backup.format).toBe(BACKUP_FORMAT);
  expect(backup.version).toBe(1);
  expect(() => validateAccountingData(backup.data)).not.toThrow();
  expect(backup.data.dailyTransactions.map((transaction) => transaction.id))
    .toEqual([existingDailyTransaction.id]);
  expect(backup.data.dailyTransactions.some((transaction) =>
    transaction.description === rejectedDailyDescription)).toBe(false);
  expect(backup.data.localAuditEvents).toEqual(priorAudit);
  expect(backup.pendingDeletes.pendingDailyTransactionDeletes).toEqual([]);
});

test('a border expense save stays out of storage and the upload queue after quota failure', async ({ page }) => {
  const priorAudit = [{
    id: 'existing-border-expense-audit-event',
    actor_id: user.id,
    action: 'INSERT',
    entity: 'daily_transactions',
    record_id: existingBorderExpense.id,
    summary: 'Existing border expense',
    occurred_at: '2026-10-31T12:00:00.000Z',
  }];
  let dailyWriteRequests = 0;
  await page.clock.install({ time: new Date('2026-11-01T12:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      if (url.pathname.endsWith('/daily_transactions')) {
        if (request.method() !== 'GET') dailyWriteRequests += 1;
        if (request.method() === 'GET') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify([existingBorderExpense]),
          });
        }
      }
      if (request.method() === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      const payload = JSON.parse(request.postData() || '{}');
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...payload, id: payload.id || existingBorderExpense.id }),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ seededTransaction, seededAudit, rejectedDescription, fixtureUser }) => {
    let quotaFailureArmed = false;
    let quotaFailureThrown = false;
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (quotaFailureArmed && !quotaFailureThrown && key === 'gomrok_daily_transactions') {
        try {
          const rows = JSON.parse(String(value));
          if (rows.some((row) => row.description === rejectedDescription)) {
            quotaFailureThrown = true;
            throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
          }
        } catch (error) {
          if (error?.name === 'QuotaExceededError') throw error;
        }
      }
      return originalSetItem.call(this, key, value);
    };
    window.armQuotaFailure = () => { quotaFailureArmed = true; };
    window.didTriggerQuotaFailure = () => quotaFailureThrown;

    if (sessionStorage.getItem('gomrok-browser-border-expense-quota-fixture')) return;
    sessionStorage.setItem('gomrok-browser-border-expense-quota-fixture', 'seeded');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([seededTransaction]));
    localStorage.setItem('gomrok_daily_transaction_deletes', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify(seededAudit));
  }, {
    seededTransaction: existingBorderExpense,
    seededAudit: priorAudit,
    rejectedDescription: rejectedBorderExpenseDescription,
    fixtureUser: user,
  });

  await page.goto('/?view=border');
  await expect(page.locator('#borderExpenseForm')).toBeVisible();
  await expect.poll(() => page.locator('#syncText').textContent())
    .toMatch(/همگام با سرور|محلی‌اند/);
  await expect(page.locator('#borderExpensesBody')).toContainText(existingBorderExpense.description);
  await expect(page.locator('#borderExpensesBody tr')).toHaveCount(1);

  const before = await page.evaluate(() => ({
    transactions: localStorage.getItem('gomrok_daily_transactions'),
    queue: localStorage.getItem('gomrok_daily_transaction_deletes'),
    audit: localStorage.getItem('gomrok_audit_events'),
  }));
  const writesBeforeSave = dailyWriteRequests;

  await page.locator('#borderExpenseAmount').fill('245');
  await page.locator('#borderExpenseDescription').fill(rejectedBorderExpenseDescription);
  await page.evaluate(() => window.armQuotaFailure());
  await page.locator('#borderExpenseSaveButton').click();

  const errorToast = page.locator('.toast-error').filter({ hasText: 'ذخیره نشد' });
  await expect(errorToast).toBeVisible({ timeout: 5000 });
  await expect(errorToast).toContainText('ثبت در صف ارسال نیست');
  await expect(errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true })).toBeVisible();
  await expect(page.locator('.toast-success')).toHaveCount(0);
  await expect(page.locator('#borderExpensesBody')).toContainText(existingBorderExpense.description);
  await expect(page.locator('#borderExpensesBody')).not.toContainText(rejectedBorderExpenseDescription);
  await expect(page.locator('#borderExpensesBody tr')).toHaveCount(1);
  expect(await page.evaluate(() => window.didTriggerQuotaFailure())).toBe(true);
  expect(dailyWriteRequests).toBe(writesBeforeSave);

  const after = await page.evaluate(() => ({
    transactions: localStorage.getItem('gomrok_daily_transactions'),
    queue: localStorage.getItem('gomrok_daily_transaction_deletes'),
    audit: localStorage.getItem('gomrok_audit_events'),
  }));
  expect(after).toEqual(before);
  expect(JSON.parse(after.transactions)).toEqual([existingBorderExpense]);
  expect(JSON.parse(after.transactions).some((row) =>
    row.description === rejectedBorderExpenseDescription)).toBe(false);
  expect(JSON.parse(after.audit)).toEqual(priorAudit);

  const downloadPromise = page.waitForEvent('download');
  await errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^gomrok-before-storage-retry-.*\.json$/);
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(backup.format).toBe(BACKUP_FORMAT);
  expect(backup.version).toBe(1);
  expect(() => validateAccountingData(backup.data)).not.toThrow();
  expect(backup.data.dailyTransactions.map((transaction) => transaction.id))
    .toEqual([existingBorderExpense.id]);
  expect(backup.data.dailyTransactions.some((transaction) =>
    transaction.description === rejectedBorderExpenseDescription)).toBe(false);
  expect(backup.data.localAuditEvents).toEqual(priorAudit);
  expect(backup.pendingDeletes.pendingDailyTransactionDeletes).toEqual([]);
});

test('editing a queued daily transaction preserves its value and upload state after quota failure', async ({ page }) => {
  const queuedTransaction = { ...existingDailyTransaction, _pending_sync: true };
  const priorAudit = [{
    id: 'existing-daily-edit-audit-event',
    actor_id: user.id,
    action: 'INSERT',
    entity: 'daily_transactions',
    record_id: queuedTransaction.id,
    summary: queuedTransaction.description,
    occurred_at: queuedTransaction.created_at,
  }];
  const rejectedDescription = 'Quota failure edited daily entry';
  let dailyWriteRequests = 0;

  await page.clock.install({ time: new Date('2026-11-01T12:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      if (url.pathname.endsWith('/daily_transactions')) {
        if (request.method() !== 'GET') dailyWriteRequests += 1;
        if (request.method() === 'GET') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: '[]',
          });
        }
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Simulated upload failure' }),
        });
      }
      if (request.method() === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      const payload = JSON.parse(request.postData() || '{}');
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...payload, id: payload.id || existingDailyTransaction.id }),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ seededTransaction, seededAudit, attemptedDescription, fixtureUser }) => {
    let quotaFailureArmed = false;
    let quotaFailureThrown = false;
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (quotaFailureArmed && !quotaFailureThrown && key === 'gomrok_daily_transactions') {
        try {
          const rows = JSON.parse(String(value));
          if (rows.some((row) =>
            row.id === seededTransaction.id && row.description === attemptedDescription)) {
            quotaFailureThrown = true;
            throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
          }
        } catch (error) {
          if (error?.name === 'QuotaExceededError') throw error;
        }
      }
      return originalSetItem.call(this, key, value);
    };
    window.armQuotaFailure = () => { quotaFailureArmed = true; };
    window.didTriggerQuotaFailure = () => quotaFailureThrown;

    if (sessionStorage.getItem('gomrok-browser-daily-edit-quota-fixture')) return;
    sessionStorage.setItem('gomrok-browser-daily-edit-quota-fixture', 'seeded');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([seededTransaction]));
    localStorage.setItem('gomrok_daily_transaction_deletes', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify(seededAudit));
  }, {
    seededTransaction: queuedTransaction,
    seededAudit: priorAudit,
    attemptedDescription: rejectedDescription,
    fixtureUser: user,
  });

  await page.goto('/?view=daily');
  await expect(page.locator('#dailyTransactionForm')).toBeVisible();
  await expect.poll(() => page.locator('#syncText').textContent())
    .toContain('daily_transactions: SYNC_FAILED');
  await expect.poll(() => dailyWriteRequests).toBeGreaterThan(0);
  await expect(page.locator('#dailyTransactionsBody')).toContainText(queuedTransaction.description);
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(1);
  const beforeRow = await page.locator('#dailyTransactionsBody tr').first().innerText();

  const before = await page.evaluate(() => ({
    transactions: localStorage.getItem('gomrok_daily_transactions'),
    queue: localStorage.getItem('gomrok_daily_transaction_deletes'),
    audit: localStorage.getItem('gomrok_audit_events'),
  }));
  const writesBeforeEdit = dailyWriteRequests;

  await page.locator('[data-daily-action="edit"]').click();
  await expect(page.locator('#dailySaveButton')).toHaveText('ذخیره ویرایش');
  await page.locator('#dailyTransactionAmount').fill('245');
  await page.locator('#dailyTransactionDescription').fill(rejectedDescription);
  await page.evaluate(() => window.armQuotaFailure());
  await page.locator('#dailySaveButton').click();

  const errorToast = page.locator('.toast-error').filter({ hasText: 'ذخیره نشد' });
  await expect(errorToast).toBeVisible({ timeout: 5000 });
  await expect(errorToast).toContainText('ثبت در صف ارسال نیست');
  await expect(errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true })).toBeVisible();
  await expect(page.locator('.toast-success')).toHaveCount(0);
  await expect(page.locator('#dailyTransactionsBody')).toContainText(existingDailyTransaction.description);
  await expect(page.locator('#dailyTransactionsBody')).not.toContainText(rejectedDescription);
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(1);
  expect(await page.evaluate(() => window.didTriggerQuotaFailure())).toBe(true);
  expect(dailyWriteRequests).toBe(writesBeforeEdit);

  const after = await page.evaluate(() => ({
    transactions: localStorage.getItem('gomrok_daily_transactions'),
    queue: localStorage.getItem('gomrok_daily_transaction_deletes'),
    audit: localStorage.getItem('gomrok_audit_events'),
  }));
  expect(after).toEqual(before);
  expect(JSON.parse(after.transactions)).toEqual([queuedTransaction]);
  expect(JSON.parse(after.transactions)[0]).toMatchObject({
    id: queuedTransaction.id,
    transaction_type: queuedTransaction.transaction_type,
    category: queuedTransaction.category,
    partner_id: queuedTransaction.partner_id,
    customer_invoice_id: queuedTransaction.customer_invoice_id,
    vehicle_id: queuedTransaction.vehicle_id,
    amount: queuedTransaction.amount,
    transaction_date: queuedTransaction.transaction_date,
    description: queuedTransaction.description,
    created_at: queuedTransaction.created_at,
    updated_at: queuedTransaction.updated_at,
    _pending_sync: true,
  });
  expect(JSON.parse(after.audit)).toEqual(priorAudit);

  const downloadPromise = page.waitForEvent('download');
  await errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^gomrok-before-storage-retry-.*\.json$/);
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(backup.format).toBe(BACKUP_FORMAT);
  expect(backup.version).toBe(1);
  expect(() => validateAccountingData(backup.data)).not.toThrow();
  expect(backup.data.dailyTransactions).toHaveLength(1);
  expect(backup.data.dailyTransactions[0]).toMatchObject({
    id: queuedTransaction.id,
    transaction_type: queuedTransaction.transaction_type,
    category: queuedTransaction.category,
    amount: queuedTransaction.amount,
    transaction_date: queuedTransaction.transaction_date,
    description: queuedTransaction.description,
    created_at: queuedTransaction.created_at,
    updated_at: queuedTransaction.updated_at,
  });
  expect(backup.data.localAuditEvents).toEqual(priorAudit);
  expect(backup.pendingDeletes.pendingDailyTransactionDeletes).toEqual([]);

  await page.reload();
  await expect(page.locator('#dailyTransactionForm')).toBeVisible();
  await expect.poll(() => page.locator('#syncText').textContent())
    .toContain('daily_transactions: SYNC_FAILED');
  await expect.poll(() => page.locator('#dailyTransactionsBody').innerText())
    .toContain(queuedTransaction.description);
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(1);
  await expect(page.locator('#dailyTransactionsBody')).toContainText(queuedTransaction.description);
  await expect(page.locator('#dailyTransactionsBody')).not.toContainText(rejectedDescription);
  expect(await page.locator('#dailyTransactionsBody tr').first().innerText()).toBe(beforeRow);

  const afterReload = await page.evaluate(() => ({
    transactions: localStorage.getItem('gomrok_daily_transactions'),
    queue: localStorage.getItem('gomrok_daily_transaction_deletes'),
    audit: localStorage.getItem('gomrok_audit_events'),
  }));
  expect(afterReload).toEqual(before);
  expect(JSON.parse(afterReload.transactions)).toEqual([queuedTransaction]);
  expect(JSON.parse(afterReload.transactions)[0]._pending_sync)
    .toBe(true);
  expect(JSON.parse(afterReload.queue)).toEqual([]);
  expect(JSON.parse(afterReload.audit)).toEqual(priorAudit);
});

test('a successful daily transaction edit records one update event that survives reload', async ({ page }) => {
  const updatedDescription = 'Updated daily ledger entry';
  const priorAudit = [{
    id: 'successful-daily-edit-prior-audit',
    actor_id: user.id,
    action: 'INSERT',
    entity: 'daily_transactions',
    record_id: existingDailyTransaction.id,
    summary: existingDailyTransaction.description,
    occurred_at: existingDailyTransaction.created_at,
  }];
  const serverRows = [{
    ...existingDailyTransaction,
    sync_revision: 1,
  }];
  let dailyWriteRequests = 0;

  await page.clock.install({ time: new Date('2026-11-01T12:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (!url.pathname.startsWith('/rest/v1/')) return route.abort();

    const table = url.pathname.split('/').pop();
    if (request.method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(table === 'daily_transactions' ? serverRows : []),
      });
    }

    if (table === 'daily_transactions') {
      dailyWriteRequests += 1;
      const payload = JSON.parse(request.postData() || '{}');
      const matchId = (url.searchParams.get('id') || '').replace(/^eq\./, '');
      const index = serverRows.findIndex((row) => row.id === matchId);
      const saved = index >= 0
        ? { ...serverRows[index], ...payload }
        : { ...payload, id: payload.id || existingDailyTransaction.id };
      if (saved.payout_group_id === undefined) saved.payout_group_id = null;
      if (index >= 0) serverRows[index] = saved;
      else serverRows.push(saved);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(saved) });
    }

    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.addInitScript(({ seededTransaction, seededAudit, fixtureUser }) => {
    if (sessionStorage.getItem('gomrok-browser-daily-success-edit-fixture')) return;
    sessionStorage.setItem('gomrok-browser-daily-success-edit-fixture', 'seeded');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([seededTransaction]));
    localStorage.setItem('gomrok_daily_transaction_deletes', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify(seededAudit));
  }, {
    seededTransaction: existingDailyTransaction,
    seededAudit: priorAudit,
    fixtureUser: user,
  });

  await page.goto('/?view=daily');
  await expect(page.locator('#dailyTransactionForm')).toBeVisible();
  await expect.poll(() => page.locator('#syncText').textContent())
    .toContain('همگام با سرور');
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(1);
  await expect(page.locator('#dailyTransactionsBody')).toContainText(existingDailyTransaction.description);

  await page.locator('[data-daily-action="edit"]').click();
  await expect(page.locator('#dailySaveButton')).toHaveText('ذخیره ویرایش');
  await page.locator('#dailyTransactionAmount').fill('975');
  await page.locator('#dailyTransactionDescription').fill(updatedDescription);
  await page.locator('#dailySaveButton').click();

  await expect(page.locator('.toast-success').filter({ hasText: 'تراکنش روزانه ویرایش شد' }))
    .toBeVisible();
  await expect(page.locator('#dailyTransactionsBody')).toContainText(updatedDescription);
  await expect(page.locator('#dailyTransactionsBody')).toContainText('975');
  await expect.poll(() => page.locator('#syncText').textContent())
    .toContain('همگام با سرور');
  await expect.poll(() => dailyWriteRequests).toBe(1);

  const afterSave = await page.evaluate(() => ({
    transactions: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
    audit: JSON.parse(localStorage.getItem('gomrok_audit_events') || '[]'),
  }));
  expect(afterSave.transactions).toHaveLength(1);
  expect(afterSave.transactions[0]).toMatchObject({
    id: existingDailyTransaction.id,
    amount: 975,
    description: updatedDescription,
    created_at: existingDailyTransaction.created_at,
    _pending_sync: false,
  });
  expect(afterSave.audit).toHaveLength(2);
  const updateEvents = afterSave.audit.filter((event) =>
    event.action === 'UPDATE' &&
    event.entity === 'daily_transactions' &&
    event.record_id === existingDailyTransaction.id);
  expect(updateEvents).toHaveLength(1);
  expect(updateEvents[0].summary).toContain('875 ← 975');
  expect(updateEvents[0].summary).toContain(`${existingDailyTransaction.description} ← ${updatedDescription}`);

  await page.reload();
  await expect(page.locator('#dailyTransactionForm')).toBeVisible();
  await expect.poll(() => page.locator('#syncText').textContent())
    .toContain('همگام با سرور');
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(1);
  await expect(page.locator('#dailyTransactionsBody')).toContainText(updatedDescription);
  await expect(page.locator('#dailyTransactionsBody')).toContainText('975');

  const afterReload = await page.evaluate(() => ({
    transactions: JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'),
    audit: JSON.parse(localStorage.getItem('gomrok_audit_events') || '[]'),
  }));
  expect(afterReload).toEqual(afterSave);
  expect(afterReload.audit.filter((event) =>
    event.action === 'UPDATE' &&
    event.entity === 'daily_transactions' &&
    event.record_id === existingDailyTransaction.id)).toHaveLength(1);
  expect(serverRows).toHaveLength(1);
  expect(serverRows[0]).toMatchObject({
    id: existingDailyTransaction.id,
    amount: 975,
    description: updatedDescription,
  });
  expect(dailyWriteRequests).toBe(1);
});

test('a partner payout stays unchanged and unqueued after quota failure', async ({ page }) => {
  const partnerId = '30000000-0000-4000-8000-000000000001';
  const payoutRemittance = {
    id: 'partner-payout-remittance',
    remittance_number: 'PAYOUT-REM-01',
    remittance_date: '2026-11-01',
    sender_name: 'Payout test sender',
    receiver_name: 'Payout test receiver',
    total_amount: 10000,
    notes: '',
    _pending_sync: true,
  };
  const payoutRecord = {
    ...existingRecord,
    id: 'partner-payout-record',
    plate_number: 'PAYOUT-001',
    remittance_id: payoutRemittance.id,
    remittance_number: payoutRemittance.remittance_number,
    remittance_date: payoutRemittance.remittance_date,
    truck_commission: 10000,
    license_fee: 0,
    driver_balance: 0,
    loading_cost: 0,
    border_expense: 1000,
    staff_expense: 0,
    unloading_expense: 0,
    _pending_sync: true,
  };
  const existingPayout = {
    id: 'existing-partner-payout',
    payout_group_id: '30000000-0000-4000-8000-000000000099',
    transaction_type: 'partner_settlement',
    category: 'partner_settlement',
    partner_id: partnerId,
    customer_invoice_id: null,
    vehicle_id: null,
    amount: 1000,
    transaction_date: '2026-11-01',
    description: 'Existing partner payout',
    created_at: '2026-10-31T12:00:00.000Z',
    updated_at: '2026-10-31T12:00:00.000Z',
    _pending_sync: false,
  };
  const rejectedPayoutDescription = 'Quota failure partner payout';
  const priorAudit = [{
    id: 'existing-partner-payout-audit',
    actor_id: user.id,
    action: 'INSERT',
    entity: 'daily_transactions',
    record_id: existingPayout.id,
    summary: 'Existing partner payout',
    occurred_at: '2026-10-31T12:00:00.000Z',
  }];
  let dailyWriteRequests = 0;

  await page.clock.install({ time: new Date('2026-11-01T12:00:00.000Z') });
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      if (url.pathname.endsWith('/daily_transactions')) {
        if (request.method() !== 'GET') dailyWriteRequests += 1;
        if (request.method() === 'GET') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify([existingPayout]),
          });
        }
      }
      if (request.method() === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
      const payload = JSON.parse(request.postData() || '{}');
      const fallbackId = url.pathname.endsWith('/remittances')
        ? '40000000-0000-4000-8000-000000000001'
        : url.pathname.endsWith('/truck_commissions')
          ? '40000000-0000-4000-8000-000000000002'
          : existingPayout.id;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...payload, id: payload.id || fallbackId, sync_revision: 1 }),
      });
    }
    return route.abort();
  });

  await page.addInitScript(({ seededRecord, seededRemittance, seededPayout, seededAudit, rejectedDescription, fixtureUser }) => {
    let quotaFailureArmed = false;
    let quotaFailureThrown = false;
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (quotaFailureArmed && !quotaFailureThrown && key === 'gomrok_daily_transactions') {
        try {
          const rows = JSON.parse(String(value));
          if (rows.some((row) => row.description === rejectedDescription)) {
            quotaFailureThrown = true;
            throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
          }
        } catch (error) {
          if (error?.name === 'QuotaExceededError') throw error;
        }
      }
      return originalSetItem.call(this, key, value);
    };
    window.armQuotaFailure = () => { quotaFailureArmed = true; };
    window.didTriggerQuotaFailure = () => quotaFailureThrown;

    if (sessionStorage.getItem('gomrok-browser-partner-payout-quota-fixture')) return;
    sessionStorage.setItem('gomrok-browser-partner-payout-quota-fixture', 'seeded');
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'browser-fixture-access-token',
      refresh_token: 'browser-fixture-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    localStorage.setItem('gomrok_records', JSON.stringify([seededRecord]));
    localStorage.setItem('gomrok_remittances', JSON.stringify([seededRemittance]));
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify([seededPayout]));
    localStorage.setItem('gomrok_daily_transaction_deletes', JSON.stringify([]));
    localStorage.setItem('gomrok_audit_events', JSON.stringify(seededAudit));
  }, {
    seededRecord: payoutRecord,
    seededRemittance: payoutRemittance,
    seededPayout: existingPayout,
    seededAudit: priorAudit,
    rejectedDescription: rejectedPayoutDescription,
    fixtureUser: user,
  });

  await page.goto('/?view=partners');
  await expect(page.locator('#partnerAccountShareBalances')).toContainText('غفران');
  await expect.poll(() => page.locator('#syncText').textContent())
    .toMatch(/همگام با سرور|محلی‌اند/);
  await expect(page.locator('#partnerAccountShareBalances [data-settle-partner]').first()).toBeEnabled();
  const beforePartnerBalance = await page.locator('#partnerAccountShareBalances').innerText();

  await page.locator('#partnerAccountShareBalances [data-settle-partner]').first().click();
  await expect(page.locator('#dailyTransactionForm')).toBeVisible();
  await expect(page.locator('#dailyTransactionType')).toHaveValue('partner_settlement');
  await expect(page.locator('#dailyTransactionPartner')).toHaveValue(partnerId);
  await expect(page).toHaveURL(/view=daily/);
  await expect(page.locator('#dailyTransactionsBody')).toContainText(existingPayout.description);
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(1);
  await page.locator('#dailySettlementVehicleOptions input[data-settlement-vehicle]').first().check();
  const beforeDailyBalances = await page.locator('#dailyPartnerBalances').innerText();
  const beforeTable = await page.locator('#dailyTransactionsBody').innerText();
  const beforeStorage = await page.evaluate(() => Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index);
      return [key, localStorage.getItem(key)];
    }),
  ));
  const writesBeforeSave = dailyWriteRequests;

  await page.locator('#dailyTransactionAmount').fill('500');
  await page.locator('#dailyTransactionDescription').fill(rejectedPayoutDescription);
  await page.evaluate(() => window.armQuotaFailure());
  await page.locator('#dailySaveButton').click();

  const errorToast = page.locator('.toast-error').filter({ hasText: 'ذخیره نشد' });
  await expect(errorToast).toBeVisible({ timeout: 5000 });
  await expect(errorToast).toContainText('ثبت در صف ارسال نیست');
  await expect(errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true })).toBeVisible();
  await expect(page.locator('.toast-success')).toHaveCount(0);
  await expect(page.locator('#dailyPartnerBalances')).toContainText('3,680');
  expect(await page.locator('#dailyPartnerBalances').innerText()).toBe(beforeDailyBalances);
  await expect(page.locator('#dailyTransactionsBody')).not.toContainText(rejectedPayoutDescription);
  await expect(page.locator('#dailyTransactionsBody tr')).toHaveCount(1);
  expect(await page.locator('#dailyTransactionsBody').innerText()).toBe(beforeTable);
  expect(await page.evaluate(() => window.didTriggerQuotaFailure())).toBe(true);
  expect(dailyWriteRequests).toBe(writesBeforeSave);

  const afterStorage = await page.evaluate(() => Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index);
      return [key, localStorage.getItem(key)];
    }),
  ));
  expect(afterStorage).toEqual(beforeStorage);
  expect(JSON.parse(afterStorage.gomrok_daily_transactions)).toEqual([existingPayout]);
  expect(JSON.parse(afterStorage.gomrok_audit_events)).toEqual(priorAudit);
  expect(JSON.parse(afterStorage.gomrok_daily_transactions).some((row) =>
    row.description === rejectedPayoutDescription)).toBe(false);

  const downloadPromise = page.waitForEvent('download');
  await errorToast.getByRole('button', { name: 'دریافت پشتیبان', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^gomrok-before-storage-retry-.*\.json$/);
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(backup.format).toBe(BACKUP_FORMAT);
  expect(backup.version).toBe(1);
  expect(() => validateAccountingData(backup.data)).not.toThrow();
  expect(backup.data.dailyTransactions).toHaveLength(1);
  expect(backup.data.dailyTransactions[0]).toMatchObject({
    id: existingPayout.id,
    transaction_type: 'partner_settlement',
    partner_id: partnerId,
    amount: existingPayout.amount,
    transaction_date: existingPayout.transaction_date,
    description: existingPayout.description,
  });
  expect(backup.data.dailyTransactions.some((row) => row.description === rejectedPayoutDescription)).toBe(false);
  expect(backup.data.localAuditEvents).toEqual(priorAudit);
  expect(backup.pendingDeletes.pendingDailyTransactionDeletes).toEqual([]);
  expect(beforePartnerBalance).toContain('3,680');
});
