import test from 'node:test';
import assert from 'node:assert/strict';
import { createExcelService } from './excel-service.js';
import { createCustomerService } from './customer-service.js';
import { createAdminService } from './admin-service.js';
import { createAccountingBackup } from './backup-domain.js';
import { DEFAULT_PARTNERS } from './partner-domain.js';
import { computeVehicleValues } from './vehicle-domain.js';

const invoice = { id: 'legacy-invoice', invoice_number: 'RECOVERY-1', customer_name: 'Fixture',
  amount: 500, invoice_date: '2026-10-30', due_date: null, vehicle_id: null };
const receipt = { id: 'legacy-receipt', transaction_type: 'customer_payment', category: 'customer_payment',
  customer_invoice_id: invoice.id, partner_id: null, amount: 250, transaction_date: '2026-10-30', description: '' };
function empty() {
  return { records: [], remittances: [], partners: DEFAULT_PARTNERS.map((row) => ({ ...row })),
    partnerTransactions: [], sarafTransactions: [], dailyTransactions: [], customerInvoices: [],
    localAuditEvents: [], restoreInProgress: false, user: { id: 'fixture', app_metadata: { authorized: true, role: 'admin' } } };
}
function globals(t, replacements) {
  const original = Object.fromEntries(Object.keys(replacements).map((key) => [key, globalThis[key]]));
  Object.assign(globalThis, replacements);
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
}
function memoryStorage() {
  const rows = new Map();
  return { rows, getItem: (key) => rows.get(key) ?? null, setItem: (key, value) => rows.set(key, value),
    removeItem: (key) => rows.delete(key) };
}

test('legacy vehicle fields and invoice/receipt Excel sheets round-trip without losing links or duplicating rows', async (t) => {
  let workbook;
  let reading;
  const utils = {
    json_to_sheet: (rows) => rows || [],
    book_new: () => ({ Sheets: {}, SheetNames: [] }),
    book_append_sheet: (book, sheet, name) => { book.Sheets[name] = sheet; book.SheetNames.push(name); },
    sheet_to_json: (sheet, options) => {
      if (!sheet.length) return [];
      const keys = Object.keys(sheet[0]);
      if (options.header === 1) return [keys, ...sheet.map((row) => keys.map((key) => String(row[key] ?? '')))];
      return sheet.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value ?? '')])));
    },
  };
  globals(t, { window: { XLSX: { utils, read: () => workbook, writeFile: (book) => { workbook = book; } } },
    localStorage: memoryStorage(), confirm: () => true,
    FileReader: class { readAsArrayBuffer() { reading = this.onload({ target: { result: new ArrayBuffer(1) } }); } } });
  const remittance = { id: 'legacy-remittance', remittance_number: 'ROUNDTRIP-1', remittance_date: '2026-10-30', total_amount: 1400 };
  const vehicle = computeVehicleValues({
    id: 'legacy-vehicle', plate_number: 'TEST-ROUNDTRIP', container_number: 'CNT-001', customer_name: 'Fixture',
    pre_entry_date: '1405/08/01', border_date: '1405/08/02', customs_entry_date: '1405/08/03',
    clearance_date: '1405/08/04', remittance_id: remittance.id,
    truck_commission: 1000, license_fee: 200, driver_balance: 150, loading_cost: 50,
    border_expense: 250, staff_expense: 100, unloading_expense: 50, notes: 'Legacy fields preserved',
  }, remittance);
  const source = { ...empty(), records: [vehicle], remittances: [remittance],
    customerInvoices: [{ ...invoice, vehicle_id: vehicle.id }], dailyTransactions: [receipt] };
  const errors = [];
  const serviceFor = (state) => createExcelService({
    state, createLocalId: () => crypto.randomUUID(),
    computeRecordValues: (row) => computeVehicleValues(row, state.remittances.find((item) => item.id === row.remittance_id)),
    getRemittanceById: (id) => state.remittances.find((item) => item.id === id) || null,
    refreshRemittanceTotals: () => {}, saveAllData: () => {},
    render: () => {}, showToast: (message, kind) => { if (kind === 'error') errors.push(message); },
    syncWithSupabase: () => {}, ensurePermission: () => true,
    getPartnerExcelData: () => ({ rows: [], transactions: [] }), getSarafExcelData: () => [],
    getDailyLedgerExcelData: () => ({ transactions: state.dailyTransactions, partnerBalances: [], periodReports: [] }),
    getCustomerInvoiceExcelData: createCustomerService({ state }).getCustomerInvoiceExcelData,
  });
  await serviceFor(source).handleExcelExport();
  assert.ok(workbook.SheetNames.includes('فاکتورهای مشتریان'));
  assert.ok(workbook.SheetNames.includes('گزارش دفتر روزانه'));
  const target = empty();
  const importer = serviceFor(target);
  for (let pass = 0; pass < 2; pass += 1) {
    importer.handleExcelImport({ target: { files: [{ size: 1 }] } });
    await reading;
    assert.equal(target.customerInvoices.length, 1);
    assert.equal(target.dailyTransactions.length, 1);
    assert.equal(target.dailyTransactions[0].customer_invoice_id, target.customerInvoices[0].id);
    assert.equal(target.dailyTransactions[0].amount, 250);
    assert.equal(target.records.length, 1);
    assert.equal(target.remittances.length, 1);
    assert.equal(target.records[0].remittance_id, target.remittances[0].id);
    assert.equal(target.customerInvoices[0].vehicle_id, target.records[0].id);
    for (const key of ['plate_number', 'container_number', 'customer_name', 'pre_entry_date',
      'border_date', 'customs_entry_date', 'clearance_date', 'truck_commission', 'license_fee',
      'driver_balance', 'loading_cost', 'border_expense', 'staff_expense', 'unloading_expense',
      'remittance', 'total_expenses', 'net_profit', 'notes']) {
      assert.equal(target.records[0][key], vehicle[key], `Vehicle field ${key} survives pass ${pass + 1}`);
    }
  }
  assert.deepEqual(errors, []);
});

