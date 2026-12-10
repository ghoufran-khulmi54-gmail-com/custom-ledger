import { calculateRemittanceSummary, normalizeRemittanceNumber } from "./remittance-domain.js";
import { calculateRemittanceCashPosition } from './remittance-cash-domain.js';
import { areReportDatesEqual, parseReportDate, reportDateToISO } from "./partner-domain.js";
import { createAccountingBackup, validateAccountingData } from './backup-domain.js';
import { getBorderAdvanceBalance, isBorderAdvanceSettlementAllowed } from './border-advance-domain.js';
let xlsxModulePromise;

function loadExcelLibrary() {
  if (typeof window !== 'undefined' && window.XLSX) {
    return Promise.resolve(window.XLSX);
  }
  if (!xlsxModulePromise) {
    xlsxModulePromise = import('@e965/xlsx')
      .then((XLSX) => {
        if (typeof window !== 'undefined') window.XLSX = XLSX;
        return XLSX;
      })
      .catch((error) => {
        xlsxModulePromise = null;
        throw error;
      });
  }
  return xlsxModulePromise;
}

const EXCEL_DATE_HEADERS = new Set([
  'تاریخ', 'تاریخ حواله', 'تاریخ حواله شد', 'remittance_date',
  'تاریخ پیش‌ورودی', 'تاریخ پیش ورودی', 'پیش ورودی', 'pre_entry', 'pre_entry_date',
  'تاریخ سرحد', 'border_date', 'تاریخ ورود به گمرک', 'ورود گمرک', 'customs_entry_date',
  'تاریخ ترخیص', 'clearance_date', 'تاریخ فاکتور', 'invoice_date', 'سررسید', 'due_date',
  'transaction_date',
]);
const EXCEL_DAY_MS = 86_400_000;

function excelDateCellToISO(value, workbook) {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw new Error('تاریخ سلول اکسل معتبر نیست.');
    return value.toISOString().slice(0, 10);
  }
  if (!Number.isFinite(value)) throw new Error('تاریخ سلول اکسل معتبر نیست.');

  const date1904 = Boolean(workbook?.Workbook?.WBProps?.date1904);
  const serialDay = Math.floor(value);
  if (serialDay < (date1904 ? 0 : 1) || (!date1904 && serialDay === 60)) {
    throw new Error('تاریخ سلول اکسل معتبر نیست.');
  }

  // Excel's 1900 date system includes a nonexistent 1900-02-29 (serial 60).
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31);
  const dayOffset = !date1904 && serialDay > 60 ? serialDay - 1 : serialDay;
  const date = new Date(epoch + dayOffset * EXCEL_DAY_MS);
  if (!Number.isFinite(date.getTime())) throw new Error('تاریخ سلول اکسل معتبر نیست.');
  return date.toISOString().slice(0, 10);
}

function normalizeExcelCell(header, value, workbook) {
  if (!EXCEL_DATE_HEADERS.has(String(header).trim().toLowerCase())) {
    return String(value ?? '').trim();
  }
  if (value == null || value === '') return '';
  if (value instanceof Date || typeof value === 'number') return excelDateCellToISO(value, workbook);
  return String(value).trim();
}

