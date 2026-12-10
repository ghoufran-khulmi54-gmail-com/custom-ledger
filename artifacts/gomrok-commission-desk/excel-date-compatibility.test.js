import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from '@e965/xlsx';
import { createExcelService } from './excel-service.js';
import { computeVehicleValues } from './vehicle-domain.js';
import { DEFAULT_PARTNERS, formatReportDate, parseReportDate, reportDateToISO } from './partner-domain.js';
import { formatShamsiDate } from './shamsi-calendar-domain.js';

const DATE_CASES = [
  { iso: '2025-03-20', shamsi: '1403/12/30' },
  { iso: '2025-03-21', shamsi: '1404/01/01' },
  { iso: '2021-03-20', shamsi: '1399/12/30' },
  { iso: '2021-03-21', shamsi: '1400/01/01' },
  { iso: '2024-02-29', shamsi: '1402/12/10' },
  { iso: '2025-12-31', shamsi: '1404/10/10' },
];

const rawDateFor = (index) => index % 2 === 0 ? DATE_CASES[index].iso : DATE_CASES[index].shamsi;
const DATE_HEADERS = new Set([
  'تاریخ', 'تاریخ حواله', 'تاریخ حواله شد', 'remittance_date',
  'تاریخ پیش‌ورودی', 'تاریخ پیش ورودی', 'پیش ورودی', 'pre_entry', 'pre_entry_date',
  'تاریخ سرحد', 'border_date', 'تاریخ ورود به گمرک', 'ورود گمرک', 'customs_entry_date',
  'تاریخ ترخیص', 'clearance_date', 'تاریخ فاکتور', 'invoice_date', 'سررسید', 'due_date',
  'transaction_date',
]);
const DAY_MS = 86_400_000;

function makeWorkbook(sheets) {
  const workbook = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), name);
  }
  return XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' });
}

function sheetRows(buffer, name) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  return XLSX.utils.sheet_to_json(workbook.Sheets[name], { defval: '' });
}

function makeSourceSheets() {
  const remittances = DATE_CASES.map((_, index) => ({
    'شناسه حواله': `remittance-${index}`,
    'شماره حواله': `R-${index}`,
    'تاریخ حواله': rawDateFor(index),
    'مجموع حواله': 100,
  }));
  const vehicles = DATE_CASES.map((_, index) => ({
    'شماره موتر (پلاک)': `TRUCK-${index}`,
    'اسم مشتری': `Customer ${index}`,
    'تاریخ پیش‌ورودی': rawDateFor(index),
    'تاریخ سرحد': rawDateFor((index + 1) % DATE_CASES.length),
    'تاریخ ورود به گمرک': rawDateFor((index + 2) % DATE_CASES.length),
    'تاریخ ترخیص': rawDateFor((index + 3) % DATE_CASES.length),
    'شماره حواله': `R-${index}`,
    'تاریخ حواله': rawDateFor(index),
    'کمیسیون موتر': 100,
  }));
  const invoices = DATE_CASES.map((_, index) => ({
    'شماره فاکتور': `INV-${index}`,
    'نام مشتری': `Customer ${index}`,
    'تاریخ فاکتور': rawDateFor(index),
    'سررسید': rawDateFor(index),
    'مبلغ فاکتور': 100,
  }));
  const personal = DATE_CASES.map((_, index) => ({
    'کد نوع': 'income',
    'تاریخ': rawDateFor(index),
    'شرح': `personal-${index}`,
    'مبلغ': 1,
  }));
  const saraf = DATE_CASES.map((_, index) => ({
    'کد نوع': 'advance',
    'نوع تراکنش': 'پیش‌پرداخت صراف',
    'تاریخ': rawDateFor(index),
    'شرح': `saraf-${index}`,
    'مبلغ': 1,
  }));
  const daily = DATE_CASES.map((_, index) => ({
    'کد نوع': 'expense',
    'نوع تراکنش': 'مصرف',
    'کد دسته‌بندی': 'other_expense',
    'تاریخ': rawDateFor(index),
    'شرح': `daily-${index}`,
    'مبلغ': 1,
  }));

  return {
    'حواله‌ها': remittances,
    'موترها': vehicles,
    'فاکتورهای مشتریان': invoices,
    'حساب شخصی غفران': personal,
    'حساب صراف': saraf,
    'دفتر روزانه': daily,
  };
}