function fakeDocument() {
  const elements = new Map();
  const appended = [];
  const node = () => ({ value: '', hidden: false, textContent: '', innerHTML: '', handlers: {}, classes: new Set(),
    classList: { add(name) { this.owner.classes.add(name); }, owner: null },
    addEventListener(name, handler) { this.handlers[name] = handler; }, focus() { this.focused = true; },
    setAttribute() {}, querySelector: () => null, after() {}, click() { this.clickCount = (this.clickCount || 0) + 1; }, remove() {} });
  const createNode = () => {
    const created = node();
    created.classList.owner = created;
    return created;
  };
  return { elements, appended, body: { append(element) { appended.push(element); } }, querySelectorAll: () => [], createElement: createNode,
    getElementById(id) { if (!elements.has(id)) elements.set(id, createNode()); return elements.get(id); } };
}

for (const failing of [false, true]) {
  test(`JSON recovery handler ${failing ? 'rolls back memory and storage on a write failure' : 'restores parents and receipts before requesting sync'}`, async (t) => {
    const storage = memoryStorage();
    const document = fakeDocument();
    globals(t, {
      document,
      localStorage: storage,
      confirm: () => true,
      URL: { createObjectURL: () => 'blob:restore-fixture', revokeObjectURL: () => {} },
      setTimeout: () => 1,
    });
    const target = empty();
    const oldInvoices = target.customerInvoices;
    const backup = createAccountingBackup({ ...empty(), customerInvoices: [invoice], dailyTransactions: [receipt] });
    storage.setItem('fixture-invoices', 'original-value');
    let syncs = 0;
    const service = createAdminService({
      state: target, storageKeys: { INVOICES: 'fixture-invoices' }, ensurePermission: () => true,
      render: () => {}, recomputeRecords: () => {}, showToast: () => {},
      escapeHtml: (value) => String(value ?? ''),
      syncWithSupabase: () => { assert.equal(target.restoreInProgress, false); syncs += 1; },
      saveAllData: () => {
        storage.setItem('fixture-invoices', JSON.stringify(target.customerInvoices));
        if (failing) throw new Error('Simulated storage quota failure');
      },
    });
    service.load();
    service.setup();
    await document.getElementById('backupFileInput').handlers.change({
      target: { value: 'backup.json', files: [{ size: 100, text: async () => JSON.stringify(backup) }] },
    });
    await document.getElementById('backupRestoreConfirm').handlers.click();
    if (failing) {
      assert.equal(target.customerInvoices, oldInvoices);
      assert.equal(storage.getItem('fixture-invoices'), 'original-value');
      assert.equal(target.dailyTransactions.length, 0);
      assert.equal(syncs, 0);
    } else {
      assert.equal(target.customerInvoices[0].amount, 500);
      assert.equal(target.dailyTransactions[0].amount, 250);
      assert.equal(syncs, 1);
    }
    assert.equal(target.restoreInProgress, false);
  });
}