export function createExcelService(dependencies) {
  const {
    state,
    createLocalId,
    computeRecordValues,
    getRemittanceById,
    refreshRemittanceTotals,
    saveLocalRecords,
    saveLocalRemittances,
    render,
    showToast,
    syncWithSupabase,
    getPartnerExcelData,
    getSarafExcelData,
    getDailyLedgerExcelData,
    getDailyCashDrawerExcelData = () => [],
    getCustomerInvoiceExcelData,
    allowEmptyExport = () => false,
    saveLocalSarafData,
    saveLocalDailyData,
    saveLocalCustomerData,
    saveLocalPartnerData,
    ensurePermission = () => true,
    recordAudit = () => {},
    storageKeys = {},
    saveAllData,
  } = dependencies;

// Excel Import Handler (.xlsx)
async function handleExcelImport(event) {
  if (!ensurePermission('import')) return;
  const file = event.target.files[0];
  if (!file) return;
  try {
    await loadExcelLibrary();
  } catch {
    showToast('کتابخانهٔ اکسل آماده نشد؛ دوباره کوشش کنید.', 'error');
    return;
  }

  const reader = new FileReader();
  reader.onload = async function(e) {
    if (state.syncInFlight) await state.syncInFlight;
    if (!ensurePermission('import')) return;
    const collectionKeys = ['records', 'remittances', 'partners', 'partnerTransactions', 'sarafTransactions', 'dailyTransactions', 'customerInvoices'];
    const before = Object.fromEntries(collectionKeys.map((key) => [key, structuredClone(state[key] || [])]));
    const storedBefore = new Map(Object.values(storageKeys).map((key) => [key, localStorage.getItem(key)]));
    state.restoreInProgress = true;
    let committed = false;
    let importErrorContext = '';
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('حداکثر حجم فایل اکسل ۱۰ مگابایت است.');
      const data = new Uint8Array(e.target.result);
      const workbook = window.XLSX.read(data, { type: 'array', cellDates: false });
      const vehicleAliases = new Map();
      const invoiceAliases = new Map();

      const remittanceSheetName = workbook.SheetNames.find((name) => /حواله|remittance/i.test(name));
      if (remittanceSheetName) {
        const rows = window.XLSX.utils.sheet_to_json(workbook.Sheets[remittanceSheetName], { header: 1, raw: true, defval: '' });
        if (rows.length > 1) {
          const headerIndex = rows.findIndex((row) => row.join(' ').includes('حواله') || /remittance/i.test(row.join(' ')));
          if (headerIndex >= 0) {
            const headers = rows[headerIndex].map((value) => String(value).trim());
            for (const row of rows.slice(headerIndex + 1)) {
              const rowObj = Object.fromEntries(headers.map((header, index) => [
                header, normalizeExcelCell(header, row[index], workbook),
              ]));
              const number = getColValue(rowObj, ['شماره حواله', 'نمبر حواله', 'remittance_number']);
              if (!number) continue;
              const existing = state.remittances.find((item) => normalizeRemittanceNumber(item.remittance_number) === normalizeRemittanceNumber(number));
              const remittance = {
                ...(existing || {}),
                id: existing?.id || (isUuidValue(getColValue(rowObj, ['شناسه حواله'])) ? getColValue(rowObj, ['شناسه حواله']) : createLocalId()),
                remittance_number: number,
                remittance_date: getColValue(rowObj, ['تاریخ حواله', 'تاریخ', 'remittance_date']) || existing?.remittance_date || '',
                sender_name: getColValue(rowObj, ['فرستنده', 'sender_name']) || existing?.sender_name || '',
                receiver_name: getColValue(rowObj, ['گیرنده', 'receiver_name']) || existing?.receiver_name || '',
                total_amount: parseAmount(getColValue(rowObj, ['مجموع حواله', 'مبلغ حواله', 'total_amount'])),
                notes: getColValue(rowObj, ['یادداشت', 'توضیحات', 'notes']) || existing?.notes || '',
                created_at: existing?.created_at || new Date().toISOString(),
                updated_at: new Date().toISOString(),
                _pending_sync: true,
              };
              if (existing) state.remittances = state.remittances.map((item) => item.id === existing.id ? remittance : item);
              else state.remittances.push(remittance);
            }
          }
        }
      }

      // Find the 'موترها' sheet, or fallback to the first sheet
      let sheetName = workbook.SheetNames.find(n => n.includes('موترها') || n.includes('موتر') || n.includes('Trucks'));
       if (!sheetName) sheetName = workbook.SheetNames.find((name) => !/فاکتور|مشتری|روزانه|شخصی|صراف|شرکا|حواله/i.test(name));

      const worksheet = sheetName && workbook.Sheets[sheetName];
      const rawRows = worksheet ? window.XLSX.utils.sheet_to_json(worksheet, { header: 1, raw: true, defval: '' }) : [];


      // Find header row containing relevant keywords (پلاک, موتر, مشتری, حواله, etc.)
      let headerRowIndex = -1;
      for (let i = 0; i < Math.min(rawRows.length, 10); i++) {
        const rowStr = rawRows[i].join(' ');
        if (rowStr.includes('موتر') || rowStr.includes('پلاک') || rowStr.includes('مشتری') || rowStr.includes('Plate')) {
          headerRowIndex = i;
          break;
        }
      }

      if (headerRowIndex === -1) headerRowIndex = 0;

      const headers = (rawRows[headerRowIndex] || []).map(h => String(h).trim());
      const dataRows = rawRows.slice(headerRowIndex + 1);

      let importedCount = 0;
      let updatedCount = 0;

      dataRows.forEach((row, rowIndex) => {
        // Skip empty or example rows (e.g. if row specifies 'مثال' or is totally blank)
        const rowStr = row.join(' ').trim();
        if (!rowStr || rowStr.includes('نمونه') || rowStr.includes('مثال') || rowStr.includes('example')) {
          return;
        }

        const rowObj = {};
        headers.forEach((header, colIdx) => {
          rowObj[header] = normalizeExcelCell(header, row[colIdx], workbook);
        });

        // Map columns to record model
        const plate = getColValue(rowObj, ['شماره موتر', 'پلاک', 'نمبر موتر', 'plate', 'car']);
        const containerNumber = getColValue(rowObj, ['شماره کانتینر', 'container_number', 'container number', 'container']);
        const customer = getColValue(rowObj, ['اسم مشتری', 'مشتری', 'شرکت', 'customer', 'client']);
        const preEntryDate = getColValue(rowObj, ['پیش ورودی', 'تاریخ پیش‌ورودی', 'تاریخ پیش ورودی', 'pre_entry']);
        const remittanceNumber = getColValue(rowObj, ['شماره حواله', 'نمبر حواله', 'حواله', 'remittance_no']);
        const importedVehicleId = getColValue(rowObj, ['شناسه موتر', 'vehicle_id']);

        if (!plate && !customer) return; // skip row without plate and customer

        const truckCommission = parseAmount(getColValue(rowObj, ['کمیسیون موتر', 'کمیسیون', 'commission']));
        const licenseFee = parseAmount(getColValue(rowObj, ['پول جواز', 'license_fee', 'فیس پرمیت', 'permit_fee', 'پرمیت', 'permit']));
        const driverBalance = parseAmount(getColValue(rowObj, ['بقایای درایور', 'driver_balance', 'خروجی / ترخیص', 'clearance_amount', 'clearance_cost', 'خروجی', 'ترخیص', 'clearance']));
        const loadingCost = parseAmount(getColValue(rowObj, ['کرایه', 'بارگیری', 'loading']));
        const borderExpense = parseAmount(getColValue(rowObj, ['مصرف سرحد', 'سرحد', 'border_expense']));
        const staffExpense = parseAmount(getColValue(rowObj, ['مصرف پرسنل', 'پرسنل', 'staff_expense']));
        const unloadingExpense = parseAmount(getColValue(rowObj, ['تخلیه و بارگیری / جر', 'تخلیه و بارگیری', 'unloading_expense', 'بیعانه درایور', 'driver_hold', 'بیعانه']));

        const borderDate = getColValue(rowObj, ['تاریخ سرحد']);
        const customsEntryDate = getColValue(rowObj, ['تاریخ ورود به گمرک', 'ورود گمرک']);
        const clearanceDate = getColValue(rowObj, ['تاریخ ترخیص']);
        const remittanceDate = getColValue(rowObj, ['تاریخ حواله', 'تاریخ حواله شد']);
        const notes = getColValue(rowObj, ['توضیحات', 'یادداشت', 'notes']);

        let remittance = remittanceNumber
          ? state.remittances.find((item) => normalizeRemittanceNumber(item.remittance_number) === normalizeRemittanceNumber(remittanceNumber))
          : null;
        if (remittanceNumber && !remittance) {
          remittance = {
            id: createLocalId(), remittance_number: remittanceNumber, remittance_date: remittanceDate,
            sender_name: '', receiver_name: '', total_amount: 0, notes: '',
            created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
            _pending_sync: true,
          };
          state.remittances.push(remittance);
        }

        const candidateRecord = computeRecordValues({
          plate_number: plate || 'نامشخص',
          container_number: containerNumber,
          customer_name: customer || 'نامشخص',
          pre_entry_date: preEntryDate,
          remittance_id: remittance?.id || null,
          remittance_number: remittance?.remittance_number || '',
          border_date: borderDate,
          customs_entry_date: customsEntryDate,
          clearance_date: clearanceDate,
          remittance_date: remittance?.remittance_date || remittanceDate,
          truck_commission: truckCommission,
          license_fee: licenseFee,
          driver_balance: driverBalance,
          loading_cost: loadingCost,
          border_expense: borderExpense,
          staff_expense: staffExpense,
          unloading_expense: unloadingExpense,
          notes: notes
        });
        candidateRecord._pending_sync = true;

        // Matching: Re-importing a matching plate, pre-entry date, customer, and remittance number updates the existing record
        const existingIndex = state.records.findIndex(r => (importedVehicleId && r.id === importedVehicleId) || (
          normalizeKey(r.plate_number) === normalizeKey(candidateRecord.plate_number) &&
          areReportDatesEqual(r.pre_entry_date, candidateRecord.pre_entry_date) &&
          normalizeKey(r.customer_name) === normalizeKey(candidateRecord.customer_name) &&
          normalizeKey(r.remittance_number) === normalizeKey(candidateRecord.remittance_number))
        );

        if (existingIndex !== -1) {
          const existingRecord = state.records[existingIndex];
          candidateRecord.id = existingRecord.id;
          if (areReportDatesEqual(existingRecord.pre_entry_date, candidateRecord.pre_entry_date)) {
            candidateRecord.pre_entry_date = existingRecord.pre_entry_date;
          }
          state.records[existingIndex] = { ...existingRecord, ...candidateRecord, updated_at: new Date().toISOString() };
          updatedCount++;
        } else {
          candidateRecord.id = isUuidValue(importedVehicleId) ? importedVehicleId : createLocalId();
          state.records.push(candidateRecord);
          importedCount++;
        }
        if (importedVehicleId) vehicleAliases.set(importedVehicleId, candidateRecord.id);
      });

      const invoiceSheet = workbook.SheetNames.find((name) => /فاکتورهای مشتریان|customer invoices/i.test(name));
      for (const row of readSheetObjects(workbook, invoiceSheet)) {
        const number = getColValue(row, ['شماره فاکتور', 'invoice_number']);
        if (!number) continue;
        const importedId = getColValue(row, ['شناسه فاکتور', 'invoice_id']);
        const existing = state.customerInvoices.find((item) => (importedId && item.id === importedId) ||
          normalizeKey(item.invoice_number) === normalizeKey(number));
        const sourceVehicleId = getColValue(row, ['شناسه موتر', 'vehicle_id']);
        const vehicleId = vehicleAliases.get(sourceVehicleId) || sourceVehicleId;
        const plate = getColValue(row, ['شماره موتر', 'plate']);
        const vehicle = vehicleId ? state.records.find((item) => item.id === vehicleId)
          : plate ? state.records.find((item) => normalizeKey(item.plate_number) === normalizeKey(plate)) : null;
        if ((sourceVehicleId || plate) && !vehicle) throw new Error('موتر مرتبط با فاکتور در فایل یا برنامه موجود نیست.');
        const date = parseReportDate(getColValue(row, ['تاریخ فاکتور', 'invoice_date']));
        const rawDue = getColValue(row, ['سررسید', 'due_date']);
        const due = rawDue ? parseReportDate(rawDue) : null;
        if (!date || (rawDue && !due)) throw new Error('تاریخ فاکتور معتبر نیست.');
        const now = new Date().toISOString();
        const invoice = { ...(existing || {}), id: existing?.id || (isUuidValue(importedId) ? importedId : createLocalId()),
          invoice_number: number, customer_name: getColValue(row, ['نام مشتری', 'customer_name']),
          vehicle_id: vehicle?.id || null, invoice_date: reportDateToISO(date), due_date: due ? reportDateToISO(due) : null,
          amount: parseAmount(getColValue(row, ['مبلغ فاکتور', 'amount'])),
          description: getColValue(row, ['شرح', 'description']), created_at: existing?.created_at || now,
          updated_at: now, _pending_sync: true };
        if (existing) state.customerInvoices = state.customerInvoices.map((item) => item.id === existing.id ? invoice : item);
        else state.customerInvoices.push(invoice);
        if (importedId) invoiceAliases.set(importedId, invoice.id);
      }

      const personalSheet = workbook.SheetNames.find((name) => /حساب شخصی غفران|personal ledger/i.test(name));
      for (const row of readSheetObjects(workbook, personalSheet)) {
        const rawType = getColValue(row, ['کد نوع', 'نوع تراکنش', 'transaction_type']);
        const type = /income|درآمد/.test(rawType) ? 'income' : /expense|مصرف/.test(rawType) ? 'expense' : '';
        const amount = parseAmount(getColValue(row, ['مبلغ', 'amount']));
        const date = parseReportDate(getColValue(row, ['تاریخ', 'transaction_date']));
        if (!type || !date || amount <= 0) throw new Error('تراکنش حساب شخصی معتبر نیست.');
        const id = getColValue(row, ['شناسه', 'transaction_id']);
        const description = getColValue(row, ['شرح', 'description']);
        const existing = state.partnerTransactions.find((item) => item.id === id) || state.partnerTransactions.find((item) =>
          item.transaction_type === type && item.transaction_date === reportDateToISO(date) && Number(item.amount) === amount && item.description === description);
        const now = new Date().toISOString();
        const transaction = { ...(existing || {}), id: existing?.id || (isUuidValue(id) ? id : createLocalId()),
          partner_id: state.partners[0].id, transaction_type: type, amount, transaction_date: reportDateToISO(date),
          currency: String(getColValue(row, ['ارز', 'currency']) || '').toUpperCase() === 'USD' ? 'USD' : 'AFN',
          description, created_at: existing?.created_at || now, updated_at: now, _pending_sync: true };
        if (existing) state.partnerTransactions = state.partnerTransactions.map((item) => item.id === existing.id ? transaction : item);
        else state.partnerTransactions.push(transaction);
      }

      const sarafSheetName = workbook.SheetNames.find((name) => /صراف|saraf/i.test(name));
      if (sarafSheetName) {
        const sarafRows = window.XLSX.utils.sheet_to_json(workbook.Sheets[sarafSheetName], { header: 1, raw: true, defval: '' });
        const sarafHeaderIndex = sarafRows.findIndex((row) => /نوع تراکنش|transaction_type/i.test(row.join(' ')));
        if (sarafHeaderIndex >= 0) {
          const sarafHeaders = sarafRows[sarafHeaderIndex].map((value) => String(value).trim());
          for (const row of sarafRows.slice(sarafHeaderIndex + 1)) {
            const rowObj = Object.fromEntries(sarafHeaders.map((header, index) => [
              header, normalizeExcelCell(header, row[index], workbook),
            ]));
            const rawType = getColValue(rowObj, ['کد نوع', 'transaction_type', 'نوع تراکنش']).toLowerCase();
            const transactionType = /advance|پیش.?پرداخت/.test(rawType) ? 'advance'
              : /repayment|تسویه/.test(rawType) ? 'repayment' : '';
            const amount = parseAmount(getColValue(rowObj, ['مبلغ', 'amount']));
            const parsedDate = parseReportDate(getColValue(rowObj, ['تاریخ', 'transaction_date']));
            const transactionDate = parsedDate ? reportDateToISO(parsedDate) : '';
            if (!rawType && !amount) continue;
            if (!transactionType || amount <= 0 || !transactionDate) throw new Error('تراکنش صراف معتبر نیست.');

            const vehiclePlate = getColValue(rowObj, ['شماره موتر', 'پلاک', 'plate']);
            const remittanceNumber = getColValue(rowObj, ['شماره حواله', 'remittance_number']);
            const sourceVehicleId = getColValue(rowObj, ['شناسه موتر', 'vehicle_id']);
            const sourceRemittanceId = getColValue(rowObj, ['شناسه حواله', 'remittance_id']);
            const vehicle = state.records.find((record) => record.id === (vehicleAliases.get(sourceVehicleId) || sourceVehicleId)) ||
              state.records.find((record) => vehiclePlate && normalizeKey(record.plate_number) === normalizeKey(vehiclePlate));
            const remittance = state.remittances.find((item) => item.id === sourceRemittanceId) ||
              state.remittances.find((item) => remittanceNumber && normalizeRemittanceNumber(item.remittance_number) === normalizeRemittanceNumber(remittanceNumber));
            if (((sourceVehicleId || vehiclePlate) && !vehicle) ||
                ((sourceRemittanceId || remittanceNumber) && !remittance)) {
              throw new Error('پیوند موتر یا حوالهٔ حساب صراف پیدا نشد.');
            }

            const importedId = getColValue(rowObj, ['شناسه تراکنش', 'transaction_id']);
            const existing = state.sarafTransactions.find((item) => String(item.id) === String(importedId)) ||
              state.sarafTransactions.find((item) => item.transaction_type === transactionType &&
                item.transaction_date === transactionDate && Number(item.amount) === amount &&
                String(item.vehicle_id || '') === String(vehicle?.id || '') &&
                String(item.remittance_id || '') === String(remittance?.id || ''));
            const now = new Date().toISOString();
            const imported = {
              ...(existing || {}),
              id: existing?.id || (isUuidValue(importedId) ? importedId : createLocalId()),
              transaction_type: transactionType,
              amount,
              transaction_date: transactionDate,
              vehicle_id: transactionType === 'advance' ? vehicle?.id || null : null,
              remittance_id: remittance?.id || null,
              description: getColValue(rowObj, ['شرح', 'توضیحات', 'description']),
              created_at: existing?.created_at || now,
              updated_at: now,
              _pending_sync: true,
            };
            if (existing) state.sarafTransactions = state.sarafTransactions.map((item) => item.id === existing.id ? imported : item);
            else state.sarafTransactions.push(imported);
          }
        }
      }

      const dailySheetName = workbook.SheetNames.find((name) => /دفتر روزانه|daily ledger|daily/i.test(name));
      if (dailySheetName) {
        const dailyRows = window.XLSX.utils.sheet_to_json(workbook.Sheets[dailySheetName], { header: 1, raw: true, defval: '' });
        const dailyHeaderIndex = dailyRows.findIndex((row) => /نوع تراکنش|transaction_type/i.test(row.join(' ')));
        if (dailyHeaderIndex >= 0) {
          const dailyHeaders = dailyRows[dailyHeaderIndex].map((value) => String(value).trim());
          const advanceIdAliases = new Map();
          const importRows = dailyRows.slice(dailyHeaderIndex + 1).map((row, index) => ({
            row,
            excelRowNumber: dailyHeaderIndex + index + 2,
          })).sort((left, right) => {
            const typeOf = (row) => {
              const values = Object.fromEntries(dailyHeaders.map((header, index) => [
                header, normalizeExcelCell(header, row.row[index], workbook),
              ]));
              return String(getColValue(values, ['کد نوع', 'transaction_type', 'نوع تراکنش'])).toLowerCase();
            };
            const priority = (item) => /border_advance_return/.test(typeOf(item)) ? 1
              : /border_advance/.test(typeOf(item)) ? 0 : 2;
            return priority(left) - priority(right);
          });
          for (const { row, excelRowNumber } of importRows) {
            importErrorContext = `دفتر روزانه، ردیف ${excelRowNumber}`;
            const rowObj = Object.fromEntries(dailyHeaders.map((header, index) => [
              header, normalizeExcelCell(header, row[index], workbook),
            ]));
            const rawType = getColValue(rowObj, ['کد نوع', 'transaction_type', 'نوع تراکنش']).toLowerCase();
            const transactionType = /border_advance_return/.test(rawType) ? 'border_advance_return'
              : /border_advance/.test(rawType) ? 'border_advance'
              : /partner_draw|برداشت شخصی/.test(rawType) ? 'partner_draw'
              : /partner_settlement|تسویه شریک/.test(rawType) ? 'partner_settlement'
              : /customer_payment|دریافت مشتری|دریافت از مشتری/.test(rawType) ? 'customer_payment'
              : /expense|مصرف/.test(rawType) ? 'expense'
                : /income|درآمد/.test(rawType) ? 'income' : '';
            const amount = parseAmount(getColValue(rowObj, ['مبلغ', 'amount']));
            const rawDate = getColValue(rowObj, ['تاریخ', 'transaction_date']);
            const parsedDate = parseReportDate(rawDate);
            const transactionDate = parsedDate ? reportDateToISO(parsedDate) : '';
            if (!rawType && !amount && !rawDate) continue;
            if (!transactionType || amount <= 0 || !transactionDate) throw new Error('تراکنش دفتر روزانه معتبر نیست.');

            const rawCategory = getColValue(rowObj, ['کد دسته‌بندی', 'category', 'دسته‌بندی']).toLowerCase();
            const category = transactionType === 'income' ? 'daily_income'
              : transactionType === 'partner_settlement' ? 'partner_settlement'
                : transactionType === 'customer_payment' ? 'customer_payment'
                  : transactionType === 'border_advance' ? 'border_advance'
                    : transactionType === 'border_advance_return' ? 'border_advance_return'
                      : transactionType === 'partner_draw' ? 'partner_draw'
                : /border_consumption|سرحد/.test(rawCategory) ? 'border_consumption'
                  : /other_expense|دیگر/.test(rawCategory) ? 'other_expense' : '';
            if (!category) throw new Error('دسته‌بندی دفتر روزانه معتبر نیست.');

            const importedId = getColValue(rowObj, ['شناسه', 'transaction_id']);
            const partnerIdFromSheet = getColValue(rowObj, ['شناسه شریک', 'partner_id']);
            const partnerNameFromSheet = getColValue(rowObj, ['شریک', 'partner name']);
            const partner = state.partners.find((item) =>
              String(item.id) === String(partnerIdFromSheet) ||
              (partnerNameFromSheet && item.name === partnerNameFromSheet));
            if (['partner_settlement', 'partner_draw'].includes(transactionType) && !partner) {
              throw new Error('شریک مرتبط پیدا نشد.');
            }
            const sourceInvoiceId = getColValue(rowObj, ['شناسه فاکتور', 'customer_invoice_id']);
            const number = getColValue(rowObj, ['شماره فاکتور', 'invoice_number']);
            const linkedInvoice = state.customerInvoices.find((item) => item.id === (invoiceAliases.get(sourceInvoiceId) || sourceInvoiceId)) ||
              state.customerInvoices.find((item) => number && normalizeKey(item.invoice_number) === normalizeKey(number));
            if (transactionType === 'customer_payment' && !linkedInvoice) throw new Error('فاکتور مرتبط با دریافت مشتری پیدا نشد.');
            const sourceVehicleId = getColValue(rowObj, ['شناسه موتر', 'vehicle_id']);
            const vehiclePlate = getColValue(rowObj, ['موتر مرتبط', 'شماره موتر', 'پلاک']);
            const linkedVehicle = state.records.find((item) =>
              String(item.id) === String(vehicleAliases.get(sourceVehicleId) || sourceVehicleId)) ||
              state.records.find((item) => vehiclePlate && normalizeKey(item.plate_number) === normalizeKey(vehiclePlate));
            if ((sourceVehicleId || vehiclePlate) && !linkedVehicle) {
              throw new Error('موتر مرتبط با تراکنش دفتر روزانه پیدا نشد.');
            }
            const sourceFundingRemittanceId = getColValue(rowObj, ['شناسه حوالهٔ منبع', 'شناسه حواله منبع', 'funding_remittance_id']);
            const fundingRemittanceNumber = getColValue(rowObj, ['شماره حوالهٔ منبع', 'شماره حواله منبع', 'funding_remittance_number']);
            const fundingRemittance = state.remittances.find((item) => String(item.id) === String(sourceFundingRemittanceId)) ||
              state.remittances.find((item) => fundingRemittanceNumber &&
                normalizeRemittanceNumber(item.remittance_number) === normalizeRemittanceNumber(fundingRemittanceNumber));
            if ((sourceFundingRemittanceId || fundingRemittanceNumber) && !fundingRemittance) {
              throw new Error('حوالهٔ منبع پرداخت مصرف پیدا نشد.');
            }
            const sourceAdvanceId = getColValue(rowObj, ['شناسه پیش‌پرداخت', 'شناسهٔ پیش‌پرداخت', 'advance_transaction_id']);
            const advanceId = advanceIdAliases.get(sourceAdvanceId) || sourceAdvanceId;
            const linkedAdvance = state.dailyTransactions.find((item) =>
              String(item.id) === String(advanceId) && item.transaction_type === 'border_advance');
            const advanceRecipient = getColValue(rowObj, ['گیرنده پیش‌پرداخت', 'گیرندهٔ پیش‌پرداخت', 'advance_recipient']);
            const paymentSourceRaw = String(getColValue(rowObj, ['payment_source', 'منبع پرداخت', 'paymentSourceLabel']) || '').trim();
            const paymentSourceLabels = {
              'صندوق شرکت': 'company_cash',
              'نقد دریافتی حواله': 'remittance_cash',
              'پرداخت مستقیم صراف': 'saraf_deduction',
              'پیش‌پرداخت سرحدی': 'border_advance',
            };
            const paymentSource = ['expense', 'border_advance', 'partner_draw'].includes(transactionType)
              ? paymentSourceLabels[paymentSourceRaw] || paymentSourceRaw ||
                (fundingRemittance ? 'remittance_cash' : 'company_cash')
              : null;
            if (transactionType === 'expense' &&
                !['company_cash', 'remittance_cash', 'saraf_deduction', 'border_advance'].includes(paymentSource)) {
              throw new Error('منبع پرداخت مصرف معتبر نیست.');
            }
            if (transactionType === 'border_advance' &&
                !['company_cash', 'remittance_cash'].includes(paymentSource)) {
              throw new Error('منبع پرداخت پیش‌پرداخت معتبر نیست.');
            }
            if (transactionType === 'partner_draw' &&
                (!['company_cash', 'remittance_cash'].includes(paymentSource) || linkedVehicle ||
                  (paymentSource === 'company_cash' && fundingRemittance) ||
                  (paymentSource === 'remittance_cash' && !fundingRemittance))) {
              throw new Error('برداشت شخصی باید از صندوق شرکت یا حوالهٔ مشخص‌شده باشد و به موتر وصل نشود.');
            }
            if (['expense', 'border_advance'].includes(transactionType) &&
                ((paymentSource === 'company_cash' && fundingRemittance) ||
                  (['remittance_cash', 'saraf_deduction'].includes(paymentSource) && !fundingRemittance) ||
                  (paymentSource === 'saraf_deduction' && !linkedVehicle))) {
              throw new Error('منبع پرداخت و حواله یا موتر مرتبط را بررسی کنید.');
            }
            if (fundingRemittance && (!['expense', 'border_advance', 'partner_draw'].includes(transactionType) ||
                (linkedVehicle && String(linkedVehicle.remittance_id || '') !== String(fundingRemittance.id)) ||
                (transactionType === 'partner_draw' && paymentSource !== 'remittance_cash') ||
                (['border_consumption', 'border_advance'].includes(category) &&
                  String(linkedVehicle?.remittance_id || '') !== String(fundingRemittance.id)))) {
              throw new Error('مصرف وصل‌شده به ماندهٔ حواله باید از همان حواله باشد؛ مصرف سرحدی موتر همان حواله را لازم دارد.');
            }
            if (transactionType === 'border_advance' && !String(advanceRecipient || '').trim()) {
              throw new Error('گیرندهٔ پیش‌پرداخت در فایل اکسل لازم است.');
            }
            if (transactionType === 'border_advance' && paymentSource === 'remittance_cash' &&
                (!fundingRemittance || !linkedVehicle ||
                  String(linkedVehicle.remittance_id || '') !== String(fundingRemittance.id))) {
              throw new Error('پیش‌پرداخت حواله باید به موتر همان حواله پیوند باشد.');
            }
            if ((transactionType === 'border_advance_return' ||
                (transactionType === 'expense' && paymentSource === 'border_advance')) && !linkedAdvance) {
              throw new Error('پیش‌پرداخت مرتبط با ثبت اکسل پیدا نشد.');
            }
            if (transactionType === 'expense' && paymentSource === 'border_advance' &&
                category !== 'border_consumption') {
              throw new Error('مصرف پیوندشده به پیش‌پرداخت باید مصرف سرحدی باشد.');
            }

            const description = getColValue(rowObj, ['شرح', 'توضیحات', 'description']);
            const existing = state.dailyTransactions.find((item) => String(item.id) === String(importedId)) ||
              state.dailyTransactions.find((item) =>
                item.transaction_type === transactionType &&
                item.category === category &&
                item.transaction_date === transactionDate &&
                Number(item.amount) === amount &&
                String(item.partner_id || '') === String(partner?.id || '') &&
                String(item.customer_invoice_id || '') === String(transactionType === 'customer_payment' ? linkedInvoice?.id || '' : '') &&
                String(item.funding_remittance_id || '') === String(fundingRemittance?.id || '') &&
                String(item.payment_source || '') === String(paymentSource || '') &&
                String(item.advance_transaction_id || '') === String(linkedAdvance?.id || '') &&
                String(item.advance_recipient || '') === String(transactionType === 'border_advance' ? advanceRecipient || '' : '') &&
                String(item.description || '') === description);
            if (transactionType === 'partner_draw' && paymentSource === 'remittance_cash') {
              const remittanceSummary = calculateRemittanceSummary(
                fundingRemittance, state.records, state.dailyTransactions,
              );
              const availableTransactions = state.dailyTransactions.filter((item) =>
                String(item.id) !== String(existing?.id || ''));
              const cashPosition = calculateRemittanceCashPosition(
                fundingRemittance.id,
                remittanceSummary.totalAmount,
                availableTransactions,
                state.sarafTransactions,
                state.remittanceReceipts,
              );
              if (cashPosition.availableCash == null ||
                  amount - cashPosition.availableCash > 0.005) {
                throw new Error(cashPosition.availableCash == null
                  ? 'برای برداشت از حواله، دریافت واقعی آن را نخست ثبت کنید.'
                  : `برداشت واردشده از نقد موجود حواله بیشتر است؛ مانده ${Number(cashPosition.availableCash)} افغانی است.`);
              }
            }
            if (linkedAdvance && (transactionType === 'border_advance_return' ||
                (transactionType === 'expense' && paymentSource === 'border_advance'))) {
              const balance = getBorderAdvanceBalance(
                linkedAdvance.id, state.dailyTransactions, existing?.id || '',
              );
              if (!balance || !isBorderAdvanceSettlementAllowed(amount, balance)) {
                throw new Error(`مبلغ تصفیه از ماندهٔ پیش‌پرداخت بیشتر است؛ مانده ${Number(balance?.outstanding || 0)}.`);
              }
              if (transactionType === 'expense' && linkedAdvance.vehicle_id &&
                  String(linkedAdvance.vehicle_id) !== String(linkedVehicle?.id || '')) {
                throw new Error('موتر مصرف با موتر پیش‌پرداخت هماهنگ نیست.');
              }
            }
            const now = new Date().toISOString();
            const imported = {
              ...(existing || {}),
              id: existing?.id || (isUuidValue(importedId) ? importedId : createLocalId()),
              transaction_type: transactionType,
              category,
              partner_id: ['partner_settlement', 'partner_draw'].includes(transactionType) ? partner.id : null,
              customer_invoice_id: transactionType === 'customer_payment' ? linkedInvoice.id : null,
              vehicle_id: linkedVehicle?.id || null,
              payment_source: ['expense', 'border_advance', 'partner_draw'].includes(transactionType) ? paymentSource : null,
              funding_remittance_id: ['expense', 'border_advance', 'partner_draw'].includes(transactionType)
                ? fundingRemittance?.id || null : null,
              advance_transaction_id: transactionType === 'border_advance_return' ||
                (transactionType === 'expense' && paymentSource === 'border_advance')
                ? linkedAdvance?.id || null : null,
              advance_recipient: transactionType === 'border_advance' ? String(advanceRecipient).trim() : null,
              currency: transactionType === 'partner_draw' ? 'AFN' : linkedAdvance?.currency || existing?.currency || 'AFN',
              vehicle_allocations: transactionType === 'partner_draw' ? null : existing?.vehicle_allocations || null,
              amount,
              transaction_date: transactionDate,
              description,
              created_at: existing?.created_at || now,
              updated_at: now,
              _pending_sync: true,
            };
            if (transactionType === 'border_advance' && importedId) {
              advanceIdAliases.set(String(importedId), String(imported.id));
            }
            if (existing) state.dailyTransactions = state.dailyTransactions.map((item) => item.id === existing.id ? imported : item);
            else state.dailyTransactions.push(imported);
            importErrorContext = '';
          }
        }
      }

      validateAccountingData(createAccountingBackup(state).data);
      if (getDailyLedgerExcelData().partnerBalances.some((row) =>
        row['سهم پرداخت‌نشده'] + row['برداشت شخصی ثبت‌شده'] < -0.005)) {
        throw new Error('تسویهٔ واردشده از سهم ثبت‌شدهٔ شریک بیشتر می‌شود.');
      }
      if (!confirm(`ورود فایل، رکوردهای دارای شناسه یا مشخصات یکسان را ویرایش می‌کند و بقیه را اضافه می‌کند؛ هیچ رکوردی حذف نمی‌شود. ${importedCount} موتر جدید، ${updatedCount} موتر ویرایش‌شده و دفترهای مالی فایل اعمال شوند؟`)) {
        throw new Error('ورود فایل لغو شد؛ هیچ تغییری اعمال نشد.');
      }
      refreshRemittanceTotals();

      if (saveAllData) saveAllData();
      else {
        saveLocalRecords(); saveLocalRemittances(); saveLocalSarafData(); saveLocalDailyData();
        saveLocalCustomerData?.(); saveLocalPartnerData?.();
      }
      recordAudit('IMPORT', 'workbook', { summary: `${importedCount} موتر جدید، ${updatedCount} ویرایش و دفترهای مالی` });
      render();
      showToast(`عملیات ورود تکمیل شد: ${importedCount} موتر جدید، ${updatedCount} موتر بروزرسانی شد.`, 'success');
      committed = true;

    } catch (err) {
      console.error('Error importing workbook:', err);
      Object.assign(state, before);
      for (const [key, value] of storedBefore) {
        if (value == null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      }
      const message = err instanceof Error ? err.message : String(err);
      showToast(`ورود فایل انجام نشد: ${importErrorContext ? `${importErrorContext}: ` : ''}${message}`, 'error');
    } finally {
      state.restoreInProgress = false;
      if (committed) syncWithSupabase();
    }
  };
  reader.readAsArrayBuffer(file);
}

function getColValue(obj, keys) {
  for (const key of keys) {
    const exact = Object.keys(obj).find((prop) => prop.toLowerCase() === key.toLowerCase());
    if (exact != null) return obj[exact];
  }
  for (const k of keys) {
    for (const prop in obj) {
      if (prop.toLowerCase().includes(k.toLowerCase())) {
        return obj[prop];
      }
    }
  }
  return '';
}

function readSheetObjects(workbook, name) {
  if (!name) return [];
  return window.XLSX.utils.sheet_to_json(workbook.Sheets[name], { raw: true, defval: '' })
    .map((row) => Object.fromEntries(Object.entries(row).map(([header, value]) => [
      header, normalizeExcelCell(header, value, workbook),
    ])))
    .filter((row) => Object.values(row).some((value) => String(value).trim()));
}

function parseAmount(val) {
  if (!val) return 0;
  const cleaned = String(val)
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[٬،,]/g, '')
    .replace(/[^\d.-]/g, '');
  return parseFloat(cleaned) || 0;
}