function makeSourceWorkbook() {
  return makeWorkbook(makeSourceSheets());
}

function excelSerialForISO(iso, date1904) {
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31);
  let serial = (Date.parse(`${iso}T00:00:00.000Z`) - epoch) / DAY_MS;
  if (!date1904 && iso >= '1900-03-01') serial += 1;
  return serial;
}

function makeExcelDateWorkbook(date1904) {
  const workbook = XLSX.read(makeSourceWorkbook(), { type: 'buffer', cellDates: false });
  workbook.Workbook.WBProps.date1904 = date1904;
  let nativeDateCells = 0;
  let numericSerialCells = 0;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet['!ref']) continue;
    const range = XLSX.utils.decode_range(sheet['!ref']);
    const headers = Array.from({ length: range.e.c - range.s.c + 1 }, (_, offset) => {
      const cell = sheet[XLSX.utils.encode_cell({ r: range.s.r, c: range.s.c + offset })];
      return String(cell?.v ?? '').trim();
    });

    for (let row = range.s.r + 1; row <= range.e.r; row += 1) {
      for (let offset = 0; offset < headers.length; offset += 1) {
        const header = headers[offset];
        if (!DATE_HEADERS.has(header.toLowerCase())) continue;
        const column = range.s.c + offset;
        const address = XLSX.utils.encode_cell({ r: row, c: column });
        const sourceCell = sheet[address];
        const iso = reportDateToISO(parseReportDate(sourceCell?.v));
        if (!iso) continue;

        const asDateCell = (row + column) % 2 === 0;
        if (asDateCell) {
          sheet[address] = { t: 'd', v: new Date(`${iso}T00:00:00.000Z`), z: 'm/d/yy' };
          nativeDateCells += 1;
        } else {
          sheet[address] = { t: 'n', v: excelSerialForISO(iso, date1904), z: 'm/d/yy' };
          numericSerialCells += 1;
        }
      }
    }
  }

  return {
    buffer: XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer', cellDates: true }),
    nativeDateCells,
    numericSerialCells,
  };
}

function makeState() {
  return {
    records: [],
    remittances: [],
    partners: DEFAULT_PARTNERS.map((partner) => ({ ...partner })),
    partnerTransactions: [],
    sarafTransactions: [],
    dailyTransactions: [],
    customerInvoices: [],
  };
}

function createService(state, createLocalId) {
  const getRemittanceById = (id) => state.remittances.find((item) => String(item.id) === String(id)) || null;
  const getVehicleById = (id) => state.records.find((item) => String(item.id) === String(id)) || null;
  const getDailyLedgerExcelData = () => ({
    transactions: state.dailyTransactions.map((item) => ({
      ...item,
      typeLabel: item.transaction_type === 'income' ? 'درآمد' : 'مصرف',
      categoryLabel: item.category === 'other_expense' ? 'مصارف دیگر' : '',
      partnerName: '',
      vehicleLabel: getVehicleById(item.vehicle_id)?.plate_number || '',
      vehicleAllocations: item.transaction_type === 'partner_settlement'
        ? (Array.isArray(item.vehicle_allocations) && item.vehicle_allocations.length
          ? item.vehicle_allocations
          : item.vehicle_id ? [{ vehicle_id: item.vehicle_id, amount: item.amount }] : [])
          .map((allocation) => ({
            vehicleLabel: getVehicleById(allocation.vehicle_id ?? allocation.vehicleId)?.plate_number || 'موتر نامشخص',
            amount: allocation.amount,
          }))
        : [],
      fundingRemittanceLabel: '',
    })),
    partnerBalances: [],
    periodReports: [],
    remittanceCashPeriodReports: [],
  });

  return createExcelService({
    state,
    createLocalId,
    computeRecordValues: (row) => computeVehicleValues(row, getRemittanceById(row.remittance_id)),
    getRemittanceById,
    refreshRemittanceTotals: () => {},
    saveAllData: () => {},
    render: () => {},
    showToast: () => {},
    syncWithSupabase: () => {},
    getPartnerExcelData: () => ({ rows: [], transactions: state.partnerTransactions }),
    getSarafExcelData: () => state.sarafTransactions.map((item) => ({
      'شناسه تراکنش': item.id,
      'کد نوع': item.transaction_type,
      'نوع تراکنش': item.transaction_type === 'advance' ? 'پیش‌پرداخت صراف' : 'تسویه از حواله',
      'مبلغ': item.amount,
      'تاریخ': item.transaction_date,
      'شماره موتر': '',
      'شناسه موتر': '',
      'شماره حواله': '',
      'شناسه حواله': '',
      'شرح': item.description || '',
    })),
    getDailyLedgerExcelData,
    getCustomerInvoiceExcelData: () => state.customerInvoices.map((item) => ({
      'شناسه فاکتور': item.id,
      'شماره فاکتور': item.invoice_number,
      'نام مشتری': item.customer_name,
      'شناسه موتر': item.vehicle_id || '',
      'شماره موتر': '',
      'تاریخ فاکتور': item.invoice_date,
      'سررسید': item.due_date || '',
      'مبلغ فاکتور': item.amount,
      'پرداخت‌شده': 0,
      'مانده': item.amount,
      'شرح': item.description || '',
    })),
    ensurePermission: () => true,
    recordAudit: () => {},
    storageKeys: {},
  });
}