for (const failing of [false, true]) {
  test(`computer backup recovery ${failing ? 'rolls back the delete queues if storage fails' : 'cancels queued phone deletions only after confirmation'}`, async (t) => {
    const storage = memoryStorage();
    const document = fakeDocument();
    globals(t, {
      document,
      localStorage: storage,
      confirm: () => true,
      URL: { createObjectURL: () => 'blob:phone-recovery', revokeObjectURL: () => {} },
      setTimeout: () => 1,
    });
    const target = empty();
    target.pendingCustomerInvoiceDeletes = [invoice.id];
    target.pendingDailyTransactionDeletes = [receipt.id];
    storage.setItem('fixture-invoice-deletes', 'before-invoice-delete');
    storage.setItem('fixture-daily-deletes', 'before-daily-delete');
    let syncs = 0;
    const service = createAdminService({
      state: target,
      storageKeys: { INVOICES: 'fixture-invoices', INVOICE_DELETES: 'fixture-invoice-deletes',
        DAILY_DELETES: 'fixture-daily-deletes' },
      ensurePermission: () => true,
      render: () => {},
      recomputeRecords: () => {},
      showToast: () => {},
      escapeHtml: (value) => String(value ?? ''),
      syncWithSupabase: () => { syncs += 1; },
      saveAllData: () => {
        storage.setItem('fixture-invoices', JSON.stringify(target.customerInvoices));
        storage.setItem('fixture-invoice-deletes', JSON.stringify(target.pendingCustomerInvoiceDeletes));
        storage.setItem('fixture-daily-deletes', JSON.stringify(target.pendingDailyTransactionDeletes));
        if (failing) throw new Error('Simulated storage quota failure');
      },
    });
    service.load();
    service.setup();
    document.getElementById('backupRestorePendingDeletes').checked = true;
    const backup = createAccountingBackup({ ...empty(), customerInvoices: [invoice], dailyTransactions: [receipt] });
    await document.getElementById('backupFileInput').handlers.change({
      target: { value: 'computer-backup.json', files: [{ size: 100, text: async () => JSON.stringify(backup) }] },
    });

    assert.deepEqual(target.pendingCustomerInvoiceDeletes, [invoice.id]);
    assert.deepEqual(target.pendingDailyTransactionDeletes, [receipt.id]);
    assert.equal(document.getElementById('backupRestoreConfirm').hidden, false);
    assert.match(document.getElementById('backupStatusText').textContent, /هیچ ردیفی از سرور حذف نخواهد شد/);

    await document.getElementById('backupRestoreConfirm').handlers.click();

    if (failing) {
      assert.equal(target.customerInvoices.length, 0);
      assert.equal(target.dailyTransactions.length, 0);
      assert.deepEqual(target.pendingCustomerInvoiceDeletes, [invoice.id]);
      assert.deepEqual(target.pendingDailyTransactionDeletes, [receipt.id]);
      assert.equal(storage.getItem('fixture-invoice-deletes'), 'before-invoice-delete');
      assert.equal(storage.getItem('fixture-daily-deletes'), 'before-daily-delete');
      assert.equal(syncs, 0);
    } else {
      assert.equal(target.customerInvoices[0].id, invoice.id);
      assert.equal(target.dailyTransactions[0].id, receipt.id);
      assert.deepEqual(target.pendingCustomerInvoiceDeletes, []);
      assert.deepEqual(target.pendingDailyTransactionDeletes, []);
      assert.deepEqual(JSON.parse(storage.getItem('fixture-invoice-deletes')), []);
      assert.deepEqual(JSON.parse(storage.getItem('fixture-daily-deletes')), []);
      assert.equal(syncs, 1);
      assert.match(document.getElementById('backupStatusText').textContent, /صف حذف گوشی لغو شد/);
    }
  });
}

