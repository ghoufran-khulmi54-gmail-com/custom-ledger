import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from '@e965/xlsx';
import { createExcelService } from './excel-service.js';
import { DEFAULT_PARTNERS } from './partner-domain.js';
import { calculateRemittanceCashPosition } from './remittance-cash-domain.js';

function makeState() {
  return {
    records: [{
      id: 'vehicle-1',
      plate_number: 'T-1',
      customer_name: 'Test',
      remittance_id: 'r-1',
      remittance: 200,
      truck_commission: 200,
      total_expenses: 0,
      net_profit: 200,
    }],
    remittances: [{
      id: 'r-1',
      remittance_number: 'R-1',
      remittance_date: '2026-11-24',
      total_amount: 200,
    }],
    partners: DEFAULT_PARTNERS.map((partner) => ({ ...partner })),
    partnerTransactions: [],
    sarafTransactions: [],
    dailyTransactions: [],
    customerInvoices: [],
    remittanceReceipts: [{
      id: 'receipt-1',
      remittance_id: 'r-1',
      transaction_date: '2026-11-24',
      amount: 120,
    }],
    localAuditEvents: [],
  };
}

function makeWorkbook(amounts, paymentSource = 'نقد دریافتی حواله', includeNewRemittance = false) {
  const workbook = XLSX.utils.book_new();
  const rows = Array.isArray(amounts) ? amounts : [amounts];
  if (includeNewRemittance) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['شماره حواله', 'تاریخ حواله', 'مجموع حواله'],
      ['R-NEW', '2026-11-24', 25],
    ]), 'حواله‌ها');
  }
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['نوع تراکنش', 'مبلغ', 'تاریخ', 'شریک', 'منبع پرداخت', 'شماره حواله منبع', 'شرح'],
    ...rows.map((amount, index) => [
      'partner_draw', amount, '2026-11-24', DEFAULT_PARTNERS[0].name, paymentSource, 'R-1', `draw test ${index + 1}`,
    ]),
  ]), 'دفتر روزانه');
  return XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' });
}

async function importDraw(t, amounts, includeNewRemittance = false) {
  const state = makeState();
  let saveCount = 0;
  let syncCount = 0;
  let errorMessage = '';
  const original = {
    window: globalThis.window,
    FileReader: globalThis.FileReader,
    confirm: globalThis.confirm,
    consoleError: console.error,
  };
  globalThis.window = { XLSX };
  globalThis.confirm = () => true;
  console.error = () => {};
  const buffer = makeWorkbook(amounts, 'نقد دریافتی حواله', includeNewRemittance);
  let reading;
  globalThis.FileReader = class {
    readAsArrayBuffer() {
      const bytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
      reading = this.onload({ target: { result: bytes } });
    }
  };
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (key === 'consoleError') {
        console.error = value;
        continue;
      }
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });

  const service = createExcelService({
    state,
    createLocalId: (() => {
      let nextId = 0;
      return () => `local-draw-${++nextId}`;
    })(),
    computeRecordValues: () => ({}),
    getRemittanceById: (id) => state.remittances.find((row) => String(row.id) === String(id)) || null,
    getPartnerExcelData: () => ({ rows: [], transactions: [] }),
    getSarafExcelData: () => [],
    getDailyLedgerExcelData: () => ({ partnerBalances: [] }),
    getCustomerInvoiceExcelData: () => [],
    ensurePermission: () => true,
    recordAudit: () => {},
    storageKeys: {},
    refreshRemittanceTotals: () => {},
    saveAllData: () => { saveCount += 1; },
    render: () => {},
    syncWithSupabase: () => { syncCount += 1; },
    showToast: (message, type) => {
      if (type === 'error') errorMessage = message;
    },
  });
  service.handleExcelImport({ target: { files: [{ size: buffer.byteLength }] } });
  await reading;
  return { state, errorMessage, saveCount, syncCount };
}

test('Excel imports remittance-funded partner draws only within actual received cash', async (t) => {
  const rejected = await importDraw(t, 121);
  assert.match(rejected.errorMessage, /از نقد موجود حواله بیشتر است/);
  assert.equal(rejected.state.dailyTransactions.length, 0);
  assert.equal(rejected.saveCount, 0);
  assert.equal(rejected.syncCount, 0);

  const accepted = await importDraw(t, 100);
  assert.equal(accepted.errorMessage, '');
  assert.equal(accepted.state.dailyTransactions.length, 1);
  assert.equal(accepted.state.dailyTransactions[0].transaction_type, 'partner_draw');
  assert.equal(accepted.state.dailyTransactions[0].partner_id, DEFAULT_PARTNERS[0].id);
  assert.equal(accepted.state.dailyTransactions[0].vehicle_id, null);
  assert.equal(accepted.state.dailyTransactions[0].funding_remittance_id, 'r-1');
  assert.equal(calculateRemittanceCashPosition(
    'r-1', 0, accepted.state.dailyTransactions, [], accepted.state.remittanceReceipts,
  ).availableCash, 20);
});

test('Excel rolls back every imported draw when a later daily-ledger row is invalid', async (t) => {
  const result = await importDraw(t, [50, 71], true);
  const original = makeState();

  assert.match(result.errorMessage, /دفتر روزانه، ردیف 3/);
  assert.match(result.errorMessage, /از نقد موجود حواله بیشتر است/);
  for (const key of [
    'records', 'remittances', 'partners', 'partnerTransactions',
    'sarafTransactions', 'dailyTransactions', 'customerInvoices',
    'remittanceReceipts', 'localAuditEvents',
  ]) {
    assert.deepEqual(result.state[key], original[key], `${key} must be rolled back`);
  }
  assert.equal(result.saveCount, 0, 'a rejected workbook is never saved');
  assert.equal(result.syncCount, 0, 'a rejected workbook is never synced');
});

test('Excel imports multiple valid partner draws together', async (t) => {
  const result = await importDraw(t, [50, 30]);

  assert.equal(result.errorMessage, '');
  assert.equal(result.state.dailyTransactions.length, 2);
  assert.deepEqual(result.state.dailyTransactions.map((row) => row.amount), [50, 30]);
  assert.equal(result.saveCount, 1);
  assert.equal(result.syncCount, 1);
  assert.equal(calculateRemittanceCashPosition(
    'r-1', 0, result.state.dailyTransactions, [], result.state.remittanceReceipts,
  ).availableCash, 40);
});