function configureGlobals(t, xlsxApi) {
  const keys = ['window', 'FileReader', 'confirm'];
  const original = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  globalThis.window = { XLSX: xlsxApi };
  globalThis.confirm = () => true;
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
}

async function importBuffer(state, buffer, nextId) {
  let reading;
  globalThis.FileReader = class {
    readAsArrayBuffer() {
      const bytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
      reading = this.onload({ target: { result: bytes } });
    }
  };
  await createService(state, nextId).handleExcelImport({ target: { files: [{ size: buffer.byteLength }] } });
  await reading;
}

function assertDatesMatchCalendarDay(raw, expectedISO) {
  assert.equal(reportDateToISO(parseReportDate(raw)), expectedISO, `${raw} resolves to the expected ISO day`);
  assert.equal(
    formatReportDate(raw),
    formatReportDate(expectedISO),
    `${raw} has the same Shamsi report label as ${expectedISO}`,
  );
  assert.equal(
    formatShamsiDate(reportDateToISO(parseReportDate(raw))),
    formatShamsiDate(expectedISO),
    `${raw} displays the same Shamsi calendar day`,
  );
}

function createXlsxApi() {
  let exportedBuffer = null;
  return {
    api: {
      utils: XLSX.utils,
      read: (...args) => XLSX.read(...args),
      write: (...args) => XLSX.write(...args),
      writeFile: (workbook) => {
        exportedBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' });
      },
    },
    getExportedBuffer: () => exportedBuffer,
  };
}