test('storage failure recovery action downloads a backup and opens its status panel', async (t) => {
  const document = fakeDocument();
  const revoked = [];
  globals(t, { document, URL: {
    createObjectURL: () => 'blob:storage-recovery',
    revokeObjectURL: (url) => revoked.push(url),
  }, setTimeout: () => 1 });
  const messages = [];
  const service = createAdminService({
    state: empty(), storageKeys: {}, ensurePermission: () => true,
    render: () => {}, recomputeRecords: () => {}, showToast: (message) => messages.push(message),
    escapeHtml: (value) => String(value ?? ''), syncWithSupabase: () => {},
    saveAllData: () => {},
  });

  assert.equal(service.downloadBackupAfterStorageFailure(), true);
  const link = document.appended[0];
  assert.match(link.download, /^gomrok-before-storage-retry-/);
  assert.equal(link.href, 'blob:storage-recovery');
  assert.equal(link.clickCount, 1);
  assert.equal(document.getElementById('backupStatusText').textContent,
    'پشتیبان پیش از تلاش دوباره دانلود شد؛ آن را در محل امن نگه دارید.');
  assert.ok(document.getElementById('settingsModal').classes.has('open'));
  assert.ok(messages.some((message) => message.includes('فضای دستگاه را خالی کنید')));
  assert.deepEqual(revoked, []);
});

test('near-limit storage estimate shows one advisory warning and opens backup settings', async (t) => {
  const document = fakeDocument();
  let usage = 92;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { storage: { estimate: async () => ({ usage, quota: 100 }) } },
  });
  t.after(() => {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else delete globalThis.navigator;
  });
  globals(t, { document });
  const warnings = [];
  const service = createAdminService({
    state: empty(), storageKeys: {}, ensurePermission: () => true,
    render: () => {}, recomputeRecords: () => {}, showToast: (message, type, action) => warnings.push({ message, type, action }),
    escapeHtml: (value) => String(value ?? ''), syncWithSupabase: () => {},
    saveAllData: () => {},
  });

  await service.checkStorageEstimate();
  await service.checkStorageEstimate();
  usage = 80;
  await service.checkStorageEstimate();
  usage = 92;
  await service.checkStorageEstimate();

  assert.equal(warnings.length, 2, 'a later low estimate resets the warning for a future high estimate');
  assert.equal(warnings[0].type, 'info');
  assert.match(warnings[0].message, /92٪/);
  assert.match(warnings[0].message, /تقریبی/);
  assert.equal(warnings[0].action.label, 'رفتن به پشتیبان');
  warnings[0].action.onClick();
  assert.ok(document.getElementById('settingsModal').classes.has('open'));
  assert.match(document.getElementById('backupStatusText').textContent, /فایل پشتیبان را دریافت کنید/);
  assert.equal(document.getElementById('btnBackupExport').focused, true);
  assert.equal(document.appended.length, 0, 'opening backup settings must not download automatically');
});

