import { DEFAULT_PARTNERS, parseReportDate } from './partner-domain.js';
import { calculateInvoicePaymentSummary } from './customer-domain.js';
import { calculatePartnerSettlementBalance } from './daily-ledger-domain.js';

export const BACKUP_FORMAT = 'gomrok-accounting-backup';
const common = 'id created_at updated_at';
const ledger = `${common} amount transaction_type transaction_date description`;
export const BACKUP_FIELDS = {
  records: `${common} plate_number container_number customer_name driver_name driver_phone cargo hangar decision loading_date paid_to paid_date pre_entry_date remittance_id remittance_number remittance_date border_date customs_entry_date clearance_date truck_commission license_fee driver_balance loading_cost border_expense staff_expense unloading_expense notes`,
  remittances: `${common} remittance_number remittance_date sender_name receiver_name total_amount notes`,
  partners: 'id name share_percent',
  partnerTransactions: `${ledger} partner_id`,
  sarafTransactions: `${ledger} vehicle_id remittance_id`,
  dailyTransactions: `${ledger} category partner_id customer_invoice_id vehicle_id vehicle_allocations payout_group_id funding_remittance_id payment_source advance_transaction_id advance_recipient`,
  customerInvoices: `${common} invoice_number customer_name vehicle_id invoice_date due_date amount description`,
  remittanceReceipts: `${ledger} remittance_id`,
  clearanceTrackingCases: `${common} vehicle_id vehicle_plate container_number status delay_reason missing_documents next_action assigned_to target_date tracking_code archived`,
  localAuditEvents: 'id actor_id action entity record_id summary occurred_at',
};
const BACKUP_SECTION_LABELS = {
  records: 'موترها',
  remittances: 'حواله‌ها',
  partners: 'شرکا',
  partnerTransactions: 'حساب شرکا',
  sarafTransactions: 'حساب صراف',
  dailyTransactions: 'دفتر روزانه',
  customerInvoices: 'فاکتورها',
  remittanceReceipts: 'دریافت‌های حواله',
  clearanceTrackingCases: 'پرونده‌های پیگیری',
  localAuditEvents: 'تاریخچه',
};
const FINANCIAL_COLLECTIONS = ['partnerTransactions', 'sarafTransactions', 'dailyTransactions', 'customerInvoices', 'remittanceReceipts'];
export const BACKUP_DELETE_QUEUES = ['pendingRecordDeletes', 'pendingRemittanceDeletes', 'pendingPartnerTransactionDeletes',
  'pendingSarafTransactionDeletes', 'pendingDailyTransactionDeletes', 'pendingCustomerInvoiceDeletes',
  'pendingRemittanceReceiptDeletes'];
const MONEY_FIELDS = ['amount', 'total_amount', 'truck_commission', 'license_fee', 'driver_balance',
  'loading_cost', 'border_expense', 'staff_expense', 'unloading_expense'];

function pickRow(row, collection) {
  const result = {};
  for (const key of BACKUP_FIELDS[collection].split(' ')) {
    if (row[key] !== undefined) result[key] = MONEY_FIELDS.includes(key) ? Number(row[key]) : row[key];
  }
  return result;
}

export function createAccountingBackup(state, now = new Date()) {
  const data = Object.fromEntries(Object.keys(BACKUP_FIELDS).map((key) => [
    key, (state[key] || []).map((row) => pickRow(row, key)),
  ]));
  return { format: BACKUP_FORMAT, version: 1, created_at: now.toISOString(), data,
    // Retain the deletion journal for recovery, but NEVER replay it during merge.
    pendingDeletes: Object.fromEntries(BACKUP_DELETE_QUEUES.map((key) => [key, [...(state[key] || [])]])) };
}

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function backupRowLocation(key, rowIndex) {
  return `بخش ${BACKUP_SECTION_LABELS[key] || key}، ردیف ${rowIndex + 1}`;
}