function assertImportedDates(state, { nativeExcelDates = false } = {}) {
  for (const [index, entry] of DATE_CASES.entries()) {
    const raw = rawDateFor(index);
    const iso = entry.iso;
    const storedDate = (dateIndex) => nativeExcelDates
      ? DATE_CASES[dateIndex % DATE_CASES.length].iso
      : rawDateFor(dateIndex % DATE_CASES.length);
    const vehicle = state.records.find((row) => row.plate_number === `TRUCK-${index}`);
    const remittance = state.remittances.find((row) => row.remittance_number === `R-${index}`);
    const invoice = state.customerInvoices.find((row) => row.invoice_number === `INV-${index}`);
    const personal = state.partnerTransactions.find((row) => row.description === `personal-${index}`);
    const saraf = state.sarafTransactions.find((row) => row.description === `saraf-${index}`);
    const daily = state.dailyTransactions.find((row) => row.description === `daily-${index}`);

    assert.ok(vehicle, `vehicle ${index} is imported`);
    assert.equal(vehicle.pre_entry_date, storedDate(index), `vehicle ${index} keeps the correct date`);
    assert.equal(vehicle.border_date, storedDate(index + 1));
    assert.equal(vehicle.customs_entry_date, storedDate(index + 2));
    assert.equal(vehicle.clearance_date, storedDate(index + 3));
    assert.ok(remittance, `remittance ${index} is imported`);
    assert.equal(remittance.remittance_date, storedDate(index), `remittance ${index} keeps the correct date`);
    assert.ok(invoice, `invoice ${index} is imported`);
    assert.equal(invoice.invoice_date, iso);
    assert.equal(invoice.due_date, iso);
    assert.equal(personal?.transaction_date, iso);
    assert.equal(saraf?.transaction_date, iso);
    assert.equal(daily?.transaction_date, iso);

    for (const [value, expectedISO] of [
      [vehicle.pre_entry_date, iso],
      [vehicle.border_date, DATE_CASES[(index + 1) % DATE_CASES.length].iso],
      [vehicle.customs_entry_date, DATE_CASES[(index + 2) % DATE_CASES.length].iso],
      [vehicle.clearance_date, DATE_CASES[(index + 3) % DATE_CASES.length].iso],
      [remittance.remittance_date, iso],
      [invoice.invoice_date, iso],
      [invoice.due_date, iso],
      [personal?.transaction_date, iso],
      [saraf?.transaction_date, iso],
      [daily?.transaction_date, iso],
    ]) {
      assertDatesMatchCalendarDay(value, expectedISO);
    }
  }
}

function assertNativeDateWorkbookExport(buffer) {
  const vehicles = sheetRows(buffer, 'موترها');
  const remittances = sheetRows(buffer, 'حواله‌ها');
  const invoices = sheetRows(buffer, 'فاکتورهای مشتریان');
  const personal = sheetRows(buffer, 'حساب شخصی غفران');
  const saraf = sheetRows(buffer, 'حساب صراف');
  const daily = sheetRows(buffer, 'دفتر روزانه');

  for (const [index, entry] of DATE_CASES.entries()) {
    const vehicle = vehicles.find((row) => row['شماره موتر (پلاک)'] === `TRUCK-${index}`);
    const remittance = remittances.find((row) => row['شماره حواله'] === `R-${index}`);
    const invoice = invoices.find((row) => row['شماره فاکتور'] === `INV-${index}`);
    const personalRow = personal.find((row) => row['شرح'] === `personal-${index}`);
    const sarafRow = saraf.find((row) => row['شرح'] === `saraf-${index}`);
    const dailyRow = daily.find((row) => row['شرح'] === `daily-${index}`);

    assert.equal(vehicle['تاریخ پیش‌ورودی'], entry.iso);
    assert.equal(vehicle['تاریخ سرحد'], DATE_CASES[(index + 1) % DATE_CASES.length].iso);
    assert.equal(vehicle['تاریخ ورود به گمرک'], DATE_CASES[(index + 2) % DATE_CASES.length].iso);
    assert.equal(vehicle['تاریخ ترخیص'], DATE_CASES[(index + 3) % DATE_CASES.length].iso);
    assert.equal(remittance['تاریخ حواله'], entry.iso);
    assert.equal(invoice['تاریخ فاکتور'], entry.iso);
    assert.equal(invoice['سررسید'], entry.iso);
    assert.equal(personalRow['تاریخ'], entry.iso);
    assert.equal(sarafRow['تاریخ'], entry.iso);
    assert.equal(dailyRow['تاریخ'], entry.iso);

    for (const [value, expectedISO] of [
      [vehicle['تاریخ پیش‌ورودی'], entry.iso],
      [vehicle['تاریخ سرحد'], DATE_CASES[(index + 1) % DATE_CASES.length].iso],
      [vehicle['تاریخ ورود به گمرک'], DATE_CASES[(index + 2) % DATE_CASES.length].iso],
      [vehicle['تاریخ ترخیص'], DATE_CASES[(index + 3) % DATE_CASES.length].iso],
      [remittance['تاریخ حواله'], entry.iso],
      [invoice['تاریخ فاکتور'], entry.iso],
      [invoice['سررسید'], entry.iso],
      [personalRow['تاریخ'], entry.iso],
      [sarafRow['تاریخ'], entry.iso],
      [dailyRow['تاریخ'], entry.iso],
    ]) {
      assertDatesMatchCalendarDay(value, expectedISO);
    }
  }
}