test('staff storage warning directs them to an administrator without downloading a backup', async (t) => {
  const document = fakeDocument();
  const state = empty();
  state.user = { id: 'staff-fixture', app_metadata: { authorized: true, role: 'staff' } };
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { storage: { estimate: async () => ({ usage: 92, quota: 100 }) } },
  });
  t.after(() => {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else delete globalThis.navigator;
  });
  globals(t, { document });
  const warnings = [];
  const service = createAdminService({
    state, storageKeys: {}, ensurePermission: () => false,
    render: () => {}, recomputeRecords: () => {}, showToast: (message, type, action) => warnings.push({ message, type, action }),
    escapeHtml: (value) => String(value ?? ''), syncWithSupabase: () => {},
    saveAllData: () => {},
  });

  await service.checkStorageEstimate();
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].action.label, 'رفتن به پشتیبان');
  warnings[0].action.onClick();

  assert.ok(document.getElementById('settingsModal').classes.has('open'));
  assert.match(document.getElementById('backupStatusText').textContent, /از مدیر بخواهید.*فایل پشتیبان/);
  assert.equal(document.getElementById('btnBackupExport').focused, undefined);
  assert.equal(document.appended.length, 0, 'the staff warning action must not start a backup download');
});

test('relevant storage changes in another tab refresh the debounced estimate', async (t) => {
  const document = fakeDocument();
  document.hidden = false;
  const documentListeners = {};
  document.addEventListener = (name, handler) => { documentListeners[name] = handler; };
  const windowListeners = {};
  const timers = new Map();
  let nextTimerId = 0;
  let estimates = 0;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { storage: { estimate: async () => { estimates += 1; return { usage: 20, quota: 100 }; } } },
  });
  t.after(() => {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else delete globalThis.navigator;
  });
  globals(t, {
    document,
    window: { addEventListener: (name, handler) => { windowListeners[name] = handler; } },
    setTimeout: (callback) => {
      const id = ++nextTimerId;
      timers.set(id, callback);
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
  });
  const service = createAdminService({
    state: empty(), storageKeys: { RECORDS: 'fixture-records' }, ensurePermission: () => true,
    render: () => {}, recomputeRecords: () => {}, showToast: () => {},
    escapeHtml: (value) => String(value ?? ''), syncWithSupabase: () => {},
    saveAllData: () => {},
  });
  const flushEstimate = async () => {
    const [id, callback] = timers.entries().next().value;
    timers.delete(id);
    callback();
    await Promise.resolve();
    await Promise.resolve();
  };

  service.setup();
  await flushEstimate();
  assert.equal(estimates, 1, 'setup runs the initial estimate');

  windowListeners.storage({ key: 'unrelated-setting' });
  assert.equal(timers.size, 0, 'unrelated storage changes do not trigger checks');
  document.hidden = true;
  windowListeners.storage({ key: 'fixture-records' });
  assert.equal(timers.size, 0, 'background tabs wait until visible before checking');
  document.hidden = false;
  windowListeners.storage({ key: 'fixture-records' });
  windowListeners.storage({ key: 'fixture-records' });
  assert.equal(timers.size, 1, 'relevant changes share one debounced check');
  await flushEstimate();
  assert.equal(estimates, 2, 'a relevant cross-tab change refreshes the estimate');

  document.hidden = true;
  documentListeners.visibilitychange();
  assert.equal(timers.size, 0, 'hidden pages do not refresh until they become visible');
  document.hidden = false;
  documentListeners.visibilitychange();
  await flushEstimate();
  assert.equal(estimates, 3, 'returning to a visible page refreshes the estimate');

  windowListeners.storage({ key: null });
  await flushEstimate();
  assert.equal(estimates, 4, 'clearing storage also refreshes the estimate');
});

test('unavailable or invalid storage estimates do not interrupt app recovery', async (t) => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { storage: { estimate: async () => { throw new Error('estimate unavailable'); } } },
  });
  t.after(() => {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else delete globalThis.navigator;
  });
  const warnings = [];
  const service = createAdminService({
    state: empty(), storageKeys: {}, ensurePermission: () => true,
    render: () => {}, recomputeRecords: () => {}, showToast: (...args) => warnings.push(args),
    escapeHtml: (value) => String(value ?? ''), syncWithSupabase: () => {},
    saveAllData: () => {},
  });

  await assert.doesNotReject(service.checkStorageEstimate());
  assert.deepEqual(warnings, []);
});