function normalizeKey(str) {
  return (str || '').toString().trim().toLowerCase();
}

// Excel Export Handler (to gomrok-commission-trucks.xlsx)
async function handleExcelExport() {
  if (!ensurePermission('read')) return;
  try {
    await loadExcelLibrary();
  } catch {
    showToast('کتابخانهٔ اکسل آماده نشد؛ دوباره کوشش کنید.', 'error');
    return;
  }
  if (state.records.length === 0 && state.remittances.length === 0 && state.partnerTransactions.length === 0 &&
      state.sarafTransactions.length === 0 && state.dailyTransactions.length === 0 && state.customerInvoices.length === 0 &&
      !allowEmptyExport()) {
    showToast('هیچ داده‌ای برای خروجی گرفتن وجود ندارد.', 'error');
    return;
  }

  const adjustedVehicles = new Map();
  for (const remittance of state.remittances) {
    const summary = calculateRemittanceSummary(remittance, state.records, state.dailyTransactions);
    summary.records.forEach((record) => adjustedVehicles.set(String(record.id), record));
  }
  const exportData = state.records.map(r => {
    const adjusted = adjustedVehicles.get(String(r.id));
    return ({
    'شناسه موتر': r.id,
    'شماره موتر (پلاک)': r.plate_number,
    'شماره کانتینر': r.container_number || '',
    'اسم مشتری': r.customer_name,
    'مرحله کار': r.stage,
    'تاریخ پیش‌ورودی': r.pre_entry_date || '',
    'شماره حواله': getRemittanceById(r.remittance_id)?.remittance_number || r.remittance_number || '',
    'تاریخ سرحد': r.border_date || '',
    'تاریخ ورود به گمرک': r.customs_entry_date || '',
    'تاریخ ترخیص': r.clearance_date || '',
    'تاریخ حواله': getRemittanceById(r.remittance_id)?.remittance_date || r.remittance_date || '',
    'کمیسیون موتر': r.truck_commission,
    'پول جواز': r.license_fee,
    'بقایای درایور': r.driver_balance,
    'کرایه و بارگیری': r.loading_cost,
    'مجموع حواله': r.remittance,
    'مصرف سرحد': r.border_expense,
    'مصرف پرسنل': r.staff_expense,
    'تخلیه و بارگیری / جر': r.unloading_expense,
    'مجموع مصارف موتر': r.total_expenses,
    'مصرف دفتر روزانه پیوندشده': adjusted?.dailyExpenseDeduction || 0,
    'مفاد خالص': adjusted?.net_profit ?? r.net_profit,
    'یادداشت': r.notes || ''
    });
  });

  const worksheet = window.XLSX.utils.json_to_sheet(exportData);
  const remittanceData = state.remittances.map((remittance) => {
    const summary = calculateRemittanceSummary(remittance, state.records, state.dailyTransactions);
    const cashPosition = calculateRemittanceCashPosition(
      remittance.id,
      summary.totalAmount,
      state.dailyTransactions,
      state.sarafTransactions,
      state.remittanceReceipts,
    );
    return {
      'شناسه حواله': remittance.id,
      'شماره حواله': remittance.remittance_number || '',
      'تاریخ حواله': remittance.remittance_date || '',
      'فرستنده': remittance.sender_name || '',
      'گیرنده': remittance.receiver_name || '',
      'مجموع حواله': summary.totalAmount,
      'مصرف دفتر روزانه پیوندشده': summary.dailyExpenseDeduction,
      'مفاد خالص': summary.netProfit,
      'کسر صراف': cashPosition.sarafDeduction,
      'خالص حواله پس از کسر صراف': cashPosition.cashAfterSaraf,
      'مصارف دفتر روزانه پرداخت‌شده از این حواله': cashPosition.fundedExpensesPaid,
      'برداشت شخصی شریک از نقد حواله': cashPosition.fundedPartnerDrawsPaid,
      'ماندهٔ قابل‌خرج حواله': cashPosition.availableCash,
      'یادداشت': remittance.notes || '',
      'تعداد موترها': state.records.filter((record) => String(record.remittance_id) === String(remittance.id)).length,
    };
  });
  const workbook = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(workbook, worksheet, 'موترها');
  window.XLSX.utils.book_append_sheet(workbook, window.XLSX.utils.json_to_sheet(remittanceData), 'حواله‌ها');

  const partnerData = getPartnerExcelData();
  window.XLSX.utils.book_append_sheet(workbook, window.XLSX.utils.json_to_sheet(partnerData.rows), 'گزارش شرکا');
  const personalTransactions = partnerData.transactions.map((item) => ({
    'شناسه': item.id,
    'کد نوع': item.transaction_type,
    'تاریخ': item.transaction_date || '',
    'نوع تراکنش': item.transaction_type === 'income' ? 'درآمد شخصی' : 'مصرف شخصی',
    'شرح': item.description || '',
    'مبلغ': Number(item.amount) || 0,
    'ارز': item.currency === 'USD' ? 'USD' : 'AFN',
  }));
  window.XLSX.utils.book_append_sheet(workbook, window.XLSX.utils.json_to_sheet(personalTransactions), 'حساب شخصی غفران');
  window.XLSX.utils.book_append_sheet(workbook, window.XLSX.utils.json_to_sheet(getSarafExcelData()), 'حساب صراف');
  const dailyData = getDailyLedgerExcelData();
  const dailyTransactions = dailyData.transactions.map((item) => ({
    'شناسه': item.id,
    'نوع تراکنش': item.typeLabel,
    'کد نوع': item.transaction_type,
    'دسته‌بندی': item.categoryLabel,
    'کد دسته‌بندی': item.category,
    'منبع پرداخت': item.paymentSourceLabel || '',
    payment_source: item.payment_source || '',
    'شریک': item.partnerName,
    'شناسه شریک': item.partner_id,
    'شناسه فاکتور': item.customer_invoice_id || '',
    'شماره فاکتور': state.customerInvoices.find((invoice) => invoice.id === item.customer_invoice_id)?.invoice_number || '',
    'شناسه موتر': item.vehicle_id || '',
    'موتر و مبلغ تخصیص‌یافته': item.transaction_type === 'partner_settlement' && item.vehicleAllocations?.length
      ? item.vehicleAllocations.map((allocation) =>
        `${allocation.vehicleLabel || 'موتر نامشخص'}: ${Number(allocation.amount) || 0} افغانی`).join('، ')
      : item.vehicleLabel || '',
    'شناسه حوالهٔ منبع': item.funding_remittance_id || '',
    'شماره حوالهٔ منبع': item.fundingRemittanceLabel || '',
    'شناسه پیش‌پرداخت': item.advance_transaction_id || '',
    'گیرنده پیش‌پرداخت': item.advance_recipient || item.advanceLabel || '',
    'تاریخ': item.transaction_date || '',
    'مبلغ': Number(item.amount) || 0,
    'شرح': item.description || '',
  }));
  window.XLSX.utils.book_append_sheet(workbook, window.XLSX.utils.json_to_sheet(dailyTransactions), 'دفتر روزانه');
  window.XLSX.utils.book_append_sheet(
    workbook,
    window.XLSX.utils.json_to_sheet(dailyData.partnerDraws || []),
    'برداشت شخصی شرکا',
  );
  window.XLSX.utils.book_append_sheet(workbook, window.XLSX.utils.json_to_sheet(dailyData.partnerBalances), 'مانده شرکا');
  window.XLSX.utils.book_append_sheet(workbook, window.XLSX.utils.json_to_sheet(dailyData.periodReports), 'گزارش دفتر روزانه');
  window.XLSX.utils.book_append_sheet(
    workbook,
    window.XLSX.utils.json_to_sheet(dailyData.remittanceCashPeriodReports),
    'گزارش دوره‌ای حواله',
  );
  window.XLSX.utils.book_append_sheet(
    workbook,
    window.XLSX.utils.json_to_sheet(getDailyCashDrawerExcelData()),
    'موجودی دخل روزانه',
  );
  window.XLSX.utils.book_append_sheet(workbook, window.XLSX.utils.json_to_sheet(getCustomerInvoiceExcelData()), 'فاکتورهای مشتریان');
  window.XLSX.writeFile(workbook, 'gomrok-commission-trucks.xlsx');
  recordAudit('EXPORT', 'workbook', { summary: 'دفترها، فاکتورها، دریافت‌ها و گزارش شرکا' });
  showToast('فایل gomrok-commission-trucks.xlsx با موفقیت دانلود شد.', 'success');
}

function isUuidValue(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
}

  return { handleExcelImport, handleExcelExport };
}