test('legacy ISO and Shamsi dates keep their calendar day through Excel import, export, and report display', async (t) => {
  const xlsx = createXlsxApi();
  configureGlobals(t, xlsx.api);
  let id = 0;
  const nextId = () => `70000000-0000-4000-8000-${String(++id).padStart(12, '0')}`;
  const firstState = makeState();

  await importBuffer(firstState, makeSourceWorkbook(), nextId);
  assertImportedDates(firstState);

  await createService(firstState, nextId).handleExcelExport();
  const exported = xlsx.getExportedBuffer();
  assert.ok(exported, 'the Excel service produces a real workbook');

  const vehicles = sheetRows(exported, 'موترها');
  const remittances = sheetRows(exported, 'حواله‌ها');
  const invoices = sheetRows(exported, 'فاکتورهای مشتریان');
  const personal = sheetRows(exported, 'حساب شخصی غفران');
  const saraf = sheetRows(exported, 'حساب صراف');
  const daily = sheetRows(exported, 'دفتر روزانه');

  for (const [index, entry] of DATE_CASES.entries()) {
    const raw = rawDateFor(index);
    const vehicle = vehicles.find((row) => row['شماره موتر (پلاک)'] === `TRUCK-${index}`);
    const remittance = remittances.find((row) => row['شماره حواله'] === `R-${index}`);
    const invoice = invoices.find((row) => row['شماره فاکتور'] === `INV-${index}`);
    const personalRow = personal.find((row) => row['شرح'] === `personal-${index}`);
    const sarafRow = saraf.find((row) => row['شرح'] === `saraf-${index}`);
    const dailyRow = daily.find((row) => row['شرح'] === `daily-${index}`);

    assert.equal(vehicle['تاریخ پیش‌ورودی'], raw);
    assert.equal(vehicle['تاریخ سرحد'], rawDateFor((index + 1) % DATE_CASES.length));
    assert.equal(vehicle['تاریخ ورود به گمرک'], rawDateFor((index + 2) % DATE_CASES.length));
    assert.equal(vehicle['تاریخ ترخیص'], rawDateFor((index + 3) % DATE_CASES.length));
    assert.equal(remittance['تاریخ حواله'], raw);
    assert.equal(invoice['تاریخ فاکتور'], entry.iso);
    assert.equal(invoice['سررسید'], entry.iso);
    assert.equal(personalRow['تاریخ'], entry.iso);
    assert.equal(sarafRow['تاریخ'], entry.iso);
    assert.equal(dailyRow['تاریخ'], entry.iso);

    for (const [value, expectedISO] of [
      [vehicle['تاریخ پیش‌ورودی'], entry.iso],
      [vehicle['تاریخ سرحد'], DATE_CASES[(index + 1) % DATE_CASES.length].iso],
      [vehicle['تاریخ ورود به گمرک'], DATE_CASES[(index + 2) % DATE_CASES.length].iso],
      [vehicle['تاریخ ترخیص'], DATE_CASES[(index + 3) % DATE_CASES.length].iso],
      [remittance['تاریخ حواله'], entry.iso],
      [invoice['تاریخ فاکتور'], entry.iso],
      [invoice['سررسید'], entry.iso],
      [personalRow['تاریخ'], entry.iso],
      [sarafRow['تاریخ'], entry.iso],
      [dailyRow['تاریخ'], entry.iso],
    ]) {
      assertDatesMatchCalendarDay(value, expectedISO);
    }
  }

  const secondState = makeState();
  await importBuffer(secondState, exported, nextId);
  assertImportedDates(secondState);
});