function assertSafe(value, depth = 0, path = []) {
  const rowIndex = Number(path[2]);
  const location = path[0] === 'data' && Number.isInteger(rowIndex) && rowIndex >= 0
    ? backupRowLocation(path[1], rowIndex)
    : '';
  const fail = (message) => {
    throw new Error(location ? `${location}: ${message}` : message);
  };
  if (depth >= 15) fail('ساختار پشتیبان بیش از حد پیچیده است.');
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (/^(?:__proto__|prototype|constructor)$/.test(key) ||
      /(?:password|secret|access_token|refresh_token|authorization|session)/i.test(key)) {
      fail('فایل پشتیبان دارای فیلد غیرمجاز یا اطلاعات محرمانه است.');
    }
    assertSafe(child, depth + 1, [...path, key]);
  }
}

export function validateAccountingData(data) {
  let activeLocation = '';
  const requireValue = (condition, message) => {
    if (!condition) throw new Error(activeLocation ? `${activeLocation}: ${message}` : message);
  };
  function* rowsAt(key, rows) {
    try {
      for (let index = 0; index < rows.length; index += 1) {
        activeLocation = backupRowLocation(key, index);
        yield rows[index];
      }
    } finally {
      activeLocation = '';
    }
  }

  for (const key of Object.keys(BACKUP_FIELDS)) {
    const rows = ['remittanceReceipts', 'clearanceTrackingCases'].includes(key) && data[key] == null
      ? []
      : data[key];
    requireValue(Array.isArray(rows) && rows.length <= 50000,
      `فهرست بخش ${BACKUP_SECTION_LABELS[key] || key} معتبر نیست.`);
    const ids = new Set();
    for (const row of rowsAt(key, rows)) {
      requireValue(row && typeof row === 'object' && !Array.isArray(row) &&
        typeof row.id === 'string' && row.id.length > 0 && row.id.length <= 200 && !ids.has(row.id),
      `شناسهٔ خالی یا تکراری در ${key}.`);
      ids.add(row.id);
      for (const [field, value] of Object.entries(row)) {
        requireValue(field === 'vehicle_allocations' ||
          value == null || ['string', 'number', 'boolean'].includes(typeof value),
        'مقدار تو در تو در رکورد پشتیبان مجاز نیست.');
        if (typeof value === 'string') requireValue(value.length <= 10000, 'متن پشتیبان بیش از حد طولانی است.');
        if (MONEY_FIELDS.includes(field)) {
          requireValue(Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 999999999999.99, 'مبلغ نامعتبر است.');
        }
        if ((field.endsWith('_date') || field === 'pre_entry_date') && value) {
          requireValue(Boolean(parseReportDate(value)), 'تاریخ پشتیبان معتبر نیست.');
        }
      }
      if (FINANCIAL_COLLECTIONS.includes(key)) requireValue(Number(row.amount) > 0, 'مبلغ مالی باید مثبت باشد.');
    }
  }
  const ids = (key) => new Set(data[key].map((row) => row.id));
  const vehicles = ids('records');
  const remittances = ids('remittances');
  const partners = ids('partners');
  const invoices = ids('customerInvoices');
  for (const partner of rowsAt('partners', data.partners)) {
    const fixed = DEFAULT_PARTNERS.find((row) => row.id === partner.id);
    requireValue(fixed && Number(partner.share_percent) === fixed.share_percent, 'درصد شرکا باید ۵۲، ۴۲ و ۶ باقی بماند.');
  }
  for (const row of rowsAt('records', data.records)) {
    requireValue(Boolean(String(row.plate_number || '').trim()) && Boolean(String(row.customer_name || '').trim()), 'نام مشتری و پلاک موتر لازم است.');
    requireValue(!row.remittance_id || remittances.has(row.remittance_id), 'حوالهٔ موتر پیدا نشد.');
  }
  const invoiceNumbers = new Set();
  for (const row of rowsAt('customerInvoices', data.customerInvoices)) {
    const key = String(row.invoice_number || '').trim().toLocaleLowerCase();
    requireValue(key && !invoiceNumbers.has(key) && String(row.customer_name || '').trim() && row.invoice_date, 'شمارهٔ فاکتور خالی/تکراری یا نام مشتری و تاریخ نامعتبر است.');
    invoiceNumbers.add(key);
    requireValue(!row.vehicle_id || vehicles.has(row.vehicle_id), 'موتر فاکتور پیدا نشد.');
    requireValue(!row.due_date || parseReportDate(row.due_date) >= parseReportDate(row.invoice_date), 'سررسید قبل از تاریخ فاکتور است.');
    requireValue(calculateInvoicePaymentSummary(row, data.dailyTransactions).outstanding >= -0.005, 'پرداخت مشتری بیشتر از مبلغ فاکتور می‌شود.');
  }
  const trackingCodes = new Set();
  const trackedVehicles = new Set();
  for (const row of rowsAt('clearanceTrackingCases', data.clearanceTrackingCases || [])) {
    requireValue(Boolean(String(row.vehicle_plate || '').trim()), 'پلاک موتر در پروندهٔ پیگیری لازم است.');
    requireValue(row.archived == null || typeof row.archived === 'boolean',
      'وضعیت بایگانی پروندهٔ پیگیری معتبر نیست.');
    requireValue(row.archived === true || Boolean(String(row.vehicle_id || '').trim()),
      'پروندهٔ فعال پیگیری باید به موتر پیوند باشد.');
    requireValue(row.vehicle_id == null ||
      (typeof row.vehicle_id === 'string' && vehicles.has(row.vehicle_id)),
    'موتر پیوندشده به پروندهٔ پیگیری پیدا نشد.');
    requireValue(
      ['waiting_documents', 'in_progress', 'at_customs', 'action_required', 'cleared'].includes(row.status),
      'وضعیت پروندهٔ پیگیری معتبر نیست.',
    );
    requireValue(typeof row.missing_documents === 'string', 'فهرست اسناد ناقص معتبر نیست.');
    requireValue(
      typeof row.tracking_code === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(row.tracking_code),
      'کد پیوند عمومی پروندهٔ پیگیری معتبر نیست.',
    );
    requireValue(!trackingCodes.has(row.tracking_code), 'کد پیوند عمومی پروندهٔ پیگیری تکراری است.');
    trackingCodes.add(row.tracking_code);
    if (row.vehicle_id) {
      requireValue(!trackedVehicles.has(row.vehicle_id), 'برای یک موتر بیش از یک پروندهٔ پیگیری وجود دارد.');
      trackedVehicles.add(row.vehicle_id);
    }
  }
  for (const row of rowsAt('partnerTransactions', data.partnerTransactions)) {
    requireValue(partners.has(row.partner_id) && ['income', 'expense'].includes(row.transaction_type) && row.transaction_date, 'تراکنش حساب شخصی معتبر نیست.');
  }
  for (const row of rowsAt('sarafTransactions', data.sarafTransactions)) {
    requireValue(['advance', 'repayment'].includes(row.transaction_type) && row.transaction_date, 'نوع تراکنش صراف معتبر نیست.');
    requireValue(!row.vehicle_id || vehicles.has(row.vehicle_id), 'موتر حساب صراف پیدا نشد.');
    requireValue(!row.remittance_id || remittances.has(row.remittance_id), 'حوالهٔ حساب صراف پیدا نشد.');
  }
  for (const row of rowsAt('dailyTransactions', data.dailyTransactions)) {
    requireValue(!row.vehicle_id || vehicles.has(row.vehicle_id), 'موتر دفتر روزانه پیدا نشد.');
    if (row.vehicle_allocations != null) {
      requireValue(row.transaction_type === 'partner_settlement' &&
        Array.isArray(row.vehicle_allocations) && row.vehicle_allocations.length >= 2,
      'پیوندهای چندموترهٔ تسویه معتبر نیست.');
      const allocatedVehicles = new Set();
      const allocationCents = row.vehicle_allocations.reduce((sum, allocation) => {
        requireValue(allocation && typeof allocation === 'object' && !Array.isArray(allocation) &&
          Object.keys(allocation).every((key) => ['vehicle_id', 'amount'].includes(key)),
        'جزئیات پیوند موتر در تسویه نامعتبر است.');
        requireValue(typeof allocation.vehicle_id === 'string' && vehicles.has(allocation.vehicle_id) &&
          !allocatedVehicles.has(allocation.vehicle_id),
        'موتر پیوندشده به تسویه پیدا نشد یا تکراری است.');
        allocatedVehicles.add(allocation.vehicle_id);
        const cents = Math.round(Number(allocation.amount) * 100);
        requireValue(Number.isSafeInteger(cents) && cents > 0,
          'مبلغ پیوندشده به موتر در تسویه نامعتبر است.');
        return sum + cents;
      }, 0);
      requireValue(!row.vehicle_id && allocationCents === Math.round(Number(row.amount) * 100),
        'جمع پیوندهای موتر باید برابر مبلغ تسویه باشد.');
    }
    requireValue(!row.funding_remittance_id || remittances.has(row.funding_remittance_id), 'حوالهٔ منبع مصرف پیدا نشد.');
    requireValue(!row.payment_source || ['company_cash', 'remittance_cash', 'saraf_deduction', 'border_advance'].includes(row.payment_source), 'منبع پرداخت مصرف معتبر نیست.');
    if (row.transaction_type === 'expense' && row.payment_source) {
      requireValue(
        ['company_cash', 'border_advance'].includes(row.payment_source)
          ? !row.funding_remittance_id
          : Boolean(row.funding_remittance_id),
        'منبع پرداخت مصرف با حوالهٔ مرتبط هماهنگ نیست.',
      );
      if (row.payment_source === 'saraf_deduction') {
        requireValue(Boolean(row.vehicle_id), 'برای مصرف پرداخت‌شده از سوی صراف، موتر مرتبط لازم است.');
      }
    }
    if (row.transaction_type === 'partner_draw') {
      requireValue(['company_cash', 'remittance_cash'].includes(row.payment_source) &&
        (row.currency == null || row.currency === 'AFN') &&
        !row.vehicle_id && row.vehicle_allocations == null && !row.customer_invoice_id &&
        !row.advance_transaction_id && !row.advance_recipient && !row.payout_group_id,
      'برداشت شخصی باید به شریک، بدون موتر و با ارز افغانی ثبت شود.');
      requireValue(row.payment_source === 'remittance_cash'
        ? Boolean(row.funding_remittance_id)
        : !row.funding_remittance_id,
      'منبع برداشت با حوالهٔ مرتبط هماهنگ نیست.');
    }
    if (row.funding_remittance_id) {
      const vehicle = data.records.find((item) => item.id === row.vehicle_id);
      requireValue(
        ['expense', 'border_advance', 'partner_draw'].includes(row.transaction_type) &&
        (row.transaction_type === 'partner_draw'
          ? row.payment_source === 'remittance_cash' && !row.vehicle_id
          : (!vehicle || String(vehicle.remittance_id || '') === String(row.funding_remittance_id)) &&
            (row.category !== 'border_consumption' ||
              String(vehicle?.remittance_id || '') === String(row.funding_remittance_id))),
        'مصرف وصل‌شده به ماندهٔ حواله باید از همان حواله باشد؛ مصرف سرحدی موتر همان حواله را لازم دارد.',
      );
    }
    if (row.advance_transaction_id) {
      const advance = data.dailyTransactions.find((item) =>
        String(item.id) === String(row.advance_transaction_id));
      requireValue(advance?.transaction_type === 'border_advance',
        'پیش‌پرداخت پیوندشده پیدا نشد.');
      requireValue(
        (row.transaction_type === 'expense' && row.payment_source === 'border_advance' &&
          row.category === 'border_consumption') ||
        row.transaction_type === 'border_advance_return',
        'نوع ثبت پیوندشده به پیش‌پرداخت معتبر نیست.',
      );
      if (row.transaction_type === 'expense' && advance.vehicle_id) {
        requireValue(!row.vehicle_id || String(row.vehicle_id) === String(advance.vehicle_id),
          'موتر مصرف با موتر پیش‌پرداخت هماهنگ نیست.');
      }
    }
  }
  const advances = data.sarafTransactions.filter((row) => row.transaction_type === 'advance')
    .reduce((sum, row) => sum + Number(row.amount), 0);
  let repayments = 0;
  for (const row of rowsAt('sarafTransactions', data.sarafTransactions)) {
    if (row.transaction_type !== 'repayment') continue;
    repayments += Number(row.amount);
    requireValue(repayments - advances <= 0.005, 'تسویهٔ صراف از مجموع پیش‌پرداخت‌ها بیشتر است.');
  }
  for (const row of rowsAt('remittanceReceipts', data.remittanceReceipts || [])) {
    requireValue(remittances.has(row.remittance_id) && row.transaction_date, 'دریافت حواله یا تاریخ آن معتبر نیست.');
  }
  for (const remittance of rowsAt('remittances', data.remittances)) {
    const remittanceId = remittance.id;
    const gross = data.records.filter((row) => String(row.remittance_id || '') === String(remittanceId))
      .reduce((sum, row) => sum + (Number(row.truck_commission) || 0) + (Number(row.license_fee) || 0) +
        (Number(row.driver_balance) || 0) + (Number(row.loading_cost) || 0), 0);
    const remittanceRepayments = data.sarafTransactions
      .filter((row) => row.transaction_type === 'repayment' && String(row.remittance_id || '') === String(remittanceId))
      .reduce((sum, row) => sum + Number(row.amount), 0);
    const remittanceReceipts = (data.remittanceReceipts || [])
      .filter((row) => String(row.remittance_id || '') === String(remittanceId))
      .reduce((sum, row) => sum + Number(row.amount), 0);
    requireValue(remittanceRepayments + remittanceReceipts <= gross + 0.005,
      'کسر صراف و دریافت حواله باهم از مبلغ حواله بیشتر می‌شوند.');
  }
  for (const row of rowsAt('dailyTransactions', data.dailyTransactions)) {
    const type = row.transaction_type;
    requireValue(row.transaction_date, 'تاریخ دفتر روزانه لازم است.');
    requireValue(
      (type === 'income' && row.category === 'daily_income' && !row.partner_id && !row.customer_invoice_id) ||
      (type === 'expense' && ['border_consumption', 'other_expense'].includes(row.category) && !row.partner_id && !row.customer_invoice_id &&
        (row.payment_source !== 'border_advance' || Boolean(row.advance_transaction_id))) ||
      (type === 'partner_settlement' && row.category === 'partner_settlement' && partners.has(row.partner_id) && !row.customer_invoice_id) ||
      (type === 'partner_draw' && row.category === 'partner_draw' && partners.has(row.partner_id) &&
        !row.customer_invoice_id && !row.vehicle_id &&
        ['company_cash', 'remittance_cash'].includes(row.payment_source)) ||
      (type === 'customer_payment' && row.category === 'customer_payment' && invoices.has(row.customer_invoice_id) && !row.partner_id) ||
      (type === 'border_advance' && row.category === 'border_advance' &&
        typeof row.advance_recipient === 'string' && row.advance_recipient.trim().length > 0 &&
        ['company_cash', 'remittance_cash'].includes(row.payment_source) && !row.advance_transaction_id) ||
      (type === 'border_advance_return' && row.category === 'border_advance_return' &&
        Boolean(row.advance_transaction_id) && !row.partner_id && !row.customer_invoice_id),
      'نوع یا پیوند تراکنش روزانه معتبر نیست.',
    );
    if (type === 'border_advance') {
      requireValue(String(row.advance_recipient || '').trim().length <= 160,
        'نام گیرندهٔ پیش‌پرداخت بیش از حد طولانی است.');
      if (row.payment_source === 'company_cash') {
        requireValue(!row.funding_remittance_id, 'پیش‌پرداخت صندوق شرکت نباید به حوالهٔ منبع وصل باشد.');
      } else {
        const vehicle = data.records.find((item) => String(item.id) === String(row.vehicle_id));
        requireValue(Boolean(row.funding_remittance_id) && remittances.has(row.funding_remittance_id) &&
          vehicle && String(vehicle.remittance_id || '') === String(row.funding_remittance_id),
        'پیش‌پرداخت از نقد حواله باید به موتر همان حواله پیوند باشد.');
      }
    }
    if (type === 'border_advance_return') {
      requireValue(!row.payment_source && !row.funding_remittance_id,
        'برگشت پیش‌پرداخت نباید منبع حواله یا پرداخت داشته باشد.');
    }
  }
  for (const advance of rowsAt('dailyTransactions', data.dailyTransactions.filter((row) =>
    row.transaction_type === 'border_advance'))) {
    const committed = data.dailyTransactions
      .filter((row) => String(row.advance_transaction_id || '') === String(advance.id))
      .reduce((sum, row) => sum + Number(row.amount), 0);
    requireValue(committed <= Number(advance.amount) + 0.005,
      'تصفیه و برگشت از مبلغ پیش‌پرداخت بیشتر می‌شود.');
  }
  return true;
}

function comparable(row) {
  return JSON.stringify(Object.fromEntries(Object.entries(row)
    .filter(([key]) => !['updated_at', 'created_at', '_pending_sync'].includes(key))
    .sort(([a], [b]) => a.localeCompare(b))));
}

export function planBackupMerge(state, document, { restorePendingDeletes = false } = {}) {
  assertSafe(document);
  requireValue(document?.format === BACKUP_FORMAT && document.version === 1 && document.data, 'قالب یا نسخهٔ پشتیبان پشتیبانی نمی‌شود.');
  for (const key of Object.keys(document.data)) requireValue(key in BACKUP_FIELDS, 'بخش ناشناخته در پشتیبان وجود دارد.');
  const incoming = {};
  for (const key of Object.keys(BACKUP_FIELDS)) {
    const rows = ['remittanceReceipts', 'clearanceTrackingCases'].includes(key) && document.data[key] == null
      ? [] : document.data[key];
    requireValue(Array.isArray(rows), `بخش ${BACKUP_SECTION_LABELS[key] || key} در پشتیبان موجود نیست.`);
    incoming[key] = rows.map((row, index) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new Error(`${backupRowLocation(key, index)}: رکورد پشتیبان معتبر نیست.`);
      }
      return pickRow(row, key);
    });
  }
  validateAccountingData(incoming);
  const current = createAccountingBackup(state).data;
  const merged = {};
  const counts = {};
  let added = 0;
  let restored = 0;
  let conflicts = 0;
  const addedPartnerSettlements = [];
  for (const key of Object.keys(BACKUP_FIELDS)) {
    merged[key] = (state[key] || []).map((row) => ({ ...row }));
    const existing = new Map(current[key].map((row) => [row.id, row]));
    // Use explicit journals; collection order is not the storage contract.
    const queueKey = {
      records: 'pendingRecordDeletes', remittances: 'pendingRemittanceDeletes',
      partnerTransactions: 'pendingPartnerTransactionDeletes', sarafTransactions: 'pendingSarafTransactionDeletes',
      dailyTransactions: 'pendingDailyTransactionDeletes', customerInvoices: 'pendingCustomerInvoiceDeletes',
      remittanceReceipts: 'pendingRemittanceReceiptDeletes',
    }[key];
    const journal = new Set(queueKey ? state[queueKey] || [] : []);
    counts[key] = { added: 0, conflicts: 0, skipped: 0 };
    for (const row of incoming[key]) {
      const match = existing.get(row.id);
      if (restorePendingDeletes && journal.has(row.id)) {
        if (match) {
          if (comparable(match) !== comparable(row)) {
            conflicts += 1;
            counts[key].conflicts += 1;
          } else counts[key].skipped += 1;
          continue;
        }
        merged[key].push(key === 'localAuditEvents' ? { ...row } : { ...row, _pending_sync: true });
        added += 1;
        restored += 1;
        counts[key].added += 1;
        counts[key].restored = (counts[key].restored || 0) + 1;
        if (key === 'dailyTransactions' && row.transaction_type === 'partner_settlement') {
          addedPartnerSettlements.push(row);
        }
        continue;
      }
      if (match || journal.has(row.id)) {
        if (journal.has(row.id) || comparable(match) !== comparable(row)) {
          conflicts += 1;
          counts[key].conflicts += 1;
        } else counts[key].skipped += 1;
        continue;
      }
      merged[key].push(key === 'localAuditEvents' ? { ...row } : { ...row, _pending_sync: true });
      added += 1;
      counts[key].added += 1;
      if (key === 'dailyTransactions' && row.transaction_type === 'partner_settlement') {
        addedPartnerSettlements.push(row);
      }
    }
  }
  validateAccountingData(createAccountingBackup(merged).data);
  // A merge cannot introduce an extra partner payout beyond the recorded share.
  const linkedProfit = merged.records.filter((row) => row.remittance_id).reduce((total, row) => total +
    ['truck_commission', 'license_fee', 'driver_balance', 'loading_cost'].reduce((sum, key) => sum + (Number(row[key]) || 0), 0) -
    ['border_expense', 'staff_expense', 'unloading_expense'].reduce((sum, key) => sum + (Number(row[key]) || 0), 0), 0);
  const newDaily = merged.dailyTransactions.filter((row) => !(state.dailyTransactions || []).some((old) => old.id === row.id));
  for (const row of newDaily.filter((item) => item.transaction_type === 'partner_settlement')) {
    const partner = merged.partners.find((item) => item.id === row.partner_id);
    const balance = calculatePartnerSettlementBalance(linkedProfit, partner, merged.dailyTransactions);
    requireValue(balance.outstanding + balance.drawn >= -0.005,
      'تسویه‌های ادغام‌شده از سهم شریک بیشتر می‌شود.');
  }
  const vehiclesById = new Map(incoming.records.map((row) => [String(row.id), row]));
  const partnersById = new Map(incoming.partners.map((row) => [String(row.id), row]));
  const payoutGroups = new Map();
  for (const row of addedPartnerSettlements) {
    const payoutId = String(row.payout_group_id || row.id);
    if (!payoutGroups.has(payoutId)) payoutGroups.set(payoutId, []);
    payoutGroups.get(payoutId).push(row);
  }
  const payoutSplits = [...payoutGroups].map(([id, rows]) => {
    const primary = rows[0];
    const allocations = rows.flatMap((row) => {
      if (Array.isArray(row.vehicle_allocations) && row.vehicle_allocations.length) {
        return row.vehicle_allocations.map((allocation) => ({
          vehicleId: String(allocation.vehicle_id),
          amount: Number(allocation.amount),
        }));
      }
      return row.vehicle_id
        ? [{ vehicleId: String(row.vehicle_id), amount: Number(row.amount) }]
        : [];
    }).map((allocation) => ({
      ...allocation,
      vehicleLabel: String(vehiclesById.get(allocation.vehicleId)?.plate_number || 'پلاک موتر درج نشده'),
    }));
    return {
      id,
      description: String(primary.description || ''),
      transactionDate: String(primary.transaction_date || ''),
      partnerName: String(partnersById.get(String(primary.partner_id))?.name || 'شریک'),
      amount: rows.reduce((sum, row) => sum + Number(row.amount || 0), 0),
      allocations,
    };
  });
  const pendingDeletes = restorePendingDeletes
    ? Object.fromEntries(BACKUP_DELETE_QUEUES.map((key) => [key, []]))
    : null;
  const cancelledDeleteCount = restorePendingDeletes
    ? BACKUP_DELETE_QUEUES.reduce((sum, key) => sum + new Set(state[key] || []).size, 0)
    : 0;
  return { merged, counts, added, restored, conflicts, payoutSplits, pendingDeletes, cancelledDeleteCount };
}