test('native Excel date cells and serials keep the date across time zones and Excel date systems', async (t) => {
  const xlsx = createXlsxApi();
  configureGlobals(t, xlsx.api);
  const originalTimezone = process.env.TZ;
  t.after(() => {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  });
  let id = 0;
  const nextId = () => `71000000-0000-4000-8000-${String(++id).padStart(12, '0')}`;

  for (const date1904 of [false, true]) {
    const { buffer, nativeDateCells, numericSerialCells } = makeExcelDateWorkbook(date1904);
    assert.ok(nativeDateCells > 0, 'the fixture includes JS date cells');
    assert.ok(numericSerialCells > 0, 'the fixture includes formatted Excel serials');
    const source = XLSX.read(buffer, { type: 'buffer', cellDates: false });
    assert.equal(Boolean(source.Workbook?.WBProps?.date1904), date1904);

    for (const timezone of ['UTC', 'America/Los_Angeles', 'Asia/Kabul', 'Pacific/Kiritimati']) {
      process.env.TZ = timezone;
      const state = makeState();
      await importBuffer(state, buffer, nextId);
      assertImportedDates(state, { nativeExcelDates: true });

      await createService(state, nextId).handleExcelExport();
      assertNativeDateWorkbookExport(xlsx.getExportedBuffer());
    }
  }
});

test('partner settlement exports show each vehicle allocation while listing the payout total once', async (t) => {
  const xlsx = createXlsxApi();
  configureGlobals(t, xlsx.api);
  const state = makeState();
  state.records = [
    { id: 'vehicle-one', plate_number: 'TRUCK-ONE' },
    { id: 'vehicle-two', plate_number: 'TRUCK-TWO' },
  ];
  state.dailyTransactions = [
    {
      id: 'single-payout',
      transaction_type: 'partner_settlement',
      partner_id: 'partner-one',
      vehicle_id: 'vehicle-one',
      amount: 120,
      transaction_date: '2025-03-21',
    },
    {
      id: 'multi-payout',
      transaction_type: 'partner_settlement',
      partner_id: 'partner-one',
      vehicle_id: null,
      amount: 300,
      vehicle_allocations: [
        { vehicle_id: 'vehicle-one', amount: 125 },
        { vehicle_id: 'vehicle-two', amount: 175 },
      ],
      transaction_date: '2025-03-21',
    },
  ];

  await createService(state, () => 'unused').handleExcelExport();
  const daily = sheetRows(xlsx.getExportedBuffer(), 'دفتر روزانه');

  assert.equal(daily.length, 2, 'one row is exported for each payout');
  assert.equal(daily[0]['موتر و مبلغ تخصیص‌یافته'], 'TRUCK-ONE: 120 افغانی');
  assert.equal(daily[1]['موتر و مبلغ تخصیص‌یافته'], 'TRUCK-ONE: 125 افغانی، TRUCK-TWO: 175 افغانی');
  assert.deepEqual(daily.map((row) => row['مبلغ']), [120, 300], 'the payout total stays in one amount cell per payout');
  assert.equal(daily.reduce((sum, row) => sum + Number(row['مبلغ']), 0), 420, 'allocated amounts are not added as payout rows');
});

test('re-importing a vehicle with an equivalent ISO or Shamsi date updates instead of duplicating it', async (t) => {
  const xlsx = createXlsxApi();
  configureGlobals(t, xlsx.api);
  let id = 0;
  const nextId = () => `71000000-0000-4000-8000-${String(++id).padStart(12, '0')}`;
  const state = makeState();
  const importVehicle = (date, commission) => makeWorkbook({
    'موترها': [{
      'شماره موتر (پلاک)': 'TRUCK-DATE-FORMAT',
      'اسم مشتری': 'Date Format Customer',
      'تاریخ پیش‌ورودی': date,
      'کمیسیون موتر': commission,
    }],
  });

  await importBuffer(state, importVehicle('2025-03-21', 100), nextId);
  const originalId = state.records[0]?.id;
  await importBuffer(state, importVehicle('۱۴۰۴/۰۱/۰۱', 250), nextId);

  assert.equal(state.records.length, 1, 'changing only the date format does not create a second vehicle');
  assert.equal(state.records[0].id, originalId, 'the existing vehicle identity is retained');
  assert.equal(state.records[0].pre_entry_date, '2025-03-21', 'the stored date text is not rewritten');
  assert.equal(state.records[0].truck_commission, 250, 'other imported vehicle fields still update');
});
