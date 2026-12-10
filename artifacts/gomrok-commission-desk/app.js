import { requireAuthorizedUser, signOutAndReturnToLogin } from "./auth.js";
import { supabase } from "./supabase-client.js";
import { createExcelService } from "./excel-service.js";
import {
  createRemittanceSummaryIndex,
  calculateRemittanceSummary,
  calculateRemittanceTotals,
  normalizeRemittanceNumber,
} from "./remittance-domain.js";
import {
  createRemittanceCashPositionIndex,
  calculateRemittanceCashPeriodReports,
} from "./remittance-cash-domain.js";
import {
  createSavedDateRange,
  normalizeSavedDateRanges,
  removeSavedDateRange,
  renameSavedDateRange,
} from "./saved-date-ranges-domain.js";
import {
  createRemittanceCashPeriodExcelRows,
  renderRemittanceCashPeriodReportRows,
} from './remittance-cash-report.js';
import {
  DEFAULT_PARTNERS,
  buildPartnerReport,
  createCustomPeriod,
  filterTransactionsByDateRange,
  formatReportDate,
  getCurrentPeriods,
  parseReportDate,
  reportDateToISO,
  summarizePartnerTransactions,
} from "./partner-domain.js";
import { serializePartnerStatementCsv } from "./partner-statement-export.js";
import { createTrainingService } from './training-service.js';
import {
  calculateSarafLedger,
  calculateSarafLedgerByCurrency,
  getRemittanceSarafDeduction,
  getSarafRepaymentLimit,
} from "./saraf-domain.js";
import {
  calculateCashDrawerPosition,
  calculateDailyLedgerSummary,
  getExpensePaymentSource,
  calculatePartnerSettlementBalance,
  isPartnerSettlementAllowed,
  groupPartnerSettlementRows,
} from "./daily-ledger-domain.js";
import {
  getBorderAdvanceBalance,
  getBorderAdvanceBalances,
  isBorderAdvanceSettlementAllowed,
} from './border-advance-domain.js';
import {
  allocatePartnerSettlementProportionally,
  buildFullPartnerSettlementPlan,
  calculateVehicleSettlementBalances,
  getPartnerSettlementVehicleAllocations,
} from './partner-settlement-allocation-domain.js';
import {
  calculateCustomerAccountSummary,
  calculateInvoicePaymentSummary,
  isCustomerPaymentAllowed,
} from "./customer-domain.js";
import { createCustomerService } from './customer-service.js';
import {
  buildLedgerDrilldownHref,
  filterDailyLedgerRows,
  filterRemittanceRows,
  filterSarafLedgerRows,
} from './ledger-drilldown-domain.js';
import { createSettlementService } from './settlement-service.js';
import { createAdminService } from './admin-service.js';
import { hasPermission } from './access-domain.js';
import { createClearanceTrackingService } from './clearance-tracking-service.js';
import { createClearanceTrackingView } from './clearance-tracking-view.js';
import {
  fetchAllRows,
  hasSyncedParent,
  markSyncConflict,
  mergeSyncedRows,
  mergeSyncedRowsPreservingLocal,
  normalizeSyncDate,
  normalizeSyncRevision,
  uploadQueuedRow,
} from './sync-utils.js';
import {
  describePendingParent,
  describeSyncFailure,
  hasRemittanceReceipts,
} from './sync-diagnostic-domain.js';
import {
  findApprovedBrokenLinkCandidates,
  findRepairableBrokenLinkReferences,
  brokenLinkReferenceKey,
  normalizeBrokenLinkParentId,
  relinkApprovedBrokenLinkGroup,
  unlinkApprovedBrokenLinks,
} from './broken-link-repair-domain.js';
import { collectSyncConflicts, createSyncConflictUI } from './sync-conflict-ui.js';
import { computeVehicleValues, prepareVehicleEdit } from './vehicle-domain.js';
import { getTodayISO, formatShamsiInput, toEnglishDigits } from './shamsi-calendar-domain.js';
import { registerOfflineShell } from './offline-shell.js';
import { getDateFieldController } from './shamsi-date-fields.js';
import { writeStorageAtomically } from './storage-domain.js';

/**
 * Gomrok Truck Commission Desk - Core Application
 * Handles:
 * - LocalStorage CRUD & Offline first capability
 * - Excel Workbook Import (.xlsx) matching 'موترها' sheet, headers, ignoring example row, Jalali date preservation
 * - Duplicate handling (plate_number, pre_entry_date, customer_name, remittance_number updates existing)
 * - Calculation rules:
 *   Remittance = truck commission + license fee + driver balance + loading cost
 *   Total expenses = border expense + staff expense + unloading expense
 *   Net profit = remittance - direct vehicle expenses - actual linked daily expenses
 *   Stage derivation based on latest completed date; remittance_date => 'حواله شد'
 * - Export to 'gomrok-commission-trucks.xlsx'
 * - Authorized Supabase sync (truck_commissions and remittances tables)
 * - Service worker registration for PWA offline support
 */

// Application State
const state = {
  records: [],
  remittances: [],
  partners: DEFAULT_PARTNERS.map((partner) => ({ ...partner })),
  partnerTransactions: [],
  pendingPartnerTransactionDeletes: [],
  sarafTransactions: [],
  pendingSarafTransactionDeletes: [],
  dailyTransactions: [],
  pendingDailyTransactionDeletes: [],
  customerInvoices: [],
  pendingCustomerInvoiceDeletes: [],
  remittanceReceipts: [],
  pendingRemittanceReceiptDeletes: [],
  clearanceTrackingCases: [],
  partnerReportMode: 'month',
  partnerCustomStart: '',
  partnerCustomEnd: '',
  remittanceCashPeriodStart: '',
  remittanceCashPeriodEnd: '',
  remittanceCashPeriod: null,
  remittanceCashSavedPeriods: [],
  selectedRemittanceCashSavedPeriodId: '',
  filteredRecords: [],
  supabaseClient: supabase,
  user: null,
  pendingRemittanceDeletes: [],
  pendingRecordDeletes: [],
  localAuditEvents: [],
  syncInFlight: null,
  restoreInProgress: false,
  localStorageFailedKeys: new Set(),
};
let activeAppView = 'dashboard';
let activePartnerSettlementReconciliationId = '';
let selectedPartnerSettlementVehicleIds = new Set();
let dailySettlementSaveInProgress = false;
let fullPartnerSettlementPreviewVisible = false;
let brokenLinkRepairCandidates = {
  groups: [],
  dailyVehicleLinks: [],
  sarafRemittanceLinks: [],
  invoicePaymentLinks: [],
  total: 0,
  unlinkableTotal: 0,
};
let brokenLinkRepairStatus = '';
let brokenLinkRepairRefreshSequence = 0;
let brokenLinkRepairInFlight = null;
let brokenLinkRepairQueuedSync = null;

// Storage Keys
const STORAGE_KEYS = {
  RECORDS: 'gomrok_records',
  RECORD_DELETES: 'gomrok_record_deletes',
  REMITTANCES: 'gomrok_remittances',
  REMITTANCE_DELETES: 'gomrok_remittance_deletes',
  AUDIT_EVENTS: 'gomrok_audit_events',
  PARTNERS: 'gomrok_partners',
  PARTNER_TRANSACTIONS: 'gomrok_partner_transactions',
  PARTNER_TRANSACTION_DELETES: 'gomrok_partner_transaction_deletes',
  SARAF_TRANSACTIONS: 'gomrok_saraf_transactions',
  SARAF_TRANSACTION_DELETES: 'gomrok_saraf_transaction_deletes',
  DAILY_TRANSACTIONS: 'gomrok_daily_transactions',
  DAILY_TRANSACTION_DELETES: 'gomrok_daily_transaction_deletes',
  CUSTOMER_INVOICES: 'gomrok_customer_invoices',
  CUSTOMER_INVOICE_DELETES: 'gomrok_customer_invoice_deletes',
  REMITTANCE_RECEIPTS: 'gomrok_remittance_receipts',
  REMITTANCE_RECEIPT_DELETES: 'gomrok_remittance_receipt_deletes',
  REMITTANCE_CASH_SAVED_PERIODS: 'gomrok_remittance_cash_saved_periods',
  CLEARANCE_TRACKING_CASES: 'gomrok_clearance_tracking_cases',
};
const LOCAL_STORAGE_GROUPS = {
  records: () => ({
    [STORAGE_KEYS.RECORDS]: state.records,
    [STORAGE_KEYS.RECORD_DELETES]: state.pendingRecordDeletes,
  }),
  remittances: () => ({
    [STORAGE_KEYS.REMITTANCES]: state.remittances,
    [STORAGE_KEYS.REMITTANCE_DELETES]: state.pendingRemittanceDeletes,
  }),
  partners: () => ({
    [STORAGE_KEYS.PARTNERS]: state.partners,
    [STORAGE_KEYS.PARTNER_TRANSACTIONS]: state.partnerTransactions,
    [STORAGE_KEYS.PARTNER_TRANSACTION_DELETES]: state.pendingPartnerTransactionDeletes,
  }),
  saraf: () => ({
    [STORAGE_KEYS.SARAF_TRANSACTIONS]: state.sarafTransactions,
    [STORAGE_KEYS.SARAF_TRANSACTION_DELETES]: state.pendingSarafTransactionDeletes,
  }),
  daily: () => ({
    [STORAGE_KEYS.DAILY_TRANSACTIONS]: state.dailyTransactions,
    [STORAGE_KEYS.DAILY_TRANSACTION_DELETES]: state.pendingDailyTransactionDeletes,
  }),
  customers: () => ({
    [STORAGE_KEYS.CUSTOMER_INVOICES]: state.customerInvoices,
    [STORAGE_KEYS.CUSTOMER_INVOICE_DELETES]: state.pendingCustomerInvoiceDeletes,
  }),
  settlements: () => ({
    [STORAGE_KEYS.REMITTANCE_RECEIPTS]: state.remittanceReceipts,
    [STORAGE_KEYS.REMITTANCE_RECEIPT_DELETES]: state.pendingRemittanceReceiptDeletes,
  }),
  tracking: () => ({
    [STORAGE_KEYS.CLEARANCE_TRACKING_CASES]: state.clearanceTrackingCases,
  }),
};
const STORAGE_STATE_PROPERTIES = {
  [STORAGE_KEYS.RECORDS]: 'records',
  [STORAGE_KEYS.RECORD_DELETES]: 'pendingRecordDeletes',
  [STORAGE_KEYS.REMITTANCES]: 'remittances',
  [STORAGE_KEYS.REMITTANCE_DELETES]: 'pendingRemittanceDeletes',
  [STORAGE_KEYS.AUDIT_EVENTS]: 'localAuditEvents',
  [STORAGE_KEYS.PARTNERS]: 'partners',
  [STORAGE_KEYS.PARTNER_TRANSACTIONS]: 'partnerTransactions',
  [STORAGE_KEYS.PARTNER_TRANSACTION_DELETES]: 'pendingPartnerTransactionDeletes',
  [STORAGE_KEYS.SARAF_TRANSACTIONS]: 'sarafTransactions',
  [STORAGE_KEYS.SARAF_TRANSACTION_DELETES]: 'pendingSarafTransactionDeletes',
  [STORAGE_KEYS.DAILY_TRANSACTIONS]: 'dailyTransactions',
  [STORAGE_KEYS.DAILY_TRANSACTION_DELETES]: 'pendingDailyTransactionDeletes',
  [STORAGE_KEYS.CUSTOMER_INVOICES]: 'customerInvoices',
  [STORAGE_KEYS.CUSTOMER_INVOICE_DELETES]: 'pendingCustomerInvoiceDeletes',
  [STORAGE_KEYS.REMITTANCE_RECEIPTS]: 'remittanceReceipts',
  [STORAGE_KEYS.REMITTANCE_RECEIPT_DELETES]: 'pendingRemittanceReceiptDeletes',
  [STORAGE_KEYS.REMITTANCE_CASH_SAVED_PERIODS]: 'remittanceCashSavedPeriods',
  [STORAGE_KEYS.CLEARANCE_TRACKING_CASES]: 'clearanceTrackingCases',
};
const SUPABASE_TABLE = 'truck_commissions';
const REMITTANCES_TABLE = 'remittances';
const PARTNERS_TABLE = 'partners';
const PARTNER_TRANSACTIONS_TABLE = 'partner_transactions';
const SARAF_TRANSACTIONS_TABLE = 'saraf_transactions';
const DAILY_TRANSACTIONS_TABLE = 'daily_transactions';
const CUSTOMER_INVOICES_TABLE = 'customer_invoices';
const CLEARANCE_TRACKING_TABLE = 'clearance_tracking_cases';
const VERSIONED_SYNC_TABLES = [
  SUPABASE_TABLE,
  REMITTANCES_TABLE,
  CUSTOMER_INVOICES_TABLE,
  DAILY_TRANSACTIONS_TABLE,
  PARTNER_TRANSACTIONS_TABLE,
  SARAF_TRANSACTIONS_TABLE,
];
let parentSyncFailures = [];
let ledgerSyncFailures = [];
let serverPartnerIds = new Set();
function noteParentSyncFailure(table, error) {
  const code = String(error?.code || 'SYNC_FAILED').trim().slice(0, 24);
  const detail = `${table}: ${code}`;
  if (!parentSyncFailures.includes(detail)) parentSyncFailures.push(detail);
}
function noteLedgerSyncFailure(table, error, context = '') {
  const status = Number(error?.status);
  const code = String(error?.code ||
    (Number.isInteger(status) && status >= 400 ? `HTTP_${status}` : '') ||
    (error?.localStorageWriteFailure ? 'LOCAL_STORAGE_FAILURE' : 'SYNC_FAILED'))
    .trim().slice(0, 24);
  let hint = ({
    VEHICLE_PENDING: 'موتر پیوندشده هنوز با سرور همگام نشده',
    REMITTANCE_PENDING: 'حوالهٔ پیوندشده هنوز با سرور همگام نشده',
    INVOICE_PENDING: 'فاکتور پیوندشده هنوز با سرور همگام نشده',
    PARTNER_PENDING: 'شریک پیوندشده در سرور پیدا نشد',
    BORDER_ADVANCE_PENDING: 'پیش‌پرداخت پیوندشده هنوز با سرور همگام نشده',
    BORDER_ADVANCE_MIGRATION: 'migration حساب پیش‌پرداخت سرحدی لازم است',
    PARTNER_DRAW_MIGRATION: 'migration برداشت شخصی شرکا لازم است؛ پس از migration پیش‌پرداخت سرحدی اجرا شود',
    UNSUPPORTED_CURRENCY: 'دفتر صراف فقط افغانی می‌پذیرد؛ ثبت دالری قدیمی در این دستگاه نگه‌داشته شد و همگام نشد',
  })[code] || '';
  if (code === '23503') {
    const evidence = [
      error?.constraint,
      error?.details,
      error?.message,
    ].filter(Boolean).join(' ').toLowerCase();
    const foreignKeyHints = [
      ['customer_invoice_id', 'پیوند فاکتور مشتری در سرور پیدا نشد'],
      ['funding_remittance_id', 'پیوند حوالهٔ تأمین مصرف در سرور پیدا نشد'],
      ['advance_transaction_id', 'پیوند پیش‌پرداخت در سرور پیدا نشد'],
      ['vehicle_id', 'پیوند موتر در سرور پیدا نشد'],
      ['partner_id', 'پیوند شریک در سرور پیدا نشد'],
    ];
    hint = foreignKeyHints.find(([column]) => evidence.includes(column))?.[1] ||
      'یکی از پیوندهای ثبت در سرور پیدا نشد';
  }
  const detail = `${table}: ${code}${hint ? ` (${hint})` : ''}${context ? ` — ${context}` : ''}`;
  if (!ledgerSyncFailures.includes(detail)) ledgerSyncFailures.push(detail);
}
function labelLedgerSyncFailure(label, table) {
  const details = ledgerSyncFailures.filter((detail) => detail.startsWith(`${table}:`));
  return details.length ? `${label} (${details.join('، ')})` : label;
}
const SYNC_CONFLICT_TABLES = {
  records: { table: SUPABASE_TABLE, save: saveLocalRecords },
  remittances: { table: REMITTANCES_TABLE, save: saveLocalRemittances },
  customerInvoices: { table: CUSTOMER_INVOICES_TABLE, save: saveLocalCustomerData },
  dailyTransactions: { table: DAILY_TRANSACTIONS_TABLE, save: saveLocalDailyData },
  partnerTransactions: { table: PARTNER_TRANSACTIONS_TABLE, save: saveLocalPartnerData },
  sarafTransactions: { table: SARAF_TRANSACTIONS_TABLE, save: saveLocalSarafData },
  remittanceReceipts: { table: 'remittance_receipts', save: saveLocalRemittanceReceipts },
};
const PERSONAL_PARTNER_ID = DEFAULT_PARTNERS[0].id;
const customerService = createCustomerService({
  state, createLocalId, isUuid, getTodayInputDate, formatNumber, formatReportDate, escapeHtml,
  saveLocalCustomerData, render, showToast, syncWithSupabase, ensurePermission, recordAudit,
  setAppView, resetDailyTransactionForm, updateDailyTransactionForm,
  applyPermissions: () => applyAppPermissions(),
});
const {
  renderCustomerAccounts, renderCustomerVehicleOptions, renderDailyInvoiceOptions, updateDailyInvoiceHint,
  handleCustomerVehicleChange, handleCustomerInvoiceSubmit, handleCustomerInvoiceAction,
  resetCustomerInvoiceForm, getCustomerInvoiceExcelData,
} = customerService;
const excelService = createExcelService({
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
  getDailyCashDrawerExcelData,
  getCustomerInvoiceExcelData,
  allowEmptyExport: () => activeAppView === 'daily',
  saveLocalSarafData,
  saveLocalDailyData,
  saveLocalCustomerData,
  saveLocalPartnerData,
  ensurePermission,
  recordAudit,
  storageKeys: STORAGE_KEYS,
  saveAllData,
});
const adminService = createAdminService({
  state, storageKeys: STORAGE_KEYS, render, saveAllData, showToast, syncWithSupabase, escapeHtml, ensurePermission,
  recomputeRecords: () => { state.records = state.records.map(computeRecordValues); refreshRemittanceTotals(); },
});
function applyAppPermissions() {
  adminService.applyPermissions();
  if (document.getElementById('settingsModal')?.classList.contains('open')) {
    renderBrokenLinkRepairPanel();
  } else {
    updateBrokenLinkRepairPanel();
  }
}
const trainingService = createTrainingService();
const settlementService = createSettlementService({
  state, createLocalId, isUuid, formatNumber, formatReportDate, escapeHtml, saveLocalRemittanceReceipts,
  ensurePermission, recordAudit, renderAll: render, syncWithSupabase, setAppView, showToast, getTodayInputDate,
  applyPermissions: () => applyAppPermissions(),
});
let clearanceTrackingView;
const clearanceTrackingService = createClearanceTrackingService({
  state,
  saveLocal: saveLocalClearanceTrackingCases,
  render: () => {
    if (activeAppView === 'tracking') clearanceTrackingView?.render();
  },
  createId: createLocalId,
  canManage: () => hasPermission(state.user, 'write'),
});
clearanceTrackingView = createClearanceTrackingView({
  root: document.getElementById('clearanceTrackingRoot'),
  getVehicles: () => state.records,
  getCases: () => state.clearanceTrackingCases,
  saveCase: async (vehicleId, fields) => {
    const previous = state.clearanceTrackingCases.find((item) => String(item.vehicle_id) === String(vehicleId));
    const result = await clearanceTrackingService.saveCase(vehicleId, fields);
    const current = state.clearanceTrackingCases.find((item) => String(item.vehicle_id) === String(vehicleId));
    if (result.ok && current) {
      adminService.recordAudit(previous ? 'UPDATE' : 'INSERT', 'clearance_tracking_cases', current, previous);
    }
    return result;
  },
  enablePublicTracking: (vehicleId) => clearanceTrackingService.enablePublicTracking(vehicleId),
  getPublicUrl: (code) => {
    const url = new URL('./track.html', location.href);
    url.searchParams.set('code', String(code || ''));
    return url.href;
  },
  toEnglishDigits,
  escapeHtml,
  onSync: () => clearanceTrackingService.sync({ force: true }),
  canManage: () => hasPermission(state.user, 'write'),
  getSyncStatus: () => clearanceTrackingService.getLastSyncError(),
  resolveConflict: (caseId, choice) => clearanceTrackingService.resolveConflict(caseId, choice),
  getActivity: (caseId) => clearanceTrackingService.getActivity(caseId),
});
const syncConflictUI = createSyncConflictUI({
  getConflicts: () => collectSyncConflicts(state),
  onResolve: resolveSyncConflict,
  formatValue: formatSyncConflictValue,
  showToast,
});
syncConflictUI.refresh();

function ensurePermission(permission = 'write') {
  if (hasPermission(state.user, permission)) return true;
  showToast('برای این عملیات دسترسی کافی ندارید؛ با مدیر تماس بگیرید.', 'error');
  return false;
}

function recordAudit(...args) {
  adminService.recordAudit(...args);
}

function saveAllData(extraEntries = {}) {
  persistLocalData(...Object.keys(LOCAL_STORAGE_GROUPS), extraEntries);
}

function persistLocalData(...groupsAndExtras) {
  const entries = Object.assign({}, ...groupsAndExtras.map((item) =>
    typeof item === 'string' ? LOCAL_STORAGE_GROUPS[item]() : item));
  try {
    writeStorageAtomically(localStorage, Object.fromEntries(
      Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)])));
    for (const key of Object.keys(entries)) state.localStorageFailedKeys.delete(key);
    adminService.scheduleStorageEstimateCheck();
  } catch (error) {
    for (const key of Object.keys(entries)) state.localStorageFailedKeys.add(key);
    for (const key of Object.keys(entries)) {
      const property = STORAGE_STATE_PROPERTIES[key];
      const saved = localStorage.getItem(key);
      if (property) {
        if (saved == null) {
          state[property] = property === 'partners' ? DEFAULT_PARTNERS.map((partner) => ({ ...partner })) : [];
        } else {
          try { state[property] = JSON.parse(saved); } catch { /* Keep the in-memory value if prior data is malformed. */ }
        }
      }
    }
    const recoveryMessage = error.storageRollbackError
      ? 'ذخیره ناموفق بود و بازگردانی کامل نشد؛ داده‌ها را بررسی کنید و صفحه را نبندید. اکنون پشتیبان بگیرید.'
      : error.storageQuotaExceeded
        ? 'ذخیره نشد و ثبت در صف ارسال نیست؛ دادهٔ قبلی حفظ شد. پیش از ادامه پشتیبان بگیرید و فضای دستگاه را خالی کنید.'
        : 'ذخیرهٔ محلی ناموفق بود؛ ثبت در صف ارسال نیست و دادهٔ قبلی حفظ شد. پیش از ادامه پشتیبان بگیرید.';
    showToast(
      recoveryMessage,
      'error',
      { label: 'دریافت پشتیبان', onClick: () => adminService.downloadBackupAfterStorageFailure() },
    );
    throw error;
  }
}

function saveRecordsAndRemittances() {
  persistLocalData('records', 'remittances');
}

// Initialize only after the shared Supabase Auth guard approves this user.
async function initializeApp() {
  const user = await requireAuthorizedUser();
  if (!user) return;
  state.user = user;
  loadLocalRecords();
  loadLocalRemittances();
  loadLocalPartnerData();
  loadLocalSarafData();
  loadLocalDailyData();
  loadLocalCustomerData();
  loadLocalRemittanceReceiptData();
  loadLocalClearanceTrackingCases();
  loadLocalRemittanceCashSavedPeriods();
  adminService.load();
  loadSettings();
  checkSupabaseSession(user);
  registerServiceWorker();
  setupEventListeners();
  adminService.setup();
  render();
  // Other authorized sessions can change shared balances while this tab is open.
  window.addEventListener('online', () => syncWithSupabase());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncWithSupabase();
  });
  setInterval(() => { if (!document.hidden && navigator.onLine) syncWithSupabase(); }, 60000);
  const initialSync = syncWithSupabase();
  if (activeAppView === 'tracking') {
    initialSync
      .then(() => clearanceTrackingService.sync({ force: true }))
      .then(() => clearanceTrackingView.render())
      .catch(() => clearanceTrackingView.render());
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeApp, { once: true });
} else {
  initializeApp();
}

// Register Service Worker
function registerServiceWorker() {
  registerOfflineShell();
}

// Storage Management
function loadSettings() {
  const split = getPartnerSplit();
  document.getElementById('inpPartnerShare1').value = split.p1;
  document.getElementById('inpPartnerShare2').value = split.p2;
  document.getElementById('inpPartnerShare3').value = split.p3;
}

function getPartnerSplit() {
  return {
    p1: Number(state.partners.find((partner) => partner.id === PERSONAL_PARTNER_ID)?.share_percent) || 52,
    p2: Number(state.partners.find((partner) => partner.id === DEFAULT_PARTNERS[1].id)?.share_percent) || 42,
    p3: Number(state.partners.find((partner) => partner.id === DEFAULT_PARTNERS[2].id)?.share_percent) || 6,
  };
}

function loadLocalRecords() {
  try {
    const deleted = JSON.parse(localStorage.getItem(STORAGE_KEYS.RECORD_DELETES) || '[]');
    state.pendingRecordDeletes = Array.isArray(deleted) ? deleted : [];
    const raw = localStorage.getItem(STORAGE_KEYS.RECORDS);
    if (raw) {
      const savedRecords = JSON.parse(raw);
      state.records = Array.isArray(savedRecords) ? savedRecords.map(migrateStoredRecord) : [];
      state.records.forEach(record => {
        if (isBuiltInSampleRecord(record)) record.is_sample_record = true;
      });
      if (JSON.stringify(state.records) !== raw) saveLocalRecords();
    } else {
      // Start clean; records are entered by the team or imported from their workbook.
      state.records = [];
    }
  } catch (e) {
    console.error('Failed to load records', e);
    if (e?.localStorageWriteFailure) return;
    state.records = [];
  }
}

function migrateStoredRecord(record) {
  const legacyDriverHold = Number(record.driver_hold) || 0;
  const migrated = {
    ...record,
    container_number: record.container_number ?? '',
    license_fee: record.license_fee ?? record.permit_fee ?? 0,
    driver_balance: record.driver_balance ?? (
      (Number(record.clearance_amount ?? record.clearance_cost) || 0) +
      (record.driver_hold_included ? legacyDriverHold : 0)
    ),
    unloading_expense: record.unloading_expense ?? record.driver_hold ?? 0,
  };
  return computeRecordValues(migrated);
}

function isBuiltInSampleRecord(record) {
  return String(record.id || '').startsWith('rec-') &&
    record.plate_number === '۴۲۸۷۹ کابل' &&
    record.customer_name === 'شرکت تجارتی پامیر' &&
    record.pre_entry_date === '۱۴۰۳/۰۷/۱۰' &&
    record.remittance_number === 'H-1045' &&
    Number(record.net_profit) === 50500 &&
    record.notes === 'ترخیص و حواله بدون تاخیر اجرا شد.';
}

function saveLocalRecords() {
  persistLocalData('records');
}

function createLocalId() {
  return globalThis.crypto?.randomUUID?.() || `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
}

function getTodayInputDate() {
  return getTodayISO();
}

function saveLocalRemittances() {
  persistLocalData('remittances');
}

function loadLocalRemittances() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.REMITTANCES);
    state.remittances = saved ? JSON.parse(saved) : [];
    if (!Array.isArray(state.remittances)) state.remittances = [];
    const deleted = JSON.parse(localStorage.getItem(STORAGE_KEYS.REMITTANCE_DELETES) || '[]');
    state.pendingRemittanceDeletes = Array.isArray(deleted) ? deleted : [];

    // Upgrade older browser data by grouping cars with the same legacy number.
    const byNumber = new Map(state.remittances.map((remittance) => [
      normalizeRemittanceNumber(remittance.remittance_number), remittance,
    ]));
    let changed = false;
    for (const record of state.records) {
      if (record.remittance_id || !record.remittance_number?.trim()) continue;
      const key = normalizeRemittanceNumber(record.remittance_number);
      let remittance = byNumber.get(key);
      if (!remittance) {
        remittance = {
          id: createLocalId(),
          remittance_number: record.remittance_number.trim(),
          remittance_date: record.remittance_date || '',
          sender_name: '',
          receiver_name: '',
          total_amount: 0,
          notes: '',
          is_sample_record: Boolean(record.is_sample_record),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        byNumber.set(key, remittance);
        state.remittances.push(remittance);
      }
      record.remittance_id = remittance.id;
      record.remittance_number = remittance.remittance_number;
      record.remittance_date = remittance.remittance_date || record.remittance_date || '';
      remittance.total_amount = (Number(remittance.total_amount) || 0) + (Number(record.remittance) || 0);
      changed = true;
    }
    refreshRemittanceTotals();
    if (changed) {
      saveRecordsAndRemittances();
    }
  } catch (error) {
    console.error('Failed to load remittances', error);
    if (error?.localStorageWriteFailure) return;
    state.remittances = [];
  }
}

function loadLocalPartnerData() {
  try {
    const savedPartners = JSON.parse(localStorage.getItem(STORAGE_KEYS.PARTNERS) || '[]');
    state.partners = DEFAULT_PARTNERS.map((partner) => {
      const saved = Array.isArray(savedPartners) && savedPartners.find((item) => item.id === partner.id);
      return { ...partner, ...(saved || {}), share_percent: partner.share_percent, name: partner.name };
    });
    const savedTransactions = JSON.parse(localStorage.getItem(STORAGE_KEYS.PARTNER_TRANSACTIONS) || '[]');
    state.partnerTransactions = Array.isArray(savedTransactions) ? savedTransactions : [];
    const pendingDeletes = JSON.parse(localStorage.getItem(STORAGE_KEYS.PARTNER_TRANSACTION_DELETES) || '[]');
    state.pendingPartnerTransactionDeletes = Array.isArray(pendingDeletes) ? pendingDeletes : [];
  } catch (error) {
    console.error('Failed to load partner data', error);
    if (error?.localStorageWriteFailure) return;
    state.partners = DEFAULT_PARTNERS.map((partner) => ({ ...partner }));
    state.partnerTransactions = [];
    state.pendingPartnerTransactionDeletes = [];
  }
}

function saveLocalPartnerData() {
  persistLocalData('partners');
}

function loadLocalSarafData() {
  try {
    const transactions = JSON.parse(localStorage.getItem(STORAGE_KEYS.SARAF_TRANSACTIONS) || '[]');
    const pendingDeletes = JSON.parse(localStorage.getItem(STORAGE_KEYS.SARAF_TRANSACTION_DELETES) || '[]');
    state.sarafTransactions = Array.isArray(transactions) ? transactions : [];
    state.pendingSarafTransactionDeletes = Array.isArray(pendingDeletes) ? pendingDeletes : [];
  } catch (error) {
    console.error('Failed to load saraf data', error);
    if (error?.localStorageWriteFailure) return;
    state.sarafTransactions = [];
    state.pendingSarafTransactionDeletes = [];
  }
}

function saveLocalSarafData() {
  persistLocalData('saraf');
}

function loadLocalDailyData() {
  try {
    const transactions = JSON.parse(localStorage.getItem(STORAGE_KEYS.DAILY_TRANSACTIONS) || '[]');
    const pendingDeletes = JSON.parse(localStorage.getItem(STORAGE_KEYS.DAILY_TRANSACTION_DELETES) || '[]');
    state.dailyTransactions = Array.isArray(transactions) ? transactions.map((transaction) => {
      if (transaction.transaction_type !== 'partner_settlement' || transaction.payout_group_id) return transaction;
      return { ...transaction, payout_group_id: String(transaction.id), _pending_sync: true };
    }) : [];
    state.pendingDailyTransactionDeletes = Array.isArray(pendingDeletes) ? pendingDeletes : [];
  } catch (error) {
    console.error('Failed to load daily ledger data', error);
    if (error?.localStorageWriteFailure) return;
    state.dailyTransactions = [];
    state.pendingDailyTransactionDeletes = [];
  }
}

function saveLocalDailyData() {
  persistLocalData('daily');
}

function loadLocalCustomerData() {
  try {
    const invoices = JSON.parse(localStorage.getItem(STORAGE_KEYS.CUSTOMER_INVOICES) || '[]');
    const pendingDeletes = JSON.parse(localStorage.getItem(STORAGE_KEYS.CUSTOMER_INVOICE_DELETES) || '[]');
    state.customerInvoices = Array.isArray(invoices) ? invoices : [];
    state.pendingCustomerInvoiceDeletes = Array.isArray(pendingDeletes) ? pendingDeletes : [];
  } catch (error) {
    console.error('Failed to load customer account data', error);
    if (error?.localStorageWriteFailure) return;
    state.customerInvoices = [];
    state.pendingCustomerInvoiceDeletes = [];
  }
}

function saveLocalCustomerData() {
  persistLocalData('customers');
}

function loadLocalRemittanceReceiptData() {
  try {
    const rows = JSON.parse(localStorage.getItem(STORAGE_KEYS.REMITTANCE_RECEIPTS) || '[]');
    const pendingDeletes = JSON.parse(localStorage.getItem(STORAGE_KEYS.REMITTANCE_RECEIPT_DELETES) || '[]');
    state.remittanceReceipts = Array.isArray(rows) ? rows : [];
    state.pendingRemittanceReceiptDeletes = Array.isArray(pendingDeletes) ? pendingDeletes : [];
  } catch (error) {
    console.error('Failed to load remittance receipt data', error);
    if (error?.localStorageWriteFailure) return;
    state.remittanceReceipts = [];
    state.pendingRemittanceReceiptDeletes = [];
  }
}

function saveLocalRemittanceReceipts() {
  persistLocalData('settlements');
}

function loadLocalClearanceTrackingCases() {
  try {
    const rows = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLEARANCE_TRACKING_CASES) || '[]');
    state.clearanceTrackingCases = Array.isArray(rows)
      ? rows.filter((row) => row && typeof row === 'object' && typeof row.id === 'string')
      : [];
  } catch (error) {
    console.error('Failed to load local clearance tracking cases', error);
    if (error?.localStorageWriteFailure) return;
    state.clearanceTrackingCases = [];
  }
}

function saveLocalClearanceTrackingCases() {
  persistLocalData('tracking');
}

function loadLocalRemittanceCashSavedPeriods() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.REMITTANCE_CASH_SAVED_PERIODS);
    state.remittanceCashSavedPeriods = normalizeSavedDateRanges(raw ? JSON.parse(raw) : []);
  } catch (error) {
    console.error('Failed to load saved remittance cash periods', error);
    if (error?.localStorageWriteFailure) return;
    state.remittanceCashSavedPeriods = [];
  }
}

// Business Logic Calculations
function computeRecordValues(data) {
  return computeVehicleValues(data, getRemittanceById(data.remittance_id));
}

function getRemittanceById(id) {
  return state.remittances.find((remittance) => String(remittance.id) === String(id)) || null;
}

function resolveRemittanceForRecord(record) {
  const linked = record.remittance_id ? getRemittanceById(record.remittance_id) : null;
  if (linked && isUuid(linked.id) && linked._pending_sync === false && !linked._sync_conflict) {
    return { remittance: linked };
  }

  const number = normalizeRemittanceNumber(record.remittance_number || linked?.remittance_number);
  const matches = number
    ? state.remittances.filter((remittance) =>
      isUuid(remittance.id) &&
      remittance._pending_sync === false &&
      !remittance._sync_conflict &&
      normalizeRemittanceNumber(remittance.remittance_number) === number)
    : [];
  if (matches.length === 1) {
    const remittance = matches[0];
    if (String(record.remittance_id || '') !== String(remittance.id)) {
      record.remittance_id = remittance.id;
      record.remittance_number = remittance.remittance_number;
      record.remittance_date = remittance.remittance_date || record.remittance_date || '';
      record._pending_sync = true;
      saveLocalRecords();
    }
    return { remittance };
  }
  if (matches.length > 1) return { remittance: null, code: 'REMITTANCE_AMBIGUOUS' };
  if (!record.remittance_id) return { remittance: null, code: null };
  if (!linked) return { remittance: null, code: 'REMITTANCE_NOT_FOUND' };
  if (linked._sync_conflict) return { remittance: null, code: 'REMITTANCE_CONFLICT' };
  if (!isUuid(linked.id)) return { remittance: null, code: 'REMITTANCE_LOCAL_ID' };
  return { remittance: null, code: 'REMITTANCE_QUEUED' };
}

function refreshRemittanceTotals(remittanceIds = state.remittances.map((item) => item.id), { persist = true } = {}) {
  const targetIds = new Set(remittanceIds.map((id) => String(id)));
  let changed = false;
  for (const remittance of state.remittances) {
    if (!targetIds.has(String(remittance.id))) continue;
    const total = state.records
      .filter((record) => String(record.remittance_id) === String(remittance.id))
      .reduce((sum, record) => sum + (Number(record.remittance) || 0), 0);
    if (Math.abs((Number(remittance.total_amount) || 0) - total) < 0.005) continue;
    remittance.total_amount = Number(total.toFixed(2));
    remittance.updated_at = new Date().toISOString();
    remittance._pending_sync = true;
    changed = true;
  }
  if (changed && persist) saveLocalRemittances();
  return changed;
}

function setAppView(view, updateAddress = true) {
  const views = ['dashboard', 'remittances', 'ghofran', 'partners', 'training', 'saraf', 'daily', 'border', 'customers', 'settlements', 'tracking', 'history', 'guide'];
  if (!views.includes(view)) view = 'dashboard';
  const previousView = activeAppView;
  activeAppView = view;
  for (const name of views) document.getElementById(`${name}View`).hidden = name !== view;
  if (updateAddress) {
    const url = new URL(location.href);
    if (view !== 'dashboard') url.searchParams.set('view', view);
    else url.searchParams.delete('view');
    if (view !== previousView) {
      const retainedFilters = {
        daily: ['currency', 'vehicleId', 'remittanceId', 'transactionType', 'date', 'allDates'],
        border: ['currency', 'vehicleId', 'remittanceId', 'date', 'allDates'],
        saraf: ['currency', 'vehicleId', 'remittanceId'],
        remittances: ['vehicleId', 'remittanceId'],
        partners: ['partnerId'],
      }[view] || [];
      for (const key of ['currency', 'vehicleId', 'remittanceId', 'transactionType', 'category', 'date', 'allDates', 'vehicleSearch', 'partnerId']) {
        if (!retainedFilters.includes(key)) url.searchParams.delete(key);
      }
    }
    history.replaceState({}, '', url);
  }
  document.querySelectorAll('.workspace-navigation a').forEach((link) => {
    const url = new URL(link.href);
    const route = url.searchParams.get('view') || ({ 'remittances.html': 'remittances', 'partners.html': 'partners', 'saraf.html': 'saraf' }[url.pathname.split('/').pop()] || 'dashboard');
    if (route === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (updateAddress) render();
  if (view === 'tracking' && updateAddress) {
    clearanceTrackingService.sync({ force: true }).then(() => clearanceTrackingView.render());
  }
  if (view === 'history') adminService.syncHistory();
}

function getLedgerQueryParams() {
  return new URLSearchParams(location.search);
}

function getFilterValue(id, fallback = '') {
  return document.getElementById(id)?.value || fallback;
}

function persistLedgerFilters(view, values = {}, { allDates = false } = {}) {
  const url = new URL(location.href);
  url.searchParams.set('view', view);
  const allowedKeys = {
    daily: ['currency', 'vehicleId', 'remittanceId', 'transactionType', 'category', 'date', 'allDates'],
    border: ['currency', 'vehicleId', 'remittanceId', 'category', 'date', 'allDates'],
    saraf: ['currency', 'vehicleId', 'remittanceId'],
    remittances: ['vehicleId', 'remittanceId'],
  }[view] || [];
  for (const key of ['currency', 'vehicleId', 'remittanceId', 'transactionType', 'category', 'date', 'allDates', 'vehicleSearch', 'partnerId']) {
    if (!allowedKeys.includes(key)) url.searchParams.delete(key);
  }
  for (const [key, value] of Object.entries(values)) {
    if (value == null || value === '') url.searchParams.delete(key);
    else url.searchParams.set(key, String(value));
  }
  if (allDates) url.searchParams.set('allDates', '1');
  else if (Object.hasOwn(values, 'date')) {
    url.searchParams.delete('allDates');
    if (values.date) url.searchParams.set('date', values.date);
    else url.searchParams.delete('date');
  }
  history.replaceState({}, '', url);
}

function persistCurrentLedgerFilters(view) {
  const filters = getSelectedLedgerFilters(view);
  const values = {
    currency: filters.currency,
    vehicleId: filters.vehicleId,
    remittanceId: filters.remittanceId,
  };
  if (view === 'daily') values.transactionType = filters.transactionType === 'expense' ? 'expense' : '';
  if (view === 'daily' || view === 'border') values.date = filters.date;
  persistLedgerFilters(view, values, { allDates: (view === 'daily' || view === 'border') && !filters.date });
}

function getSelectedLedgerFilters(view) {
  const params = getLedgerQueryParams();
  const currencyByView = {
    daily: getFilterValue('dailyFilterCurrency', 'AFN'),
    border: getFilterValue('borderExpenseCurrencyFilter', 'AFN'),
    saraf: getFilterValue('sarafFilterCurrency', 'all'),
  };
  const vehicleByView = {
    daily: getFilterValue('dailyFilterVehicleId'),
    border: getFilterValue('borderExpenseVehicleFilter'),
    saraf: getFilterValue('sarafFilterVehicleId'),
    remittances: getFilterValue('remittanceFilterVehicleId'),
  };
  const remittanceByView = {
    daily: getFilterValue('dailyFilterRemittanceId'),
    border: getFilterValue('borderExpenseRemittanceFilter'),
    saraf: getFilterValue('sarafFilterRemittanceId'),
    remittances: getFilterValue('remittanceFilterId'),
  };
  return {
    currency: Object.hasOwn(currencyByView, view) ? currencyByView[view] : params.get('currency') || '',
    transactionType: view === 'daily' ? getFilterValue('dailyFilterType', params.get('transactionType') || 'all') : '',
    category: view === 'border' ? 'border_consumption' : params.get('category') || '',
    date: view === 'daily' ? getFilterValue('dailyFilterDate') : view === 'border' ? getFilterValue('borderExpenseFilterDate') : '',
    vehicleId: Object.hasOwn(vehicleByView, view) ? vehicleByView[view] : params.get('vehicleId') || '',
    remittanceId: Object.hasOwn(remittanceByView, view) ? remittanceByView[view] : params.get('remittanceId') || '',
  };
}

function syncLinkedFilterOptions(selectId, rows, labelFor, allLabel, queryKey) {
  const select = document.getElementById(selectId);
  if (!select) return;
  const queryValue = getLedgerQueryParams().get(queryKey) || '';
  const selected = select.value || queryValue;
  const options = (rows || [])
    .filter((row) => row?.id != null)
    .slice()
    .sort((a, b) => String(labelFor(a)).localeCompare(String(labelFor(b))))
    .map((row) => `<option value="${escapeHtml(row.id)}">${escapeHtml(labelFor(row))}</option>`)
    .join('');
  select.innerHTML = `<option value="">${escapeHtml(allLabel)}</option>${options}`;
  if ((rows || []).some((row) => String(row.id) === String(selected))) select.value = selected;
}

function syncLedgerFilterOptions(view) {
  if (view === 'daily') {
    syncLinkedFilterOptions('dailyFilterVehicleId', state.records,
      (record) => [record.plate_number, record.container_number].filter(Boolean).join(' · ') || 'موتر', 'همه موترها', 'vehicleId');
    syncLinkedFilterOptions('dailyFilterRemittanceId', state.remittances,
      (remittance) => remittance.remittance_number || 'حواله', 'همه حواله‌ها', 'remittanceId');
  } else if (view === 'border') {
    syncLinkedFilterOptions('borderExpenseVehicleFilter', state.records,
      (record) => [record.plate_number, record.container_number].filter(Boolean).join(' · ') || 'موتر', 'همه موترها', 'vehicleId');
    syncLinkedFilterOptions('borderExpenseRemittanceFilter', state.remittances,
      (remittance) => remittance.remittance_number || 'حواله', 'همه حواله‌ها', 'remittanceId');
  } else if (view === 'saraf') {
    syncLinkedFilterOptions('sarafFilterVehicleId', state.records,
      (record) => [record.plate_number, record.container_number].filter(Boolean).join(' · ') || 'موتر', 'همه موترها', 'vehicleId');
    syncLinkedFilterOptions('sarafFilterRemittanceId', state.remittances,
      (remittance) => remittance.remittance_number || 'حواله', 'همه حواله‌ها', 'remittanceId');
  } else if (view === 'remittances') {
    syncLinkedFilterOptions('remittanceFilterId', state.remittances,
      (remittance) => remittance.remittance_number || 'حواله', 'همه حواله‌ها', 'remittanceId');
    syncLinkedFilterOptions('remittanceFilterVehicleId', state.records,
      (record) => [record.plate_number, record.container_number].filter(Boolean).join(' · ') || 'موتر', 'همه موترها', 'vehicleId');
  }
}

function initializeLedgerFiltersFromUrl() {
  const params = getLedgerQueryParams();
  const view = params.get('view');
  if (view === 'daily') {
    const currency = params.get('currency');
    if (['AFN', 'USD'].includes(currency)) document.getElementById('dailyFilterCurrency').value = currency;
    if (params.get('transactionType') === 'expense') document.getElementById('dailyFilterType').value = 'expense';
    if (params.get('allDates') === '1') document.getElementById('dailyFilterDate').value = '';
    else if (params.get('date')) document.getElementById('dailyFilterDate').value = params.get('date');
  } else if (view === 'border') {
    const currency = params.get('currency');
    if (['AFN', 'USD'].includes(currency)) document.getElementById('borderExpenseCurrencyFilter').value = currency;
    if (params.get('allDates') === '1') document.getElementById('borderExpenseFilterDate').value = '';
    else if (params.get('date')) document.getElementById('borderExpenseFilterDate').value = params.get('date');
  } else if (view === 'saraf') {
    const currency = params.get('currency');
    if (['AFN', 'USD'].includes(currency)) document.getElementById('sarafFilterCurrency').value = currency;
  }
  const vehicleSearch = params.get('vehicleSearch');
  if (vehicleSearch) {
    document.getElementById('searchInput').value = vehicleSearch;
    document.getElementById('stageFilter').value = 'all';
  }
}

// Setup DOM Event Listeners
function setupEventListeners() {
  document.querySelectorAll('[data-dashboard-action="new-vehicle"]').forEach((button) => {
    button.addEventListener('click', () => document.getElementById('btnNewRecord').click());
  });
  document.querySelectorAll('.records-table th').forEach((cell) => {
    if (cell.textContent.trim() === 'عملیات') cell.classList.add('action-cell');
  });
  // Search and Filters
  document.getElementById('searchInput').addEventListener('input', () => {
    const url = new URL(location.href);
    if (url.searchParams.has('vehicleSearch')) {
      url.searchParams.delete('vehicleSearch');
      history.replaceState({}, '', url);
    }
    applyFilters();
  });
  document.getElementById('stageFilter').addEventListener('change', applyFilters);

  // Modals Open/Close
  document.getElementById('btnNewRecord').addEventListener('click', () => openRecordModal());
  document.getElementById('btnCloseRecordModal').addEventListener('click', closeRecordModal);
  document.getElementById('btnCancelRecord').addEventListener('click', closeRecordModal);
  document.getElementById('btnCreateRemittanceFromTruck').addEventListener('click', () => openRemittanceModal(null, true));
  document.getElementById('inpRemittanceId').addEventListener('change', updateModalLivePreview);
  document.getElementById('btnNewRemittance').addEventListener('click', () => openRemittanceModal());
  document.getElementById('btnCloseRemittanceModal').addEventListener('click', closeRemittanceModal);
  document.getElementById('btnCancelRemittance').addEventListener('click', closeRemittanceModal);
  document.getElementById('btnSaveRemittance').addEventListener('click', saveRemittanceFromForm);
  document.getElementById('remittancesTableBody').addEventListener('click', handleRemittanceTableAction);
  document.getElementById('recordsTableBody').addEventListener('click', (event) => {
    const button = event.target.closest('[data-record-action]');
    if (!button) return;
    const record = state.records.find((row) => row.id === button.dataset.id);
    if (!record) return;
    if (button.dataset.recordAction === 'edit') openRecordModal(record);
    if (button.dataset.recordAction === 'delete') deleteRecord(record.id);
  });
  document.getElementById('btnBackToDashboard').addEventListener('click', () => setAppView('dashboard'));
  document.getElementById('btnBackFromPartners').addEventListener('click', () => setAppView('dashboard'));
  document.getElementById('partnerSettlementHistoryFilter').addEventListener('change', (event) => {
    const url = new URL(location.href);
    url.searchParams.set('view', 'partners');
    if (event.target.value) url.searchParams.set('partnerId', event.target.value);
    else url.searchParams.delete('partnerId');
    history.replaceState({}, '', url);
    renderPartnerSettlementHistory();
  });
  document.getElementById('partnerSettlementHistoryBody').addEventListener('click', (event) => {
    const button = event.target.closest('[data-partner-settlement-reconcile]');
    if (button) openPartnerSettlementReconciliation(button.dataset.partnerSettlementReconcile);
  });
  document.getElementById('partnerSettlementReconcileVehicles').addEventListener('change', (event) => {
    const input = event.target.closest('input[data-partner-reconcile-vehicle]');
    if (!input) return;
    if (input.checked) selectedPartnerSettlementVehicleIds.add(String(input.value));
    else selectedPartnerSettlementVehicleIds.delete(String(input.value));
    renderPartnerSettlementReconciliation();
  });
  document.getElementById('btnSavePartnerSettlementReconcile')
    .addEventListener('click', savePartnerSettlementReconciliation);
  document.getElementById('btnCancelPartnerSettlementReconcile').addEventListener('click', () => {
    activePartnerSettlementReconciliationId = '';
    selectedPartnerSettlementVehicleIds = new Set();
    renderPartnerSettlementReconciliation();
  });
  document.getElementById('partnerAccountShareBalances').addEventListener('click', (event) => {
    const button = event.target.closest('[data-settle-partner]');
    if (button) openPartnerSettlement(button.dataset.settlePartner);
  });
  document.getElementById('btnPreviewFullPartnerSettlement').addEventListener('click', () => {
    if (!ensurePermission('settle')) return;
    fullPartnerSettlementPreviewVisible = true;
    renderFullPartnerSettlementPreview();
  });
  document.getElementById('btnCancelFullPartnerSettlement').addEventListener('click', () => {
    fullPartnerSettlementPreviewVisible = false;
    renderFullPartnerSettlementPreview();
  });
  document.getElementById('btnConfirmFullPartnerSettlement')
    .addEventListener('click', confirmFullPartnerSettlement);
  document.getElementById('btnBackFromSaraf').addEventListener('click', () => setAppView('dashboard'));
  document.getElementById('btnBackFromDaily').addEventListener('click', () => setAppView('dashboard'));

  document.getElementById('btnOpenSettings').addEventListener('click', openSettingsModal);
  document.getElementById('btnCloseSettingsModal').addEventListener('click', closeSettingsModal);
  document.getElementById('brokenLinkRepairBackupConfirmed').addEventListener('change', updateBrokenLinkRepairPanel);
  document.getElementById('btnUnlinkApprovedBrokenLinks').addEventListener('click', handleApprovedBrokenLinkRepair);

  // Live Calculation triggers in Record Form
  const calcInputs = document.querySelectorAll('.num-calc, .date-trigger');
  calcInputs.forEach(input => {
    input.addEventListener('input', updateModalLivePreview);
    input.addEventListener('change', updateModalLivePreview);
  });

  // Record Form Submit
  document.getElementById('btnSaveRecord').addEventListener('click', (e) => {
    e.preventDefault();
    try {
      handleSaveRecord();
    } catch (error) {
      // persistLocalData already shows the recovery action for storage failures.
      // Keep the expected quota exception from escaping into the browser error overlay.
      if (!error?.localStorageWriteFailure) throw error;
    }
  });

  // Excel Import / Export
  const xlsxInput = document.getElementById('xlsxFileInput');
  document.getElementById('btnImportXlsx').addEventListener('click', () => {
    if (!ensurePermission('import')) return;
    xlsxInput.value = null;
    xlsxInput.click();
  });
  xlsxInput.addEventListener('change', excelService.handleExcelImport);
  document.getElementById('btnExportXlsx').addEventListener('click', handleValidatedExcelExport);
  document.getElementById('btnApplyRemittanceCashPeriod').addEventListener('click', applyRemittanceCashPeriod);
  document.getElementById('btnPrintRemittanceCashReport').addEventListener('click', printRemittanceCashPeriodReport);
  ['remittanceCashPeriodStart', 'remittanceCashPeriodEnd'].forEach((id) => {
    document.getElementById(id).addEventListener('change', applyRemittanceCashPeriod);
  });
  document.getElementById('remittanceCashSavedPeriodSelect').addEventListener('change', handleRemittanceCashSavedPeriodSelect);
  document.getElementById('btnSaveRemittanceCashPeriod').addEventListener('click', saveRemittanceCashSavedPeriod);
  document.getElementById('btnRenameRemittanceCashPeriod').addEventListener('click', renameRemittanceCashSavedPeriod);
  document.getElementById('btnDeleteRemittanceCashPeriod').addEventListener('click', deleteRemittanceCashSavedPeriod);

  document.getElementById('partnerTransactionForm').addEventListener('submit', handlePartnerTransactionSubmit);
  document.getElementById('partnerTransactionsBody').addEventListener('click', handlePartnerTransactionAction);
  ['partnerHistoryStart', 'partnerHistoryEnd'].forEach((id) => {
    const field = document.getElementById(id);
    field.addEventListener('change', renderGhofranAccount);
    const controller = getDateFieldController(field);
    controller?.visible.addEventListener('change', renderGhofranAccount);
    controller?.visible.addEventListener('input', () => {
      if (!controller.visible.value || controller.getISO()) renderGhofranAccount();
    });
  });
  document.getElementById('btnClearPartnerHistoryFilter').addEventListener('click', () => {
    document.getElementById('partnerHistoryStart').value = '';
    document.getElementById('partnerHistoryEnd').value = '';
    renderGhofranAccount();
  });
  document.getElementById('btnPrintPartnerStatement').addEventListener('click', () => printPartnerStatement('partners'));
  document.getElementById('btnSavePartnerStatement').addEventListener('click', () => downloadPartnerStatement('partners'));
  trainingService.setup();
  document.getElementById('sarafTransactionForm').addEventListener('submit', handleSarafTransactionSubmit);
  document.getElementById('sarafTransactionsBody').addEventListener('click', handleSarafTransactionAction);
  ['sarafHistoryStart', 'sarafHistoryEnd'].forEach((id) => {
    const field = document.getElementById(id);
    field.addEventListener('change', renderSarafAccount);
    const controller = getDateFieldController(field);
    controller?.visible.addEventListener('change', renderSarafAccount);
    controller?.visible.addEventListener('input', () => {
      if (!controller.visible.value || controller.getISO()) renderSarafAccount();
    });
  });
  document.getElementById('btnClearSarafHistoryFilter').addEventListener('click', () => {
    document.getElementById('sarafHistoryStart').value = '';
    document.getElementById('sarafHistoryEnd').value = '';
    document.getElementById('sarafFilterCurrency').value = 'all';
    document.getElementById('sarafFilterVehicleId').value = '';
    document.getElementById('sarafFilterRemittanceId').value = '';
    persistCurrentLedgerFilters('saraf');
    renderSarafAccount();
  });
  document.getElementById('btnPrintSarafStatement').addEventListener('click', () => printPartnerStatement('saraf'));
  document.getElementById('btnSaveSarafStatement').addEventListener('click', () => downloadPartnerStatement('saraf'));
  document.getElementById('sarafTransactionType').addEventListener('change', updateSarafTransactionForm);
  document.getElementById('sarafAdvanceLinkType').addEventListener('change', updateSarafTransactionForm);
  document.getElementById('sarafRemittanceId').addEventListener('change', updateSarafRepaymentHint);
  document.getElementById('dailyTransactionForm').addEventListener('submit', (event) => {
    try {
      handleDailyTransactionSubmit(event);
    } catch (error) {
      // persistLocalData already shows the recovery action for storage failures.
      // Keep the expected quota exception from escaping into the browser error overlay.
      if (!error?.localStorageWriteFailure) throw error;
    }
  });
  document.getElementById('dailyTransactionsBody').addEventListener('click', handleDailyTransactionAction);
  document.getElementById('dailyTransactionType').addEventListener('change', () => {
    renderDailySettlementVehicleOptions(new Set());
    updateDailyTransactionForm();
  });
  document.getElementById('btnNewPartnerDraw').addEventListener('click', openPartnerDrawForm);
  document.getElementById('partnerDrawHistoryBody').addEventListener('click', handleDailyTransactionAction);
  document.getElementById('dailyPaymentSource').addEventListener('change', updateDailyPaymentSourceForm);
  document.getElementById('dailyAdvanceTransactionId').addEventListener('change', updateDailyPaymentSourceForm);
  document.getElementById('dailyTransactionPartner').addEventListener('change', () => {
    renderDailySettlementVehicleOptions(new Set());
    updateDailyPartnerHint();
  });
  document.getElementById('dailySettlementVehicleOptions').addEventListener('change', updateDailyPartnerHint);
  document.getElementById('dailyFilterDate').addEventListener('change', () => {
    persistCurrentLedgerFilters('daily');
    renderDailyLedger();
  });
  const dailyDateFilter = document.getElementById('dailyFilterDate');
  const dailyDateFilterController = getDateFieldController(dailyDateFilter);
  const refreshDailyDateFilter = () => {
    persistCurrentLedgerFilters('daily');
    renderDailyLedger();
  };
  dailyDateFilterController?.visible.addEventListener('change', refreshDailyDateFilter);
  dailyDateFilterController?.visible.addEventListener('input', () => {
    if (!dailyDateFilterController.visible.value || dailyDateFilterController.getISO()) {
      refreshDailyDateFilter();
    }
  });
  ['dailyFilterCurrency', 'dailyFilterType', 'dailyFilterVehicleId', 'dailyFilterRemittanceId'].forEach((id) => {
    document.getElementById(id).addEventListener('change', () => {
      persistCurrentLedgerFilters('daily');
      renderDailyLedger();
    });
  });
  document.getElementById('btnClearDailyLedgerFilters').addEventListener('click', () => {
    document.getElementById('dailyFilterDate').value = '';
    document.getElementById('dailyFilterCurrency').value = 'AFN';
    document.getElementById('dailyFilterType').value = 'all';
    document.getElementById('dailyFilterVehicleId').value = '';
    document.getElementById('dailyFilterRemittanceId').value = '';
    persistCurrentLedgerFilters('daily');
    renderDailyLedger();
  });
  document.getElementById('dailyCancelEdit').addEventListener('click', resetDailyTransactionForm);
  document.getElementById('borderExpenseForm').addEventListener('submit', (event) => {
    try {
      handleBorderExpenseSubmit(event);
    } catch (error) {
      // persistLocalData already shows the recovery action for storage failures.
      // Keep the expected quota exception from escaping into the browser error overlay.
      if (!error?.localStorageWriteFailure) throw error;
    }
  });
  document.getElementById('borderExpensesBody').addEventListener('click', handleBorderExpenseAction);
  document.getElementById('borderAdvancesBody').addEventListener('click', handleBorderAdvanceAction);
  document.getElementById('btnNewBorderAdvance').addEventListener('click', () => {
    setAppView('daily');
    resetDailyTransactionForm();
    document.getElementById('dailyTransactionType').value = 'border_advance';
    updateDailyTransactionForm();
    document.getElementById('dailyAdvanceRecipient').focus();
    document.getElementById('dailyTransactionForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  document.getElementById('borderExpenseFilterDate').addEventListener('change', () => {
    persistCurrentLedgerFilters('border');
    renderBorderExpenses();
  });
  ['borderExpenseCurrencyFilter', 'borderExpenseVehicleFilter', 'borderExpenseRemittanceFilter'].forEach((id) => {
    document.getElementById(id).addEventListener('change', () => {
      persistCurrentLedgerFilters('border');
      renderBorderExpenses();
    });
  });
  document.getElementById('borderExpensePaymentSource').addEventListener('change', updateBorderExpenseFundingHint);
  document.getElementById('borderExpenseFundingRemittanceId').addEventListener('change', updateBorderExpenseFundingHint);
  document.getElementById('borderExpenseAdvanceId').addEventListener('change', updateBorderExpenseFundingHint);
  document.getElementById('borderExpenseCancelEdit').addEventListener('click', resetBorderExpenseForm);
  document.getElementById('btnClearBorderExpenseFilter').addEventListener('click', () => {
    document.getElementById('borderExpenseFilterDate').value = '';
    persistCurrentLedgerFilters('border');
    renderBorderExpenses();
  });
  ['sarafFilterCurrency', 'sarafFilterVehicleId', 'sarafFilterRemittanceId'].forEach((id) => {
    document.getElementById(id).addEventListener('change', () => {
      persistCurrentLedgerFilters('saraf');
      renderSarafAccount();
    });
  });
  ['remittanceFilterId', 'remittanceFilterVehicleId'].forEach((id) => {
    document.getElementById(id).addEventListener('change', () => {
      persistCurrentLedgerFilters('remittances');
      renderRemittanceManager();
    });
  });
  document.getElementById('btnClearRemittanceFilters').addEventListener('click', () => {
    document.getElementById('remittanceFilterId').value = '';
    document.getElementById('remittanceFilterVehicleId').value = '';
    persistCurrentLedgerFilters('remittances');
    renderRemittanceManager();
  });
  document.getElementById('customerInvoiceForm').addEventListener('submit', handleCustomerInvoiceSubmit);
  document.getElementById('customerInvoicesBody').addEventListener('click', handleCustomerInvoiceAction);
  document.getElementById('customerVehicleId').addEventListener('change', handleCustomerVehicleChange);
  document.getElementById('dailyCustomerInvoiceId').addEventListener('change', updateDailyInvoiceHint);
  document.getElementById('customerSearchInput').addEventListener('input', renderCustomerAccounts);
  document.getElementById('btnCancelCustomerEdit').addEventListener('click', resetCustomerInvoiceForm);
  document.getElementById('btnBackFromCustomers').addEventListener('click', () => setAppView('dashboard'));
  ['partnerReportPeriod', 'partnerAccountPeriod'].forEach((id) => {
    document.getElementById(id).addEventListener('change', handlePartnerPeriodControlChange);
  });
  ['partnerReportStart', 'partnerReportEnd', 'partnerAccountStart', 'partnerAccountEnd'].forEach((id) => {
    document.getElementById(id).addEventListener('change', handlePartnerPeriodControlChange);
  });

  // Supabase Settings & Auth
  document.getElementById('btnSignOut').addEventListener('click', (e) => {
    e.preventDefault();
    signOutAndReturnToLogin();
  });

  document.querySelectorAll('[data-sync-now]').forEach((button) => {
    button.addEventListener('click', () => syncWithSupabase(true));
  });

  const initialView = new URLSearchParams(location.search).get('view');
  setAppView(initialView || 'dashboard', false);
  document.getElementById('partnerTransactionDate').value = getTodayInputDate();
  document.getElementById('sarafTransactionDate').value = getTodayInputDate();
  document.getElementById('dailyTransactionDate').value = getTodayInputDate();
  document.getElementById('dailyFilterDate').value = getTodayInputDate();
  document.getElementById('borderExpenseDate').value = getTodayInputDate();
  initializeLedgerFiltersFromUrl();
  updateDailyTransactionForm();
  renderCustomerVehicleOptions();
  renderDailyInvoiceOptions();
  syncPartnerPeriodControls();
  syncRemittanceCashPeriodControls();
}

// Live calculation preview in Modal
function updateModalLivePreview() {
  const formData = getFormData();
  const calculated = computeRecordValues(formData);

  document.getElementById('prevRemittance').textContent = formatNumber(calculated.remittance);
  document.getElementById('prevExpenses').textContent = formatNumber(calculated.total_expenses);
  document.getElementById('prevProfit').textContent = formatNumber(calculated.net_profit);
  document.getElementById('prevStage').textContent = calculated.stage;
}

function getFormData() {
  const remittance = getRemittanceById(document.getElementById('inpRemittanceId').value);
  return {
    id: document.getElementById('recordId').value,
    plate_number: document.getElementById('inpPlateNumber').value.trim(),
    container_number: document.getElementById('inpContainerNumber').value.trim(),
    customer_name: document.getElementById('inpCustomerName').value.trim(),
    pre_entry_date: document.getElementById('inpPreEntryDate').value.trim(),
    remittance_id: remittance?.id || null,
    remittance_number: remittance?.remittance_number || '',
    border_date: document.getElementById('inpBorderDate').value.trim(),
    customs_entry_date: document.getElementById('inpCustomsEntryDate').value.trim(),
    clearance_date: document.getElementById('inpClearanceDate').value.trim(),
    remittance_date: remittance?.remittance_date || '',
    truck_commission: document.getElementById('inpTruckCommission').value,
    license_fee: document.getElementById('inpLicenseFee').value,
    driver_balance: document.getElementById('inpDriverBalance').value,
    loading_cost: document.getElementById('inpLoadingCost').value,
    border_expense: document.getElementById('inpBorderExpense').value,
    staff_expense: document.getElementById('inpStaffExpense').value,
    unloading_expense: document.getElementById('inpUnloadingExpense').value,
    notes: document.getElementById('inpNotes').value.trim()
  };
}

function openRecordModal(record = null) {
  const form = document.getElementById('recordForm');
  form.reset();

  if (record) {
    document.getElementById('recordModalTitle').textContent = 'ویرایش موتر: ' + record.plate_number;
    document.getElementById('recordId').value = record.id;
    document.getElementById('inpPlateNumber').value = record.plate_number || '';
    document.getElementById('inpContainerNumber').value = record.container_number || '';
    document.getElementById('inpCustomerName').value = record.customer_name || '';
    document.getElementById('inpPreEntryDate').value = record.pre_entry_date || '';
    document.getElementById('inpRemittanceId').value = record.remittance_id || '';
    document.getElementById('inpBorderDate').value = record.border_date || '';
    document.getElementById('inpCustomsEntryDate').value = record.customs_entry_date || '';
    document.getElementById('inpClearanceDate').value = record.clearance_date || '';
    document.getElementById('inpTruckCommission').value = record.truck_commission || 0;
    document.getElementById('inpLicenseFee').value = record.license_fee || 0;
    document.getElementById('inpDriverBalance').value = record.driver_balance || 0;
    document.getElementById('inpLoadingCost').value = record.loading_cost || 0;
    document.getElementById('inpBorderExpense').value = record.border_expense || 0;
    document.getElementById('inpStaffExpense').value = record.staff_expense || 0;
    document.getElementById('inpUnloadingExpense').value = record.unloading_expense || 0;
    document.getElementById('inpNotes').value = record.notes || '';
  } else {
    document.getElementById('recordModalTitle').textContent = 'ثبت موتر جدید';
    document.getElementById('recordId').value = '';
    document.getElementById('inpRemittanceId').value = '';
  }

  renderRemittanceOptions();
  if (record) document.getElementById('inpRemittanceId').value = record.remittance_id || '';
  updateModalLivePreview();
  document.getElementById('recordModal').classList.add('open');
}

function closeRecordModal() {
  document.getElementById('recordModal').classList.remove('open');
}

function openSettingsModal() {
  applyAppPermissions();
  renderBrokenLinkRepairPanel();
  document.getElementById('settingsModal').classList.add('open');
  void refreshBrokenLinkRepairPanel();
}

function renderBrokenLinkRepairPanel() {
  const panel = document.getElementById('brokenLinkRepairPanel');
  const summary = document.getElementById('brokenLinkRepairSummary');
  const relinkList = document.getElementById('brokenVehicleRelinkList');
  if (!panel || !summary) return;

  const candidates = brokenLinkRepairCandidates;
  panel.hidden = candidates.total === 0 && !brokenLinkRepairStatus;
  summary.textContent = brokenLinkRepairStatus || [
    `موترهای ناموجود: ${candidates.groups.filter((group) => group.parentType === 'vehicle').length}`,
    `حواله‌های ناموجود: ${candidates.groups.filter((group) => group.parentType === 'remittance').length}`,
    `فاکتورهای ناموجود: ${candidates.groups.filter((group) => group.parentType === 'customer_invoice').length}`,
  ].join('؛ ');
  if (relinkList) {
    const selectedReplacements = new Map(
      [...relinkList.querySelectorAll('[data-broken-parent-type]')].map((select) => [
        `${select.dataset.brokenParentType}:${normalizeBrokenLinkParentId(select.dataset.brokenParentId)}`,
        select.value,
      ]),
    );
    relinkList.replaceChildren();
    const syncedVehicles = state.records.filter((record) =>
      record?._pending_sync !== true && !record?._sync_conflict && isUuid(record?.id));
    const syncedRemittances = state.remittances.filter((remittance) =>
      remittance?._pending_sync !== true && !remittance?._sync_conflict && isUuid(remittance?.id));
    const syncedInvoices = state.customerInvoices.filter((invoice) =>
      invoice?._pending_sync !== true && !invoice?._sync_conflict && isUuid(invoice?.id));
    for (const group of candidates.groups) {
      const row = document.createElement('div');
      row.className = 'settings-note broken-link-relink-row';
      const label = document.createElement('strong');
      const parentLabel = group.parentType === 'vehicle' ? 'موتر'
        : group.parentType === 'remittance' ? 'حواله' : 'فاکتور';
      const count = group.references.length;
      label.textContent = `${parentLabel} …${group.parentId.slice(-6)} — ${count} پیوند`;
      row.append(label);

      const replacements = group.parentType === 'vehicle' ? syncedVehicles
        : group.parentType === 'remittance' ? syncedRemittances : syncedInvoices;
      if (replacements.length) {
        const select = document.createElement('select');
        select.className = 'form-input';
        select.setAttribute('aria-label', `${parentLabel} جایگزین برای شناسهٔ ${group.parentId.slice(-6)}`);
        select.dataset.brokenParentType = group.parentType;
        select.dataset.brokenParentId = group.parentId;
        select.add(new Option(`${parentLabel} موجود را انتخاب کنید`, ''));
        for (const replacement of replacements) {
          const identifier = group.parentType === 'vehicle'
            ? replacement.plate_number || replacement.container_number || replacement.id
            : group.parentType === 'remittance'
              ? replacement.remittance_number || replacement.id
              : `${replacement.invoice_number || replacement.id} — ${replacement.customer_name || ''}`.trim();
          select.add(new Option(identifier, String(replacement.id)));
        }
        const selectionKey = `${group.parentType}:${normalizeBrokenLinkParentId(group.parentId)}`;
        const previousSelection = selectedReplacements.get(selectionKey);
        const selectedReplacement = replacements.find((replacement) =>
          String(replacement.id) === previousSelection ||
          (isUuid(replacement.id) && isUuid(previousSelection) &&
            String(replacement.id).toLowerCase() === previousSelection.toLowerCase()));
        if (selectedReplacement) select.value = String(selectedReplacement.id);
        select.addEventListener('change', updateBrokenLinkRepairPanel);
        const relinkButton = document.createElement('button');
        relinkButton.type = 'button';
        relinkButton.className = 'btn btn-secondary';
        relinkButton.textContent = `پیوند به ${parentLabel} انتخاب‌شده`;
        relinkButton.dataset.permission = 'write';
        relinkButton.disabled = true;
        relinkButton.addEventListener('click', () =>
          handleApprovedBrokenLinkRelink(group.parentType, group.parentId, select.value));
        row.append(select, relinkButton);
      } else {
        const empty = document.createElement('p');
        empty.className = 'settings-hint';
        empty.textContent = `برای پیوند دوباره، نخست ${parentLabel} موردنظر باید با سرور همگام باشد.`;
        row.append(empty);
      }
      relinkList.append(row);
    }
  }
  updateBrokenLinkRepairPanel();
}

async function fetchExistingParentIds(parentType, ids) {
  const table = parentType === 'vehicle' ? SUPABASE_TABLE
    : parentType === 'remittance' ? REMITTANCES_TABLE : CUSTOMER_INVOICES_TABLE;
  const validIds = [...new Set(ids.map(String).filter(isUuid))];
  const found = new Set();
  for (let offset = 0; offset < validIds.length; offset += 100) {
    const { data, error } = await state.supabaseClient.from(table)
      .select('id').in('id', validIds.slice(offset, offset + 100));
    if (error) throw error;
    for (const row of data || []) found.add(String(row.id).toLowerCase());
  }
  return found;
}

async function refreshBrokenLinkRepairPanel() {
  const sequence = ++brokenLinkRepairRefreshSequence;
  brokenLinkRepairStatus = '';
  if (!state.supabaseClient || !state.user || navigator.onLine === false) {
    brokenLinkRepairCandidates = {
      groups: [],
      dailyVehicleLinks: [],
      sarafRemittanceLinks: [],
      invoicePaymentLinks: [],
      total: 0,
      unlinkableTotal: 0,
    };
    brokenLinkRepairStatus = 'برای تشخیص پیوندهای خراب تازه، اتصال آنلاین به سرور لازم است.';
    renderBrokenLinkRepairPanel();
    return;
  }

  const references = findRepairableBrokenLinkReferences(state);
  if (!references.length) {
    brokenLinkRepairCandidates = findApprovedBrokenLinkCandidates(state);
    renderBrokenLinkRepairPanel();
    return;
  }
  brokenLinkRepairStatus = 'در حال بررسی شناسه‌های والد در سرور…';
  renderBrokenLinkRepairPanel();
  try {
    const vehicleIds = references.filter((group) => group.parentType === 'vehicle')
      .map((group) => group.parentId);
    const remittanceIds = references.filter((group) => group.parentType === 'remittance')
      .map((group) => group.parentId);
    const customerInvoiceIds = references.filter((group) => group.parentType === 'customer_invoice')
      .map((group) => group.parentId);
    const [existingVehicles, existingRemittances, existingInvoices] = await Promise.all([
      fetchExistingParentIds('vehicle', vehicleIds),
      fetchExistingParentIds('remittance', remittanceIds),
      fetchExistingParentIds('customer_invoice', customerInvoiceIds),
    ]);
    if (sequence !== brokenLinkRepairRefreshSequence) return;
    const missingVehicleIds = vehicleIds.filter((id) => !existingVehicles.has(id.toLowerCase()));
    const missingRemittanceIds = remittanceIds.filter((id) => !existingRemittances.has(id.toLowerCase()));
    const missingCustomerInvoiceIds = customerInvoiceIds
      .filter((id) => !existingInvoices.has(id.toLowerCase()));
    brokenLinkRepairCandidates = findApprovedBrokenLinkCandidates(state, {
      missingVehicleIds,
      missingRemittanceIds,
      missingCustomerInvoiceIds,
    });
    brokenLinkRepairStatus = '';
  } catch (error) {
    console.error('Could not verify broken parent links with the server', error);
    if (sequence !== brokenLinkRepairRefreshSequence) return;
    brokenLinkRepairCandidates = {
      groups: [],
      dailyVehicleLinks: [],
      sarafRemittanceLinks: [],
      invoicePaymentLinks: [],
      total: 0,
      unlinkableTotal: 0,
    };
    brokenLinkRepairStatus = 'بررسی سرور انجام نشد؛ هیچ پیوندی برای اصلاح تأیید نشد. اتصال و دسترسی را بررسی کنید.';
  }
  renderBrokenLinkRepairPanel();
}

function updateBrokenLinkRepairPanel() {
  const checkbox = document.getElementById('brokenLinkRepairBackupConfirmed');
  const button = document.getElementById('btnUnlinkApprovedBrokenLinks');
  if (!checkbox || !button) return;
  const candidates = brokenLinkRepairCandidates;
  button.disabled = !checkbox.checked || candidates.unlinkableTotal === 0 ||
    !hasPermission(state.user, 'write');
  document.querySelectorAll('[data-broken-vehicle-target]').forEach((select) => {
    const relinkButton = select.parentElement?.querySelector('button[data-permission="write"]');
    if (relinkButton) {
      relinkButton.disabled = !checkbox.checked || !select.value || !hasPermission(state.user, 'write');
    }
  });
  document.querySelectorAll('[data-broken-parent-type]').forEach((select) => {
    const relinkButton = select.parentElement?.querySelector('button[data-permission="write"]');
    if (relinkButton) {
      relinkButton.disabled = !checkbox.checked || !select.value || !hasPermission(state.user, 'write');
    }
  });
}

async function handleApprovedBrokenLinkRelink(parentType, missingParentId, replacementId) {
  if (!ensurePermission('write')) return;
  const checkbox = document.getElementById('brokenLinkRepairBackupConfirmed');
  if (!checkbox?.checked) {
    showToast('پیش از اصلاح، فایل پشتیبان تازه را دریافت و ذخیره کنید.', 'error');
    return;
  }
  const group = brokenLinkRepairCandidates.groups.find((candidate) =>
    candidate.parentType === parentType && candidate.parentId === missingParentId);
  const parents = parentType === 'vehicle' ? state.records
    : parentType === 'remittance' ? state.remittances : state.customerInvoices;
  const replacement = parents.find((record) => String(record.id) === String(replacementId) &&
    record?._pending_sync !== true && !record?._sync_conflict && isUuid(record.id));
  if (!replacement) {
    showToast('والد انتخاب‌شده در سرور تأیید نشد؛ هیچ ثبت تغییری نکرد.', 'error');
    return;
  }
  if (!group) {
    void refreshBrokenLinkRepairPanel();
    showToast('این پیوند دیگر تأیید نشده است؛ هیچ ثبت تغییری نکرد.', 'info');
    return;
  }
  const approvedReferenceKeys = new Set(group.references.map(brokenLinkReferenceKey));
  const label = parentType === 'vehicle' ? 'موتر'
    : parentType === 'remittance' ? 'حواله' : 'فاکتور';
  const identifier = parentType === 'vehicle'
    ? replacement.plate_number || replacement.container_number || replacement.id
    : parentType === 'remittance' ? replacement.remittance_number || replacement.id
      : replacement.invoice_number || replacement.id;
  if (!window.confirm(
    `${group.references.length} پیوند از ${label} …${missingParentId.slice(-6)} به ${identifier} وصل شود؟\n\nمبلغ، تاریخ و شرح ثبت‌های مالی محفوظ می‌ماند.`,
  )) {
    return;
  }
  await withBrokenLinkRepairSyncLock(async () => {
    await refreshBrokenLinkRepairPanel();
    const currentGroup = brokenLinkRepairCandidates.groups.find((candidate) =>
      candidate.parentType === parentType &&
      normalizeBrokenLinkParentId(candidate.parentId) ===
        normalizeBrokenLinkParentId(missingParentId));
    const currentParents = parentType === 'vehicle' ? state.records
      : parentType === 'remittance' ? state.remittances : state.customerInvoices;
    const currentReplacement = currentParents.find((record) =>
      String(record.id) === String(replacementId) &&
      record?._pending_sync !== true && !record?._sync_conflict && isUuid(record.id));
    if (!currentGroup || !currentReplacement) {
      showToast('پس از همگام‌سازی، این پیوند یا والد جایگزین دیگر قابل اصلاح نیست؛ هیچ ثبت تغییر نکرد.', 'info');
      return;
    }
    try {
      const [existingMissingParent, existingReplacement] = await fetchExistingParentIds(
        parentType,
        [missingParentId, currentReplacement.id],
      ).then((ids) => [ids.has(missingParentId.toLowerCase()),
        ids.has(String(currentReplacement.id).toLowerCase())]);
      if (existingMissingParent || !existingReplacement) {
        void refreshBrokenLinkRepairPanel();
        showToast('وضعیت پیوند یا والد انتخاب‌شده در سرور تغییر کرده است؛ هیچ ثبت تغییر نکرد.', 'error');
        return;
      }
    } catch (error) {
      console.error('Could not recheck broken-link repair with the server', error);
      showToast('تأیید تازه از سرور انجام نشد؛ هیچ ثبت تغییری نکرد.', 'error');
      return;
    }
    const result = relinkApprovedBrokenLinkGroup(
      state,
      currentGroup,
      currentReplacement.id,
      undefined,
      approvedReferenceKeys,
    );
    if (!result.rows.length) {
      void refreshBrokenLinkRepairPanel();
      showToast('والد انتخاب‌شده دیگر قابل استفاده نیست؛ هیچ ثبت تغییر نکرد.', 'error');
      return;
    }
    const collections = new Set(result.references.map((reference) =>
      reference.collection === 'sarafTransactions' ? 'saraf' : 'daily'));
    try {
      persistLocalData(...collections);
    } catch (error) {
      console.error('Could not save broken parent relink locally', error);
      return;
    }
    const currentIdentifier = parentType === 'vehicle'
      ? currentReplacement.plate_number || currentReplacement.container_number || currentReplacement.id
      : parentType === 'remittance' ? currentReplacement.remittance_number || currentReplacement.id
        : currentReplacement.invoice_number || currentReplacement.id;
    for (const row of result.rows) {
      const collection = state.sarafTransactions.includes(row) ? 'saraf_transactions' : 'daily_transactions';
      recordAudit('UPDATE', collection, {
        id: row.id,
        summary: `پیوند به ${label} ${currentIdentifier} اصلاح شد`,
      }, { id: row.id });
    }
    checkbox.checked = false;
    render();
    void refreshBrokenLinkRepairPanel();
    showToast(
      `پیوند به ${label} ${currentIdentifier} اصلاح شد؛ مبلغ، تاریخ و شرح محفوظ ماند. برای ارسال تغییر، همگام‌سازی را بزنید.`,
      'success',
      { label: 'همگام‌سازی با سرور', onClick: () => syncWithSupabase(true) },
    );
  });
}

async function handleApprovedBrokenLinkRepair() {
  if (!ensurePermission('write')) return;
  const checkbox = document.getElementById('brokenLinkRepairBackupConfirmed');
  if (!checkbox?.checked) {
    showToast('پیش از اصلاح، فایل پشتیبان تازه را دریافت و ذخیره کنید.', 'error');
    return;
  }

  const candidates = brokenLinkRepairCandidates;
  if (!candidates.unlinkableTotal) {
    void refreshBrokenLinkRepairPanel();
    showToast('پیوندی که بتوان با اطمینان جدا کرد پیدا نشد.', 'info');
    return;
  }
  const confirmation = [
    `پیوندهای مستقیمِ ${candidates.unlinkableTotal} شناسهٔ ناموجود جدا شود؟`,
    'خود ثبت‌ها، مبلغ، تاریخ و شرح حذف نمی‌شود.',
    'پیوندهای چندموتره فقط با انتخاب موتر جایگزین اصلاح می‌شوند.',
  ].join('\n\n');
  if (!window.confirm(confirmation)) return;

  const approvedGroupKeys = new Set(candidates.groups
    .filter((group) => group.parentType !== 'customer_invoice' &&
      group.references.some((reference) => reference.allocationIndex === null))
    .map((group) => `${group.parentType}:${normalizeBrokenLinkParentId(group.parentId)}`));
  const approvedReferenceKeys = new Set(candidates.groups
    .filter((group) => group.parentType !== 'customer_invoice')
    .flatMap((group) => group.references
      .filter((reference) => reference.allocationIndex === null)
      .map(brokenLinkReferenceKey)));
  await withBrokenLinkRepairSyncLock(async () => {
    await refreshBrokenLinkRepairPanel();
    const currentGroups = brokenLinkRepairCandidates.groups.filter((group) =>
      approvedGroupKeys.has(
        `${group.parentType}:${normalizeBrokenLinkParentId(group.parentId)}`,
      ) &&
      group.parentType !== 'customer_invoice' &&
      group.references.some((reference) => reference.allocationIndex === null &&
        approvedReferenceKeys.has(brokenLinkReferenceKey(reference))));
    if (!currentGroups.length) {
      showToast('پس از همگام‌سازی، پیوند تأییدشده‌ای برای جداکردن باقی نمانده است.', 'info');
      return;
    }
    try {
      for (const group of currentGroups) {
        const found = await fetchExistingParentIds(group.parentType, [group.parentId]);
        if (found.has(group.parentId.toLowerCase())) {
          void refreshBrokenLinkRepairPanel();
          showToast('وضعیت یک پیوند در سرور تغییر کرده است؛ هیچ ثبت تغییر نکرد.', 'error');
          return;
        }
      }
    } catch (error) {
      console.error('Could not recheck unlink repair with the server', error);
      showToast('تأیید تازه از سرور انجام نشد؛ هیچ ثبت تغییری نکرد.', 'error');
      return;
    }
    const result = unlinkApprovedBrokenLinks(state, {
      missingVehicleIds: currentGroups.filter((group) => group.parentType === 'vehicle')
      .map((group) => group.parentId),
      missingRemittanceIds: currentGroups.filter((group) => group.parentType === 'remittance')
      .map((group) => group.parentId),
      approvedReferenceKeys,
    });
    if (!result.total) {
      void refreshBrokenLinkRepairPanel();
      showToast('هیچ پیوندی تغییر نکرد؛ ثبت‌ها محفوظ‌اند.', 'info');
      return;
    }
    const collections = new Set(result.groups.flatMap((group) => group.references
      .filter((reference) => reference.allocationIndex === null)
      .map((reference) => reference.collection === 'sarafTransactions' ? 'saraf' : 'daily')));
    try {
      persistLocalData(...collections);
    } catch (error) {
      console.error('Could not save approved broken-link repair locally', error);
      return;
    }

    const auditedRows = new Set();
    for (const group of result.groups) {
      for (const reference of group.references) {
        if (reference.allocationIndex !== null || auditedRows.has(reference.row)) continue;
        auditedRows.add(reference.row);
        const collection = reference.collection === 'sarafTransactions'
          ? 'saraf_transactions' : 'daily_transactions';
        recordAudit('UPDATE', collection, {
          id: reference.row.id,
          summary: `پیوند ${group.parentType === 'vehicle' ? 'موتر' : 'حوالهٔ'} ناموجود جدا شد`,
        }, { id: reference.row.id });
      }
    }
    checkbox.checked = false;
    render();
    void refreshBrokenLinkRepairPanel();
    showToast(
      'پیوندهای تأییدشده جدا شدند؛ ثبت‌ها و مبلغ‌ها محفوظ‌اند. برای ارسال، همگام‌سازی را بزنید.',
      'success',
      { label: 'همگام‌سازی با سرور', onClick: () => syncWithSupabase(true) },
    );
  });
}

function closeSettingsModal() {
  document.getElementById('settingsModal').classList.remove('open');
}

function openRemittanceModal(remittance = null, returnToRecord = false) {
  state.returnToRecordAfterRemittance = returnToRecord;
  document.getElementById('remittanceForm').reset();
  document.getElementById('remittanceModalTitle').textContent = remittance ? 'ویرایش حواله' : 'ثبت حواله جدید';
  document.getElementById('remittanceId').value = remittance?.id || '';
  document.getElementById('remittanceNumber').value = remittance?.remittance_number || '';
  document.getElementById('remittanceDate').value = remittance?.remittance_date || '';
  document.getElementById('remittanceSender').value = remittance?.sender_name || '';
  document.getElementById('remittanceReceiver').value = remittance?.receiver_name || '';
  document.getElementById('remittanceAmount').value = remittance
    ? calculateRemittanceSummary(remittance, state.records).totalAmount
    : 0;
  document.getElementById('remittanceNotes').value = remittance?.notes || '';
  document.getElementById('remittanceModal').classList.add('open');
}

function closeRemittanceModal() {
  document.getElementById('remittanceModal').classList.remove('open');
}

async function saveRemittanceFromForm() {
  if (!ensurePermission('write')) return;
  const id = document.getElementById('remittanceId').value || createLocalId();
  const remittanceNumber = document.getElementById('remittanceNumber').value.trim();
  const amountInput = Number(document.getElementById('remittanceAmount').value);
  if (!remittanceNumber) {
    showToast('شماره حواله را وارد نمایید.', 'error');
    return;
  }
  if (!Number.isFinite(amountInput) || amountInput < 0) {
    showToast('مجموع مبلغ باید صفر یا بیشتر باشد.', 'error');
    return;
  }
  const duplicate = state.remittances.find((item) =>
    item.id !== document.getElementById('remittanceId').value &&
    normalizeRemittanceNumber(item.remittance_number) === normalizeRemittanceNumber(remittanceNumber));
  if (duplicate) {
    showToast('این شماره حواله قبلاً ثبت شده است.', 'error');
    return;
  }

  const existing = getRemittanceById(id);
  const remittance = {
    ...(existing || {}),
    id,
    remittance_number: remittanceNumber,
    remittance_date: document.getElementById('remittanceDate').value.trim(),
    sender_name: document.getElementById('remittanceSender').value.trim(),
    receiver_name: document.getElementById('remittanceReceiver').value.trim(),
    total_amount: existing ? Number(existing.total_amount) || 0 : 0,
    notes: document.getElementById('remittanceNotes').value.trim(),
    created_at: existing?.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString(),
    _pending_sync: true,
  };
  if (existing) state.remittances = state.remittances.map((item) => item.id === id ? remittance : item);
  else state.remittances.unshift(remittance);
  const auditEvent = adminService.createAuditEvent(
    existing ? 'UPDATE' : 'INSERT', 'remittances', remittance, existing,
  );

  for (const record of state.records.filter((item) => item.remittance_id === id)) {
    record.remittance_number = remittance.remittance_number;
    record.remittance_date = remittance.remittance_date;
    Object.assign(record, computeRecordValues(record));
    record._pending_sync = true;
  }
  // Keep the remittance, linked vehicle dates, recalculated totals and audit
  // event in one atomic write so a quota error cannot leave partial state.
  refreshRemittanceTotals([id], { persist: false });
  try {
    persistLocalData('records', 'remittances', {
      [STORAGE_KEYS.AUDIT_EVENTS]: [...(state.localAuditEvents || []), auditEvent],
    });
    state.localAuditEvents = [...(state.localAuditEvents || []), auditEvent];
    adminService.renderHistory();
  } catch (error) {
    render();
    renderRemittanceOptions();
    adminService.renderHistory();
    return;
  }
  closeRemittanceModal();
  render();
  renderRemittanceOptions();

  try {
    const synced = await syncWithSupabase();
    if (!synced) throw new Error('Remittance sync failed');
  } catch (error) {
    console.error('Remittance sync failed', error);
    updateSyncUI(false, 'حواله در حافظه محلی ذخیره شد');
  }
  if (state.returnToRecordAfterRemittance) {
    document.getElementById('inpRemittanceId').value = remittance.id;
    updateModalLivePreview();
  } else {
    showToast(existing ? 'حواله ویرایش شد.' : 'حواله ثبت شد.', 'success');
  }
  state.returnToRecordAfterRemittance = false;
}

async function deleteRemittance(id) {
  if (!ensurePermission('delete')) return;
  const remittance = getRemittanceById(id);
  if (!remittance) return;
  if (hasRemittanceReceipts(id, state.remittanceReceipts)) {
    showToast('این حواله دریافت ثبت‌شده دارد؛ برای حفظ تاریخچهٔ مالی، حذف آن ممکن نیست.', 'error');
    return;
  }
  const linked = state.records.filter((record) => record.remittance_id === id);
  const linkedRepayments = state.sarafTransactions.filter((item) =>
    item.transaction_type === 'repayment' && String(item.remittance_id) === String(id));
  const fundedExpenses = state.dailyTransactions.filter((item) =>
    String(item.funding_remittance_id || '') === String(id));
  const warningParts = [];
  if (linked.length) warningParts.push(`${linked.length} موتر بدون حواله می‌مانند`);
  if (linkedRepayments.length) warningParts.push(`${linkedRepayments.length} تسویه صراف در تاریخچه می‌ماند ولی پیوند حواله‌اش برداشته می‌شود`);
  if (fundedExpenses.length) warningParts.push(`${fundedExpenses.length} مصرف دفتر روزانه در تاریخچه می‌ماند ولی از ماندهٔ این حواله جدا می‌شود`);
  const warning = warningParts.length
    ? `${warningParts.join('؛ ')}. ادامه می‌دهید؟`
    : 'از حذف این حواله اطمینان دارید؟';
  if (!confirm(warning)) return;
  recordAudit('DELETE', 'remittances', remittance);

  for (const transaction of state.sarafTransactions) {
    if (String(transaction.remittance_id) === String(id)) {
      transaction.remittance_id = null;
      transaction._pending_sync = true;
    }
  }
  for (const transaction of fundedExpenses) {
    transaction.funding_remittance_id = null;
    transaction._pending_sync = true;
  }

  for (const record of linked) {
    record.remittance_id = null;
    record.remittance_number = '';
    record.remittance_date = '';
    Object.assign(record, computeRecordValues(record));
    record._pending_sync = true;
  }
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    state.pendingRemittanceDeletes = [...new Set([...state.pendingRemittanceDeletes, id])];
  }
  state.remittances = state.remittances.filter((item) => item.id !== id);
  persistLocalData('saraf', 'daily', 'records', 'remittances');
  render();
  renderRemittanceOptions();

  try {
    await syncWithSupabase();
    showToast('حواله حذف شد و موترهای مرتبط بدون حواله باقی ماندند.', 'success');
  } catch (error) {
    console.error('Remittance delete failed', error);
    showToast('حذف در حافظه محلی انجام شد؛ همگام‌سازی با سرور ناموفق بود.', 'error');
  }
}

async function syncRemittanceToSupabase(remittance) {
  if (!state.user) {
    noteParentSyncFailure(REMITTANCES_TABLE, { code: 'NO_AUTH' });
    return false;
  }
  if (remittance._pending_sync === false) return true;
  if (remittance._sync_conflict) {
    noteParentSyncFailure(REMITTANCES_TABLE, { code: 'REVISION_CONFLICT' });
    return false;
  }
  const updatedAt = remittance.updated_at || new Date().toISOString();
  remittance.updated_at = updatedAt;
  const payload = {
    remittance_number: remittance.remittance_number,
    remittance_date: remittance.remittance_date || '',
    sender_name: remittance.sender_name || '',
    receiver_name: remittance.receiver_name || '',
    total_amount: Number(remittance.total_amount) || 0,
    notes: remittance.notes || '',
    updated_at: updatedAt,
  };
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(remittance.id || '')) payload.id = remittance.id;
  const oldId = remittance.id;
  const { data, error, conflict } = await uploadQueuedRow(
    state.supabaseClient,
    REMITTANCES_TABLE,
    payload,
    remittance,
    { persist: saveLocalRemittances },
  );
  if (conflict) {
    noteParentSyncFailure(REMITTANCES_TABLE, { code: 'REVISION_CONFLICT' });
    return false;
  }
  if (error) {
    noteParentSyncFailure(REMITTANCES_TABLE, error);
    console.error('Remittance sync failed', error);
    updateSyncUI(false, 'حواله در حافظه محلی ذخیره شد');
    return false;
  }
  const remittanceIdChanged = Boolean(data?.id && String(data.id) !== String(oldId));
  if (remittanceIdChanged) {
    Object.assign(remittance, data);
    for (const record of state.records) {
      if (String(record.remittance_id || '') === String(oldId)) {
        record.remittance_id = data.id;
        record._pending_sync = true;
      }
    }
      for (const transaction of state.sarafTransactions) {
        if (String(transaction.remittance_id || '') === String(oldId)) {
          transaction.remittance_id = data.id;
          transaction._pending_sync = true;
        }
      }
    for (const transaction of state.dailyTransactions) {
      if (String(transaction.funding_remittance_id || '') === String(oldId)) {
        transaction.funding_remittance_id = data.id;
        transaction._pending_sync = true;
      }
    }
  }
  if (remittanceIdChanged) persistLocalData('saraf', 'daily', 'records', 'remittances');
  else saveRecordsAndRemittances();
  render();
  renderRemittanceOptions();
  return true;
}

// Save Record (New or Update)
function handleSaveRecord() {
  if (!ensurePermission('write')) return;
  const rawData = getFormData();
  const previous = rawData.id ? state.records.find((item) => String(item.id) === String(rawData.id)) : null;
  let record;
  try {
    record = computeRecordValues(prepareVehicleEdit(rawData, previous, previous?.id || createLocalId()));
  } catch (error) {
    showToast(error.message, 'error');
    return;
  }
  const affectedRemittanceIds = [...new Set([previous?.remittance_id, rawData.remittance_id].filter(Boolean))];
  if (previous) {
    const index = state.records.findIndex(r => r.id === record.id);
    state.records[index] = record;
  } else {
    state.records.unshift(record);
  }
  refreshRemittanceTotals(affectedRemittanceIds);
  saveRecordsAndRemittances();
  recordAudit(previous ? 'UPDATE' : 'INSERT', 'truck_commissions', record, previous);
  closeRecordModal();
  render();
  showToast('اطلاعات با موفقیت ذخیره شد.', 'success');

  // Trigger background sync if connected
  syncRecordWithRemittances(record, affectedRemittanceIds);
}

async function syncRecordWithRemittances(record, remittanceIds) {
  return syncWithSupabase();
}

// Delete Record
async function deleteRecord(id) {
  if (!ensurePermission('delete')) return;
  const deletedRecord = state.records.find((record) => String(record.id) === String(id));
  if (!deletedRecord) return;
  if (state.customerInvoices.some((invoice) => String(invoice.vehicle_id) === String(id))) {
    showToast('این موتر فاکتور مشتری دارد؛ ابتدا ارتباط فاکتور را ویرایش یا جدا کنید. فاکتور و پرداخت‌ها حذف نمی‌شوند.', 'error');
    return;
  }
  const linkedAdvances = state.sarafTransactions.filter((item) =>
    item.transaction_type === 'advance' && String(item.vehicle_id) === String(id));
  const warning = linkedAdvances.length
    ? `این موتر ${linkedAdvances.length} پیش‌پرداخت صراف در تاریخچه دارد. سابقهٔ پیش‌پرداخت می‌ماند ولی پیوند موتر برداشته می‌شود. موتر حذف شود؟`
    : 'آیا از حذف این موتر اطمینان دارید؟';
  if (!confirm(warning)) return;
  recordAudit('DELETE', 'truck_commissions', deletedRecord);

  const remittanceId = deletedRecord?.remittance_id;
  for (const transaction of state.sarafTransactions) {
    if (String(transaction.vehicle_id) === String(id)) {
      transaction.vehicle_id = null;
      transaction._pending_sync = true;
    }
  }
  for (const transaction of state.dailyTransactions) {
    if (String(transaction.vehicle_id) === String(id)) {
      transaction.vehicle_id = null;
      transaction._pending_sync = true;
    }
  }
  state.records = state.records.filter(r => r.id !== id);
  if (isUuid(id)) state.pendingRecordDeletes = [...new Set([...state.pendingRecordDeletes, id])];
  if (remittanceId) refreshRemittanceTotals([remittanceId]);
  persistLocalData('saraf', 'daily', 'records', 'remittances');
  render();
  showToast('موتر از لیست حذف شد.', 'success');

  await syncWithSupabase();
  if (activeAppView === 'tracking') {
    await clearanceTrackingService.sync({ force: true });
    clearanceTrackingView.render();
  }
}

// Filters & Search
function applyFilters() {
  const query = (document.getElementById('searchInput').value || '').trim().toLowerCase();
  const selectedStage = document.getElementById('stageFilter').value;

  state.filteredRecords = state.records.filter(r => {
    // Stage Filter
    if (selectedStage !== 'all' && r.stage !== selectedStage) {
      return false;
    }

    // Search by plate, container, customer, or remittance number.
    if (query) {
      const matchPlate = (r.plate_number || '').toLowerCase().includes(query);
      const matchContainer = (r.container_number || '').toLowerCase().includes(query);
      const matchCustomer = (r.customer_name || '').toLowerCase().includes(query);
      const matchRemittance = (r.remittance_number || '').toLowerCase().includes(query);
      return matchPlate || matchContainer || matchCustomer || matchRemittance;
    }

    return true;
  });

  renderTable();
  applyAppPermissions();
}

// Render UI Components
function render() {
  if (activeAppView === 'dashboard') {
    renderKPIs();
    renderDashboardFinanceBreakdown();
    renderDashboardOverview();
    renderPartnerReports();
    renderRemittanceSummary();
    applyFilters();
  } else if (activeAppView === 'remittances') {
    renderRemittanceManager();
  } else if (activeAppView === 'partners') {
    renderPartnerAccount();
  } else if (activeAppView === 'ghofran') {
    renderGhofranAccount();
  } else if (activeAppView === 'training') {
    trainingService.render();
  } else if (activeAppView === 'saraf') {
    renderSarafAccount();
  } else if (activeAppView === 'daily') {
    renderDailyLedger();
    customerService.renderDailyInvoiceOptions();
  } else if (activeAppView === 'border') {
    renderBorderExpenses();
  } else if (activeAppView === 'customers') {
    renderCustomerAccounts();
  } else if (activeAppView === 'settlements') {
    settlementService.render();
  } else if (activeAppView === 'tracking') {
    clearanceTrackingView.render();
  } else if (activeAppView === 'history') {
    adminService.renderHistory();
  }
  if (activeAppView === 'daily' || activeAppView === 'border') renderRemittanceOptions();
  applyAppPermissions();
  refreshCashDrawerSummaries();
}

function getActivePartnerPeriod() {
  const periods = getCurrentPeriods();
  if (state.partnerReportMode === 'week') return periods.week;
  if (state.partnerReportMode === 'month') return periods.month;
  return createCustomPeriod(state.partnerCustomStart, state.partnerCustomEnd);
}

function getAfnDailyTransactions() {
  return state.dailyTransactions.filter((transaction) => transaction.currency !== 'USD');
}

function getPartnerReport(period, dailyTransactions = state.dailyTransactions) {
  return buildPartnerReport({
    period,
    partners: state.partners,
    remittances: state.remittances,
    records: state.records,
    transactions: state.partnerTransactions,
    dailyTransactions,
    personalPartnerId: PERSONAL_PARTNER_ID,
  });
}

function handlePartnerPeriodControlChange(event) {
  const id = event.target.id;
  if (id.endsWith('Period')) state.partnerReportMode = event.target.value;
  if (id.endsWith('Start')) state.partnerCustomStart = event.target.value;
  if (id.endsWith('End')) state.partnerCustomEnd = event.target.value;
  if (state.partnerReportMode === 'custom' && (!state.partnerCustomStart || !state.partnerCustomEnd)) {
    const month = getCurrentPeriods().month;
    state.partnerCustomStart ||= reportDateToISO(month.start);
    state.partnerCustomEnd ||= reportDateToISO(month.end);
  }
  syncPartnerPeriodControls();
  renderPartnerReports();
  renderPartnerAccount();
}

function syncPartnerPeriodControls() {
  const controls = [
    ['partnerReportPeriod', 'partnerReportCustomFields', 'partnerReportStart', 'partnerReportEnd'],
    ['partnerAccountPeriod', 'partnerAccountCustomFields', 'partnerAccountStart', 'partnerAccountEnd'],
  ];
  const month = getCurrentPeriods().month;
  if (!state.partnerCustomStart) state.partnerCustomStart = reportDateToISO(month.start);
  if (!state.partnerCustomEnd) state.partnerCustomEnd = reportDateToISO(month.end);
  for (const [selectId, wrapperId, startId, endId] of controls) {
    const select = document.getElementById(selectId);
    if (!select) continue;
    select.value = state.partnerReportMode;
    document.getElementById(wrapperId).hidden = state.partnerReportMode !== 'custom';
    document.getElementById(startId).value = state.partnerCustomStart;
    document.getElementById(endId).value = state.partnerCustomEnd;
  }
}

function getPartnerShareAmounts(report) {
  return DEFAULT_PARTNERS.map((partner) =>
    report.partnerShares.find((share) => share.id === partner.id)?.amount || 0);
}

function buildPartnerHistoryHref(partnerId) {
  const params = new URLSearchParams({ view: 'partners', partnerId: String(partnerId) });
  return `./index.html?${params.toString()}#partnerTransactionTitle`;
}

function reportPeriodLabel(period, fallback = 'بازه انتخابی') {
  if (!period) return fallback;
  return `${formatReportDate(period.start)} تا ${formatReportDate(period.end)}`;
}

function renderPartnerReports() {
  const activePeriod = getActivePartnerPeriod();
  const afnDailyTransactions = getAfnDailyTransactions();
  const active = getPartnerReport(activePeriod, afnDailyTransactions);
  const [gh, second, third] = getPartnerShareAmounts(active);
  document.getElementById('partnerKpiNetProfit').textContent = formatNumber(active.companyNetProfit);
  document.getElementById('partnerKpiGhoufran').textContent = formatNumber(gh);
  document.getElementById('partnerKpiPartner2').textContent = formatNumber(second);
  document.getElementById('partnerKpiPartner3').textContent = formatNumber(third);
  [
    ['ghofran', DEFAULT_PARTNERS[0]],
    ['partner2', DEFAULT_PARTNERS[1]],
    ['partner3', DEFAULT_PARTNERS[2]],
  ].forEach(([key, partner]) => {
    const link = document.querySelector(`[data-partner-ledger-link="${key}"]`);
    if (link) link.href = buildPartnerHistoryHref(partner.id);
  });
  document.getElementById('partnerKpiPeriodLabel').textContent = reportPeriodLabel(activePeriod);

  const periods = getCurrentPeriods();
  const rows = [
    ['هفتگی', periods.week],
    ['ماهانه', periods.month],
  ].map(([label, period]) => {
    const report = getPartnerReport(period, afnDailyTransactions);
    const [shareGh, share2, share3] = getPartnerShareAmounts(report);
    return `<tr><td>${label}<small class="partner-period-range">${reportPeriodLabel(period)}</small></td>
      <td class="number-col ${report.companyNetProfit >= 0 ? 'profit-positive' : 'profit-negative'}">${dashboardValueLink('#remittanceSummaryTitle', formatNumber(report.companyNetProfit), `دیدن حواله‌های ${label}`)}</td>
      <td class="number-col">${dashboardValueLink(buildPartnerHistoryHref(DEFAULT_PARTNERS[0].id), formatNumber(shareGh), 'دیدن تسویه‌های سهم غفران')}</td>
      <td class="number-col">${dashboardValueLink(buildPartnerHistoryHref(DEFAULT_PARTNERS[1].id), formatNumber(share2), 'دیدن تسویه‌های سهم شریک دوم')}</td>
      <td class="number-col">${dashboardValueLink(buildPartnerHistoryHref(DEFAULT_PARTNERS[2].id), formatNumber(share3), 'دیدن تسویه‌های سهم شریک سوم')}</td></tr>`;
  });
  if (state.partnerReportMode === 'custom' && activePeriod) {
    const [shareGh, share2, share3] = getPartnerShareAmounts(active);
    rows.push(`<tr><td>بازه انتخابی<small class="partner-period-range">${reportPeriodLabel(activePeriod)}</small></td>
      <td class="number-col">${dashboardValueLink('#remittanceSummaryTitle', formatNumber(active.companyNetProfit), 'دیدن حواله‌های بازهٔ انتخابی')}</td>
      <td class="number-col">${dashboardValueLink(buildPartnerHistoryHref(DEFAULT_PARTNERS[0].id), formatNumber(shareGh), 'دیدن تسویه‌های سهم غفران')}</td>
      <td class="number-col">${dashboardValueLink(buildPartnerHistoryHref(DEFAULT_PARTNERS[1].id), formatNumber(share2), 'دیدن تسویه‌های سهم شریک دوم')}</td>
      <td class="number-col">${dashboardValueLink(buildPartnerHistoryHref(DEFAULT_PARTNERS[2].id), formatNumber(share3), 'دیدن تسویه‌های سهم شریک سوم')}</td></tr>`);
  }
  document.getElementById('partnerReportsBody').innerHTML = rows.join('');
}

function renderPartnerAccount() {
  renderPartnerAccountShareBalances();
  const period = getActivePartnerPeriod();
  const report = getPartnerReport(period);
  const [shareGh, share2, share3] = getPartnerShareAmounts(report);
  document.getElementById('partnerAccountNetProfit').textContent = formatNumber(report.companyNetProfit);
  document.getElementById('partnerAccountPeriodLabel').textContent = reportPeriodLabel(period, 'بازه انتخابی');
  document.getElementById('partnerAccountShare').textContent = formatNumber(shareGh);
  document.getElementById('partnerAccountShare2').textContent = formatNumber(share2);
  document.getElementById('partnerAccountShare3').textContent = formatNumber(share3);
  renderPartnerSettlementHistory();
  renderPartnerDrawHistory();
}

function renderPartnerDrawHistory() {
  const body = document.getElementById('partnerDrawHistoryBody');
  const empty = document.getElementById('partnerDrawHistoryEmpty');
  if (!body || !empty) return;
  const draws = state.dailyTransactions
    .filter((transaction) => transaction.transaction_type === 'partner_draw')
    .slice()
    .sort((left, right) =>
      String(right.transaction_date || '').localeCompare(String(left.transaction_date || '')) ||
      String(right.created_at || '').localeCompare(String(left.created_at || '')));
  body.innerHTML = draws.map((transaction) => {
    const partner = state.partners.find((item) => String(item.id) === String(transaction.partner_id));
    const remittance = getRemittanceById(transaction.funding_remittance_id);
    const syncLabel = transaction._sync_conflict ? 'تعارض همگام‌سازی'
      : transaction._pending_sync ? 'محلی؛ منتظر همگام‌سازی' : 'همگام با سرور';
    return `<tr>
      <td>${escapeHtml(formatReportDate(transaction.transaction_date))}</td>
      <td>${escapeHtml(partner?.name || 'شریک ناموجود')}</td>
      <td>${escapeHtml(getExpensePaymentSourceLabel(transaction))}</td>
      <td>${escapeHtml(remittance?.remittance_number || '—')}</td>
      <td class="number-col">${formatNumber(transaction.amount)} افغانی</td>
      <td>${escapeHtml(transaction.description || '—')}</td>
      <td>${escapeHtml(syncLabel)}</td>
      <td class="action-cell">
        <button type="button" class="action-btn" data-permission="settle" data-daily-action="edit" data-id="${escapeHtml(transaction.id)}">ویرایش</button>
        <button type="button" class="action-btn delete" data-permission="settle" data-daily-action="delete" data-id="${escapeHtml(transaction.id)}">حذف</button>
      </td>
    </tr>`;
  }).join('');
  empty.hidden = draws.length > 0;
  applyAppPermissions();
}

function openPartnerDrawForm() {
  if (!ensurePermission('settle')) return;
  resetDailyTransactionForm();
  document.getElementById('dailyTransactionType').value = 'partner_draw';
  updateDailyTransactionForm();
  document.getElementById('dailyTransactionDate').value = getTodayInputDate();
  setAppView('daily');
  document.getElementById('dailyTransactionForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function renderGhofranAccount() {
  const start = document.getElementById('partnerHistoryStart')?.value || '';
  const end = document.getElementById('partnerHistoryEnd')?.value || '';
  const { transactions, totals } = summarizePartnerTransactions(
    state.partnerTransactions, PERSONAL_PARTNER_ID, start, end,
  );
  const allTimeAfn = summarizePartnerTransactions(
    state.partnerTransactions, PERSONAL_PARTNER_ID,
  ).totals.AFN;
  const personalAfnBalance = allTimeAfn.income - allTimeAfn.expense;
  const companyShareBalance = Number(getPartnerSettlementBalance(PERSONAL_PARTNER_ID)?.outstanding) || 0;
  document.getElementById('partnerAccountIncome').textContent = formatNumber(totals.AFN.income);
  document.getElementById('partnerAccountExpense').textContent = formatNumber(totals.AFN.expense);
  document.getElementById('partnerAccountBalance').textContent = formatNumber(totals.AFN.income - totals.AFN.expense);
  document.getElementById('partnerCombinedPersonalAfnBalance').textContent = formatNumber(personalAfnBalance);
  document.getElementById('partnerCombinedCompanyShareBalance').textContent = formatNumber(companyShareBalance);
  document.getElementById('partnerCombinedAfnBalance').textContent = formatNumber(personalAfnBalance + companyShareBalance);
  const combinedShareStatus = document.getElementById('partnerCombinedShareStatus');
  combinedShareStatus.hidden = companyShareBalance >= 0;
  combinedShareStatus.textContent = 'برداشت یا تسویه از سهم فعلی بیشتر است؛ ماندهٔ منفی از سهم‌های آینده کم می‌شود.';
  document.getElementById('partnerUsdIncome').textContent = formatNumber(totals.USD.income);
  document.getElementById('partnerUsdExpense').textContent = formatNumber(totals.USD.expense);
  document.getElementById('partnerUsdBalance').textContent = formatNumber(totals.USD.income - totals.USD.expense);

  const tbody = document.getElementById('partnerTransactionsBody');
  const empty = document.getElementById('partnerTransactionsEmpty');
  if (!tbody || !empty) return;
  const sortedTransactions = transactions
    .slice()
    .sort((a, b) => String(b.transaction_date || '').localeCompare(String(a.transaction_date || '')));
  tbody.innerHTML = sortedTransactions.map((item) => `<tr>
    <td>${escapeHtml(formatReportDate(item.transaction_date))}</td>
    <td>${item.transaction_type === 'income' ? 'درآمد شخصی' : 'مصرف شخصی'}</td>
    <td>${escapeHtml(item.description || '—')}</td><td class="number-col">${formatNumber(item.amount)}</td>
    <td>${item.currency === 'USD' ? 'دالر' : 'افغانی'}</td>
    <td class="action-cell"><button type="button" class="action-btn delete" data-permission="delete" data-partner-transaction-action="delete" data-id="${escapeHtml(item.id)}">حذف</button></td>
  </tr>`).join('');
  empty.hidden = sortedTransactions.length > 0;
  if (sortedTransactions.length) return;
  const hasDateFilter = Boolean(start || end);
  empty.querySelector('.empty-state-title').textContent = hasDateFilter
    ? 'در این بازه تراکنشی پیدا نشد'
    : 'تراکنش شخصی ثبت نشده است';
  empty.querySelector('.empty-state-desc').textContent = hasDateFilter
    ? 'بازهٔ انتخابی را تغییر دهید یا فیلتر تاریخ را پاک کنید.'
    : 'درآمد یا مصرف شخصی غفران را از فرم بالا ثبت کنید.';
}

function renderPartnerSettlementHistory() {
  const tbody = document.getElementById('partnerSettlementHistoryBody');
  const empty = document.getElementById('partnerSettlementHistoryEmpty');
  if (!tbody || !empty) return;
  const filter = document.getElementById('partnerSettlementHistoryFilter');
  const queryPartnerId = getLedgerQueryParams().get('partnerId') || '';
  const selectedPartnerId = filter.value || queryPartnerId;
  filter.innerHTML = '<option value="">همه شرکا</option>' + state.partners
    .map((partner) => `<option value="${escapeHtml(partner.id)}">${escapeHtml(partner.name)}</option>`)
    .join('');
  if (state.partners.some((partner) => String(partner.id) === String(selectedPartnerId))) {
    filter.value = selectedPartnerId;
  }
  const settlements = groupPartnerSettlementRows(state.dailyTransactions)
    .filter((transaction) => transaction.transaction_type === 'partner_settlement' &&
      (!filter.value || String(transaction.partner_id) === String(filter.value)))
    .slice()
    .sort((a, b) => String(b.transaction_date || '').localeCompare(String(a.transaction_date || '')));
  tbody.innerHTML = settlements.map((transaction) => {
    const partner = state.partners.find((item) => String(item.id) === String(transaction.partner_id));
    const allocations = getPartnerSettlementVehicleAllocations(transaction);
    const vehicleLabel = allocations.length
      ? allocations.map((allocation) => {
        const vehicle = state.records.find((item) => String(item.id) === String(allocation.vehicleId));
        return `${vehicle?.plate_number || 'موتر نامشخص'} · ${formatNumber(allocation.amount)}`;
      }).join('، ')
      : 'بدون پیوند';
    const syncLabel = transaction._sync_conflict
      ? 'تعارض همگام‌سازی'
      : transaction._pending_sync
      ? 'منتظر همگام‌سازی'
      : 'ثبت‌شده';
    const canReconcile = !transaction.vehicle_id && !allocations.length;
    return `<tr>
      <td>${escapeHtml(formatReportDate(transaction.transaction_date))}</td>
      <td>${escapeHtml(partner?.name || 'شریک نامشخص')}</td>
      <td>${escapeHtml(vehicleLabel)}</td>
      <td class="number-col">${formatNumber(transaction.amount)} افغانی</td>
      <td>${escapeHtml(transaction.description || '—')}</td>
      <td>${syncLabel}</td>
      <td class="action-cell">${canReconcile && !transaction._sync_conflict
        ? `<button type="button" class="action-btn" data-permission="settle" data-partner-settlement-reconcile="${escapeHtml(transaction.id)}">پیوند به موترها</button>`
        : '—'}</td>
    </tr>`;
  }).join('');
  empty.hidden = settlements.length > 0;
  if (!settlements.length && filter.value) {
    const partnerName = state.partners.find((partner) => String(partner.id) === String(filter.value))?.name || 'این شریک';
    empty.querySelector('.empty-state-title').textContent = `برای ${partnerName} تسویه‌ای ثبت نشده است`;
    empty.querySelector('.empty-state-desc').textContent = 'این فهرست تسویه‌های ثبت‌شده را نشان می‌دهد؛ سهم پرداخت‌نشده در بالای صفحه دیده می‌شود.';
  } else {
    empty.querySelector('.empty-state-title').textContent = 'تسویه‌ای ثبت نشده است';
    empty.querySelector('.empty-state-desc').textContent = 'تسویهٔ سهم هر شریک را از دفتر روزانه ثبت کنید؛ سپس اینجا نمایش داده می‌شود.';
  }
  renderPartnerSettlementReconciliation();
  applyAppPermissions();
}

function openPartnerSettlementReconciliation(transactionId) {
  if (!ensurePermission('settle')) return;
  const transaction = state.dailyTransactions.find((item) =>
    String(item.id) === String(transactionId) &&
    item.transaction_type === 'partner_settlement' &&
    !item.vehicle_id &&
    !getPartnerSettlementVehicleAllocations(item).length);
  if (!transaction) {
    showToast('این تسویه دیگر بدون پیوند نیست؛ فهرست را تازه کنید.', 'error');
    return;
  }
  if (transaction._sync_conflict) {
    showToast('ابتدا تعارض همگام‌سازی این تسویه را بررسی کنید.', 'error');
    return;
  }
  activePartnerSettlementReconciliationId = String(transaction.id);
  selectedPartnerSettlementVehicleIds = new Set();
  renderPartnerSettlementReconciliation();
  document.getElementById('partnerSettlementReconcilePanel')
    .scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function renderPartnerSettlementReconciliation() {
  const panel = document.getElementById('partnerSettlementReconcilePanel');
  if (!panel) return;
  const transaction = state.dailyTransactions.find((item) =>
    String(item.id) === activePartnerSettlementReconciliationId);
  if (!transaction || transaction.transaction_type !== 'partner_settlement' ||
      transaction.vehicle_id || getPartnerSettlementVehicleAllocations(transaction).length) {
    panel.hidden = true;
    activePartnerSettlementReconciliationId = '';
    selectedPartnerSettlementVehicleIds = new Set();
    return;
  }

  const partner = state.partners.find((item) => String(item.id) === String(transaction.partner_id));
  const options = document.getElementById('partnerSettlementReconcileVehicles');
  const preview = document.getElementById('partnerSettlementReconcilePreview');
  const saveButton = document.getElementById('btnSavePartnerSettlementReconcile');
  panel.hidden = false;
  document.getElementById('partnerSettlementReconcilePayout').textContent =
    `${formatReportDate(transaction.transaction_date)} · ${partner?.name || 'شریک نامشخص'} · ` +
    `${formatNumber(transaction.amount)} افغانی · ${transaction.description || 'بدون شرح'}`;

  const balances = getPartnerVehicleSettlementBalances(transaction.partner_id, transaction.id);
  const eligibleBalances = balances.filter((balance) => balance.outstanding >= 0.01);
  const eligibleIds = new Set(eligibleBalances.map((balance) => String(balance.vehicleId)));
  selectedPartnerSettlementVehicleIds = new Set([...selectedPartnerSettlementVehicleIds]
    .filter((id) => eligibleIds.has(id)));
  options.innerHTML = eligibleBalances.map((balance) => {
    const record = state.records.find((item) => String(item.id) === String(balance.vehicleId));
    if (!record) return '';
    const id = String(balance.vehicleId);
    return `<label class="settlement-vehicle-option">
      <input type="checkbox" data-partner-reconcile-vehicle value="${escapeHtml(id)}"
        ${selectedPartnerSettlementVehicleIds.has(id) ? 'checked' : ''}>
      <span class="settlement-vehicle-label">
        <strong>${escapeHtml(record.plate_number || 'بدون پلیت')}</strong>
        <small>${escapeHtml(record.customer_name || 'نام مشتری ثبت نشده')}</small>
      </span>
      <span class="settlement-vehicle-outstanding">${formatNumber(balance.outstanding)} افغانی</span>
    </label>`;
  }).join('') || '<p class="empty-state-desc">برای این شریک موترِ دارای سهم پرداخت‌نشده پیدا نشد.</p>';

  const partnerBalance = getPartnerSettlementBalance(transaction.partner_id);
  const beforeAfter = `ماندهٔ کلی ${partner?.name || 'شریک'} پیش از پیوند: ` +
    `${formatNumber(partnerBalance?.outstanding || 0)} افغانی؛ پس از پیوند نیز همین مقدار می‌ماند.`;
  const selectedBalances = eligibleBalances.filter((balance) =>
    selectedPartnerSettlementVehicleIds.has(String(balance.vehicleId)));
  let allocations = [];
  let allocationError = '';
  if (selectedBalances.length) {
    try {
      allocations = allocatePartnerSettlementProportionally(transaction.amount, selectedBalances);
    } catch {
      allocationError = 'سهم پرداخت‌نشدهٔ موترهای انتخاب‌شده برای پوشش کامل این تسویه کافی نیست.';
    }
  }
  const allocationPreview = allocations.length
    ? allocations.map((allocation) => {
      const vehicle = state.records.find((item) => String(item.id) === String(allocation.vehicleId));
      return `${vehicle?.plate_number || 'موتر نامشخص'}: ${formatNumber(allocation.amount)} افغانی`;
    }).join('؛ ')
    : 'پیش از پیوند: بدون موتر';
  preview.textContent = allocationError
    ? `${beforeAfter} ${allocationError}`
    : `${beforeAfter} پس از پیوند: ${allocationPreview}. مبلغ همین تسویه: ${formatNumber(transaction.amount)} افغانی.`;
  applyAppPermissions();
  saveButton.disabled = !hasPermission(state.user, 'settle') ||
    !allocations.length || Boolean(allocationError);
}

function savePartnerSettlementReconciliation() {
  if (!ensurePermission('settle')) return;
  const transaction = state.dailyTransactions.find((item) =>
    String(item.id) === activePartnerSettlementReconciliationId);
  if (!transaction || transaction.transaction_type !== 'partner_settlement' ||
      transaction.vehicle_id || getPartnerSettlementVehicleAllocations(transaction).length ||
      transaction._sync_conflict) {
    showToast('این تسویه برای پیوند آماده نیست؛ صفحه را تازه کنید و دوباره بررسی کنید.', 'error');
    return;
  }
  const balances = getPartnerVehicleSettlementBalances(transaction.partner_id, transaction.id)
    .filter((balance) => selectedPartnerSettlementVehicleIds.has(String(balance.vehicleId)));
  let allocations;
  try {
    allocations = allocatePartnerSettlementProportionally(transaction.amount, balances);
  } catch {
    showToast('سهم پرداخت‌نشدهٔ موترهای انتخاب‌شده برای پوشش کامل این تسویه کافی نیست.', 'error');
    renderPartnerSettlementReconciliation();
    return;
  }

  const previous = { ...transaction };
  const updated = {
    ...transaction,
    vehicle_id: allocations.length === 1 ? allocations[0].vehicleId : null,
    updated_at: new Date().toISOString(),
    _pending_sync: true,
  };
  if (allocations.length > 1) {
    updated.vehicle_allocations = allocations.map(({ vehicleId, amount }) => ({
      vehicle_id: vehicleId,
      amount,
    }));
  }
  const nextAuditEvents = [
    ...(state.localAuditEvents || []),
    adminService.createAuditEvent('UPDATE', 'daily_transactions', updated, previous),
  ];
  state.dailyTransactions = state.dailyTransactions.map((item) =>
    String(item.id) === String(transaction.id) ? updated : item);
  persistLocalData('daily', { [STORAGE_KEYS.AUDIT_EVENTS]: nextAuditEvents });
  if (state.localStorageFailedKeys.has(STORAGE_KEYS.DAILY_TRANSACTIONS) ||
      state.localStorageFailedKeys.has(STORAGE_KEYS.AUDIT_EVENTS)) {
    showToast('پیوند ذخیره نشد؛ دادهٔ قبلی محفوظ مانده است. فضای دستگاه را بررسی کنید.', 'error');
    return;
  }
  state.localAuditEvents = nextAuditEvents;
  activePartnerSettlementReconciliationId = '';
  selectedPartnerSettlementVehicleIds = new Set();
  adminService.renderHistory();
  render();
  refreshPartnerSettlementViews();
  showToast('پیوند موترها ذخیره شد؛ مبلغ و ماندهٔ کلی شریک تغییر نکرد.', 'success');
  syncWithSupabase();
}

function refreshPartnerSettlementViews() {
  renderPartnerAccountShareBalances();
  renderPartnerSettlementHistory();
}

function getFullPartnerSettlementPlan() {
  return buildFullPartnerSettlementPlan(state.partners.map((partner) => {
    const balance = getPartnerSettlementBalance(partner.id);
    return {
      partner,
      outstanding: balance?.outstanding || 0,
      drawn: balance?.drawn || 0,
      vehicleBalances: getPartnerVehicleSettlementBalances(partner.id),
    };
  }));
}

function renderFullPartnerSettlementPreview() {
  const preview = document.getElementById('fullPartnerSettlementPreview');
  if (!preview) return;
  const plan = getFullPartnerSettlementPlan();
  const partnerRows = state.partners.map((partner) => {
    const balance = getPartnerSettlementBalance(partner.id);
    const vehicleBalances = getPartnerVehicleSettlementBalances(partner.id);
    const vehicleOutstanding = vehicleBalances.reduce(
      (sum, vehicle) => sum + Math.max(0, Number(vehicle.outstanding) || 0),
      0,
    );
    const issue = plan.issues.find((item) => item.partnerId === String(partner.id));
    const className = issue ? 'is-warning' : '';
    const status = issue
      ? 'نیازمند بررسی؛ صفرکردن خودکار متوقف شد'
      : Number(balance?.outstanding || 0) < -0.005 ? 'برداشت از سهم آینده'
        : Number(balance?.outstanding || 0) <= 0.005 ? 'مانده ندارد' : 'پرداخت کامل لازم است';
    return `<article class="kpi-card ${className}">
      <div class="kpi-label">${escapeHtml(partner.name)} · ${formatNumber(partner.share_percent)}٪</div>
      <div class="kpi-value">${formatNumber(balance?.outstanding || 0)} افغانی</div>
      <div class="kpi-meta">ماندهٔ موترها: ${formatNumber(vehicleOutstanding)} افغانی · برداشت: ${formatNumber(balance?.drawn || 0)} · ${escapeHtml(status)}</div>
      ${issue ? `<div class="form-hint" role="status">${escapeHtml(
        issue.code === 'ADVANCE_EXCEEDS_SHARE'
          ? 'برداشت شخصی از سهم فعلی بیشتر است؛ مانده از سهم‌های آینده کسر می‌شود و فعلاً تسویهٔ دیگری ثبت نمی‌شود.'
          : issue.code === 'OVERPAID_PARTNER'
            ? 'تسویه‌های قبلی از سهم این شریک بیشتر است؛ پیش از تسویهٔ گروهی باید بررسی شود.'
          : `ماندهٔ شریک و ماندهٔ موترها برابر نیست (${formatNumber(issue.partnerOutstanding || 0)} در برابر ${formatNumber(issue.vehicleOutstanding || 0)} افغانی).`,
      )}</div>` : ''}
    </article>`;
  }).join('');

  document.getElementById('fullPartnerSettlementBreakdown').innerHTML = partnerRows;
  const issueMessage = plan.issues.length
    ? plan.issues.some((issue) => issue.code === 'ADVANCE_EXCEEDS_SHARE')
      ? 'تسویهٔ گروهی متوقف شد؛ برداشت شریک از سهم فعلی بیشتر است و باید سهم آینده آن را جبران کند.'
      : 'تسویهٔ گروهی متوقف شد؛ ماندهٔ شریک و موترها برای همه برابر نیست. ثبت‌های قبلی یا پیوند موترها را بررسی کنید.'
    : plan.ready
      ? `مجموع پرداخت کامل: ${formatNumber(plan.total)} افغانی. فقط پس از پرداخت واقعی این مبلغ، تسویه را ثبت کنید.`
      : 'ماندهٔ پرداخت‌نشده‌ای برای تسویهٔ گروهی وجود ندارد.';
  document.getElementById('fullPartnerSettlementStatus').textContent = issueMessage;
  document.getElementById('fullPartnerSettlementTotal').textContent = `${formatNumber(plan.total)} افغانی`;
  preview.hidden = !fullPartnerSettlementPreviewVisible;
  document.getElementById('btnConfirmFullPartnerSettlement').disabled =
    !plan.ready || dailySettlementSaveInProgress || !hasPermission(state.user, 'settle');
  document.getElementById('btnPreviewFullPartnerSettlement').disabled =
    dailySettlementSaveInProgress || !hasPermission(state.user, 'settle');
}

function confirmFullPartnerSettlement() {
  if (dailySettlementSaveInProgress || !ensurePermission('settle')) return;
  const plan = getFullPartnerSettlementPlan();
  if (!plan.ready) {
    renderFullPartnerSettlementPreview();
    showToast(plan.issues.length
      ? 'تسویهٔ گروهی انجام نشد؛ نخست اختلاف ماندهٔ شرکا و موترها را بررسی کنید.'
      : 'مانده‌ای برای تسویهٔ گروهی باقی نمانده است.', 'error');
    return;
  }

  const breakdown = plan.settlements.map((settlement) =>
    `${settlement.partnerName}: ${formatNumber(settlement.amount)} افغانی، ${settlement.vehicleAllocations.length} موتر`,
  ).join('\n');
  const confirmation = [
    `مجموع پرداخت واقعی: ${formatNumber(plan.total)} افغانی`,
    breakdown,
    '',
    'آیا پرداخت کامل به همهٔ شرکای فهرست‌شده انجام شده و ثبت شود؟',
    'این کار تراکنش‌های تسویه را اضافه می‌کند؛ سابقه یا مفاد موترها حذف نمی‌شود.',
  ].join('\n');
  if (!window.confirm(confirmation)) return;

  const now = new Date().toISOString();
  const batchReference = createLocalId().slice(-8);
  const description = `تسویهٔ کامل گروهی شرکا · ${batchReference}`;
  const transactions = plan.settlements.map((settlement) => {
    const id = createLocalId();
    const allocations = settlement.vehicleAllocations;
    return {
      id,
      payout_group_id: id,
      transaction_type: 'partner_settlement',
      category: 'partner_settlement',
      partner_id: settlement.partnerId,
      customer_invoice_id: null,
      vehicle_id: allocations.length === 1 ? allocations[0].vehicleId : null,
      vehicle_allocations: allocations.length > 1
        ? allocations.map(({ vehicleId, amount }) => ({ vehicle_id: vehicleId, amount }))
        : null,
      amount: settlement.amount,
      transaction_date: getTodayInputDate(),
      description,
      created_at: now,
      updated_at: now,
      _pending_sync: true,
    };
  });
  const nextAuditEvents = [
    ...(state.localAuditEvents || []),
    ...transactions.map((transaction) => adminService.createAuditEvent(
      'INSERT',
      'daily_transactions',
      transaction,
    )),
  ];

  dailySettlementSaveInProgress = true;
  state.dailyTransactions = [...transactions, ...state.dailyTransactions];
  try {
    persistLocalData('daily', { [STORAGE_KEYS.AUDIT_EVENTS]: nextAuditEvents });
  } catch (error) {
    dailySettlementSaveInProgress = false;
    fullPartnerSettlementPreviewVisible = true;
    render();
    if (!error?.localStorageWriteFailure) throw error;
    return;
  }
  state.localAuditEvents = nextAuditEvents;
  fullPartnerSettlementPreviewVisible = false;
  render();
  refreshPartnerSettlementViews();
  showToast(`تسویهٔ کامل ${transactions.length} شریک به مبلغ ${formatNumber(plan.total)} افغانی ثبت شد؛ مانده‌ها صفر شد.`, 'success');

  syncWithSupabase().then(() => {
    dailySettlementSaveInProgress = false;
    renderFullPartnerSettlementPreview();
  }, (error) => {
    console.error('Full partner settlement sync failed', error);
    dailySettlementSaveInProgress = false;
    renderFullPartnerSettlementPreview();
  });
}

function renderPartnerAccountShareBalances() {
  const container = document.getElementById('partnerAccountShareBalances');
  if (!container) return;
  container.innerHTML = state.partners.map((partner) => {
    const balance = getPartnerSettlementBalance(partner.id);
    const outstanding = Number(balance?.outstanding) || 0;
    const status = outstanding < -0.005 ? 'برداشت از سهم آینده' : 'باقی‌مانده برای تسویه';
    return `<article class="kpi-card partner-account-share-card">
      <div class="kpi-label">${escapeHtml(partner.name)} · ${formatNumber(partner.share_percent)}٪ سهم</div>
      <div class="kpi-value">${dashboardValueLink(buildPartnerHistoryHref(partner.id), formatNumber(outstanding), `دیدن تسویه‌های ${partner.name}`)}</div>
      <div class="kpi-meta">سهم: ${formatNumber(balance?.earned || 0)} · تسویه: ${formatNumber(balance?.paid || 0)} · برداشت شخصی: ${formatNumber(balance?.drawn || 0)} · ${status}</div>
      <button type="button" class="btn btn-secondary btn-sm" data-permission="settle"
        data-settle-partner="${escapeHtml(partner.id)}" ${outstanding <= 0.005 ? 'disabled' : ''}>
        ثبت تسویه
      </button>
    </article>`;
  }).join('');
  applyAppPermissions();
  renderFullPartnerSettlementPreview();
}

function openPartnerSettlement(partnerId) {
  if (!ensurePermission('settle')) return;
  const balance = getPartnerSettlementBalance(partnerId);
  if (!balance || balance.outstanding <= 0) {
    showToast('این شریک سهم پرداخت‌نشده ندارد.', 'info');
    return;
  }

  resetDailyTransactionForm();
  document.getElementById('dailyTransactionType').value = 'partner_settlement';
  updateDailyTransactionForm('', partnerId);
  document.getElementById('dailyTransactionDate').value = getTodayInputDate();
  setAppView('daily');
  document.getElementById('dailyTransactionForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function getRemittanceGrossAmount(remittanceId) {
  const remittance = getRemittanceById(remittanceId);
  return remittance ? calculateRemittanceSummary(remittance, state.records).totalAmount : 0;
}

function renderSarafVehicleOptions() {
  const select = document.getElementById('sarafVehicleId');
  if (!select) return;
  const selected = select.value;
  select.innerHTML = '<option value="">موتر را انتخاب کنید</option>' + state.records
    .filter((record) => !record.is_sample_record)
    .slice()
    .sort((a, b) => String(a.plate_number || '').localeCompare(String(b.plate_number || ''), 'fa'))
    .map((record) => `<option value="${escapeHtml(record.id)}">${escapeHtml(record.plate_number || 'بدون پلاک')}${record.customer_name ? ` — ${escapeHtml(record.customer_name)}` : ''}</option>`)
    .join('');
  if (state.records.some((record) => String(record.id) === String(selected))) select.value = selected;
}

function renderSarafRemittanceOptions() {
  const select = document.getElementById('sarafRemittanceId');
  if (!select) return;
  const selected = select.value;
  select.innerHTML = '<option value="">حواله را انتخاب کنید</option>' + state.remittances
    .slice()
    .sort((a, b) => String(b.remittance_date || '').localeCompare(String(a.remittance_date || '')))
    .map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.remittance_number || 'بدون شماره')}${item.remittance_date ? ` — ${escapeHtml(item.remittance_date)}` : ''}</option>`)
    .join('');
  if (state.remittances.some((item) => String(item.id) === String(selected))) select.value = selected;
}

function updateSarafTransactionForm() {
  const transactionType = document.getElementById('sarafTransactionType').value;
  const isRepayment = transactionType === 'repayment';
  const isAdvance = transactionType === 'advance';
  const advanceLinkType = document.getElementById('sarafAdvanceLinkType').value;
  const vehicleAdvance = isAdvance && advanceLinkType === 'vehicle';
  const remittanceAdvance = isAdvance && advanceLinkType === 'remittance';
  document.getElementById('sarafAdvanceLinkGroup').hidden = !isAdvance;
  document.getElementById('sarafVehicleGroup').hidden = !vehicleAdvance;
  document.getElementById('sarafRemittanceGroup').hidden = !(isRepayment || remittanceAdvance);
  document.getElementById('sarafVehicleId').required = vehicleAdvance;
  document.getElementById('sarafRemittanceId').required = isRepayment || remittanceAdvance;
  updateSarafRepaymentHint();
}

function updateSarafRepaymentHint() {
  const isRepayment = document.getElementById('sarafTransactionType').value === 'repayment';
  const hint = document.getElementById('sarafRepaymentHint');
  hint.hidden = !isRepayment;
  const amountInput = document.getElementById('sarafTransactionAmount');
  if (!isRepayment) {
    amountInput.removeAttribute('max');
    return;
  }
  const remittanceId = document.getElementById('sarafRemittanceId').value;
  const limit = remittanceId
    ? getSarafRepaymentLimit(remittanceId, getRemittanceGrossAmount(remittanceId), state.sarafTransactions)
    : 0;
  hint.textContent = remittanceId
    ? `حداکثر قابل کسر از این حواله با توجه به بدهی باقی‌مانده: ${formatNumber(limit)}`
    : 'حواله را انتخاب کنید تا مبلغ قابل کسر نمایش داده شود.';
  amountInput.max = limit > 0 ? String(limit) : '';
}

function renderSarafAccount() {
  const start = document.getElementById('sarafHistoryStart')?.value || '';
  const end = document.getElementById('sarafHistoryEnd')?.value || '';
  syncLedgerFilterOptions('saraf');
  const ledgerFilters = getSelectedLedgerFilters('saraf');
  const transactionsInDateRange = filterTransactionsByDateRange(state.sarafTransactions, start, end);
  const transactions = filterSarafLedgerRows(transactionsInDateRange, ledgerFilters, state.records);
  const afnBalance = calculateSarafLedgerByCurrency(transactions, 'AFN');
  const usdBalance = calculateSarafLedgerByCurrency(transactions, 'USD');
  const actualAfnBalance = calculateSarafLedgerByCurrency(state.sarafTransactions, 'AFN');
  const actualUsdBalance = calculateSarafLedgerByCurrency(state.sarafTransactions, 'USD');
  const hasLegacyUsdRows = state.sarafTransactions.some((transaction) => transaction.currency === 'USD');
  document.getElementById('sarafUsdSummary').hidden = !hasLegacyUsdRows;
  const outstanding = document.getElementById('sarafOutstanding');
  if (!outstanding) return;
  document.getElementById('sarafAdvances').textContent = formatNumber(afnBalance.advances);
  document.getElementById('sarafRepayments').textContent = formatNumber(afnBalance.repayments);
  outstanding.textContent = formatNumber(actualAfnBalance.outstanding);
  document.getElementById('sarafUsdAdvances').textContent = formatNumber(usdBalance.advances);
  document.getElementById('sarafUsdRepayments').textContent = formatNumber(usdBalance.repayments);
  document.getElementById('sarafUsdOutstanding').textContent = formatNumber(actualUsdBalance.outstanding);
  renderSarafVehicleOptions();
  renderSarafRemittanceOptions();
  updateSarafTransactionForm();

  const tbody = document.getElementById('sarafTransactionsBody');
  const empty = document.getElementById('sarafTransactionsEmpty');
  const sortedTransactions = transactions.slice()
    .sort((a, b) => String(b.transaction_date || '').localeCompare(String(a.transaction_date || '')));
  tbody.innerHTML = sortedTransactions.map((item) => {
    const vehicle = state.records.find((record) => String(record.id) === String(item.vehicle_id));
    const remittance = getRemittanceById(item.remittance_id);
    const link = item.vehicle_id
      ? vehicle?.plate_number || 'موتر حذف شده'
      : item.remittance_id ? remittance?.remittance_number || 'حواله حذف شده' : 'بدون پیوند';
    const label = item.transaction_type === 'advance'
      ? item.vehicle_id ? 'پیش‌پرداخت مصرف موتر' : 'قرض نقدی صراف'
      : 'تسویه از حواله';
    return `<tr><td>${escapeHtml(formatReportDate(item.transaction_date))}</td><td>${label}</td>
      <td>${escapeHtml(link)}</td><td>${escapeHtml(item.description || '—')}</td>
      <td class="number-col">${formatNumber(item.amount)}</td>
      <td title="${item.currency === 'USD' ? 'ثبت دالری قدیمی؛ محلی و همگام‌نشده' : ''}">${item.currency === 'USD' ? 'دالر · محلی' : 'افغانی'}</td>
      <td class="action-cell"><button type="button" class="action-btn delete" data-permission="delete" data-saraf-transaction-action="delete" data-id="${escapeHtml(item.id)}">حذف</button></td></tr>`;
  }).join('');
  empty.hidden = sortedTransactions.length > 0;
  if (sortedTransactions.length) return;
  const hasDateFilter = Boolean(start || end);
  const hasLinkFilter = Boolean(ledgerFilters.currency !== 'all' || ledgerFilters.vehicleId || ledgerFilters.remittanceId);
  empty.querySelector('.empty-state-title').textContent = hasDateFilter || hasLinkFilter
    ? 'برای فیلتر انتخاب‌شده تراکنشی پیدا نشد'
    : 'تراکنش جان محمد صراف ثبت نشده است';
  empty.querySelector('.empty-state-desc').textContent = hasDateFilter || hasLinkFilter
    ? 'فیلتر تاریخ، ارز، موتر یا حواله را تغییر دهید یا پاک کنید.'
    : 'پیش‌پرداخت صراف یا تسویه از حواله را از فرم بالا ثبت کنید.';
}

function getPartnerStatementData(kind) {
  const isSaraf = kind === 'saraf';
  const start = document.getElementById(isSaraf ? 'sarafHistoryStart' : 'partnerHistoryStart').value || '';
  const end = document.getElementById(isSaraf ? 'sarafHistoryEnd' : 'partnerHistoryEnd').value || '';
  const startDate = start ? parseReportDate(start) : null;
  const endDate = end ? parseReportDate(end) : null;
  if ((start && !startDate) || (end && !endDate) || (startDate && endDate && startDate > endDate)) {
    showToast('بازهٔ تاریخ معتبر نیست؛ تاریخ آغاز را بررسی کنید.', 'error');
    return null;
  }

  const title = isSaraf ? 'صورت‌حساب جان محمد صراف' : 'صورت‌حساب شخصی غفران';
  const headers = isSaraf
    ? ['تاریخ', 'نوع تراکنش', 'موتر / حواله', 'شرح', 'مبلغ', 'ارز']
    : ['تاریخ', 'نوع', 'شرح', 'مبلغ', 'ارز'];

  if (!isSaraf) {
    const { transactions, totals } = summarizePartnerTransactions(
      state.partnerTransactions, PERSONAL_PARTNER_ID, start, end,
    );
    const sorted = transactions.slice()
      .sort((a, b) => String(b.transaction_date || '').localeCompare(String(a.transaction_date || '')));
    const rows = sorted.map((item) => [
      String(item.transaction_date || ''),
      item.transaction_type === 'income' ? 'درآمد شخصی' : 'مصرف شخصی',
      item.description || '—',
      Number(item.amount) || 0,
      item.currency === 'USD' ? 'دالر' : 'افغانی',
    ]);
    const summaryGroups = [
      { currency: 'افغانی', items: [
        ['جمع درآمد در بازه', totals.AFN.income],
        ['جمع مصارف در بازه', totals.AFN.expense],
        ['مانده در بازه', totals.AFN.income - totals.AFN.expense],
      ] },
      { currency: 'دالر', items: [
        ['جمع درآمد در بازه', totals.USD.income],
        ['جمع مصارف در بازه', totals.USD.expense],
        ['مانده در بازه', totals.USD.income - totals.USD.expense],
      ] },
    ];
    const summaryRows = summaryGroups.flatMap((group) => group.items.map(([label, amount]) => [
      '', label, '', amount, group.currency,
    ]));
    return { title, start, end, headers, rows, summaryGroups, summaryRows };
  }

  const transactions = filterTransactionsByDateRange(state.sarafTransactions, start, end)
    .slice()
    .sort((a, b) => String(b.transaction_date || '').localeCompare(String(a.transaction_date || '')));
  const byCurrency = {
    AFN: calculateSarafLedger(transactions.filter((item) => item.currency !== 'USD')),
    USD: calculateSarafLedger(transactions.filter((item) => item.currency === 'USD')),
  };
  const rows = transactions.map((item) => {
    const vehicle = state.records.find((record) => String(record.id) === String(item.vehicle_id));
    const remittance = getRemittanceById(item.remittance_id);
    const linkedRecord = item.vehicle_id
      ? vehicle?.plate_number || 'موتر حذف شده'
      : item.remittance_id ? remittance?.remittance_number || 'حواله حذف شده' : 'بدون پیوند';
    const label = item.transaction_type === 'advance'
      ? item.vehicle_id ? 'پیش‌پرداخت مصرف موتر' : 'قرض نقدی صراف'
      : 'تسویه از حواله';
    return [
      String(item.transaction_date || ''),
      label,
      linkedRecord,
      item.description || '—',
      Number(item.amount) || 0,
      item.currency === 'USD' ? 'دالر · محلی و همگام‌نشده' : 'افغانی',
    ];
  });
  const summaryGroups = [
    { currency: 'افغانی', items: [
      ['مجموع پیش‌پرداخت', byCurrency.AFN.advances],
      ['مجموع تسویه', byCurrency.AFN.repayments],
      ['مانده در بازه', byCurrency.AFN.outstanding],
    ] },
    ...(transactions.some((item) => item.currency === 'USD') ? [{ currency: 'دالر (قدیمی، محلی و همگام‌نشده)', items: [
      ['مجموع قرض', byCurrency.USD.advances],
      ['مجموع تسویه', byCurrency.USD.repayments],
      ['مانده در بازه', byCurrency.USD.outstanding],
    ] }] : []),
  ];
  const summaryRows = summaryGroups.flatMap((group) => group.items.map(([label, amount]) => [
    '', label, '', '', amount, group.currency,
  ]));
  return { title, start, end, headers, rows, summaryGroups, summaryRows };
}

function renderPartnerStatement(data) {
  const section = document.getElementById('partnerStatementPrint');
  const period = data.start || data.end
    ? `<div class="partner-statement-period"><span>از تاریخ</span><b dir="ltr">${escapeHtml(data.start || '—')}</b><span>تا تاریخ</span><b dir="ltr">${escapeHtml(data.end || '—')}</b></div>`
    : '<p class="partner-statement-period">تمام تاریخ‌ها</p>';
  const headers = data.headers.map((header) => `<th scope="col">${escapeHtml(header)}</th>`).join('');
  const rows = data.rows.map((row) => `<tr>${row.map((cell) => {
    const isAmount = typeof cell === 'number';
    const text = isAmount ? formatNumber(cell) : String(cell ?? '');
    return `<td${isAmount ? ' class="number-col"' : ''}>${escapeHtml(text)}</td>`;
  }).join('')}</tr>`).join('');
  const emptyNotice = data.rows.length ? '' : '<p class="partner-statement-empty">در این بازه تراکنشی ثبت نشده است.</p>';
  const summaries = data.summaryGroups.map((group) => `<section class="partner-statement-currency">
    <h3>${escapeHtml(group.currency)}</h3>
    <dl>${group.items.map(([label, amount]) => `<div><dt>${escapeHtml(label)}</dt><dd dir="ltr">${formatNumber(amount)}</dd></div>`).join('')}</dl>
  </section>`).join('');
  section.innerHTML = `<article class="partner-statement-sheet" dir="rtl">
    <header class="partner-statement-heading"><h1>${escapeHtml(data.title)}</h1>${period}</header>
    <div class="partner-statement-table-wrap">${emptyNotice}<table class="partner-statement-table">
      <thead><tr>${headers}</tr></thead><tbody>${rows}</tbody>
    </table></div>
    <section class="partner-statement-totals"><h2>جمع‌های بازه به تفکیک ارز</h2><div class="partner-statement-currencies">${summaries}</div></section>
  </article>`;
}

function printPartnerStatement(kind) {
  const data = getPartnerStatementData(kind);
  if (!data) return;
  renderPartnerStatement(data);
  const section = document.getElementById('partnerStatementPrint');
  section.hidden = false;
  document.body.classList.add('print-partner-statement');
  window.addEventListener('afterprint', () => {
    document.body.classList.remove('print-partner-statement');
    section.hidden = true;
    section.replaceChildren();
  }, { once: true });
  window.print();
}

function downloadPartnerStatement(kind) {
  const data = getPartnerStatementData(kind);
  if (!data) return;
  const csvRows = serializePartnerStatementCsv({
    title: data.title,
    start: data.start,
    end: data.end,
    headers: data.headers,
    rows: data.rows,
    summaryRows: data.summaryRows,
  });
  const blob = new Blob([csvRows], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const filePrefix = kind === 'saraf' ? 'jan-mohammad-saraf' : 'ghofran-personal';
  link.href = url;
  link.download = `${filePrefix}-${data.start || 'all'}-${data.end || 'all'}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('صورت‌حساب بازه به شکل فایل CSV ذخیره شد.', 'success');
}

function handleSarafTransactionSubmit(event) {
  event.preventDefault();
  if (!ensurePermission('write')) return;
  const transactionType = document.getElementById('sarafTransactionType').value;
  const amount = Number(document.getElementById('sarafTransactionAmount').value);
  const transactionDate = document.getElementById('sarafTransactionDate').value;
  const vehicleId = document.getElementById('sarafVehicleId').value;
  const remittanceId = document.getElementById('sarafRemittanceId').value;
  const advanceLinkType = document.getElementById('sarafAdvanceLinkType').value;
  const vehicleAdvance = transactionType === 'advance' && advanceLinkType === 'vehicle';
  const remittanceAdvance = transactionType === 'advance' && advanceLinkType === 'remittance';
  if (!Number.isFinite(amount) || amount <= 0 || !transactionDate) {
    showToast('مبلغ و تاریخ معتبر وارد کنید.', 'error');
    return;
  }
  if (vehicleAdvance && !vehicleId) {
    showToast('موتر مرتبط با پیش‌پرداخت را انتخاب کنید.', 'error');
    return;
  }
  if (remittanceAdvance && !remittanceId) {
    showToast('حوالهٔ مرتبط با قرض نقدی را انتخاب کنید.', 'error');
    return;
  }
  if (transactionType === 'repayment') {
    const limit = getSarafRepaymentLimit(remittanceId, getRemittanceGrossAmount(remittanceId), state.sarafTransactions);
    if (!remittanceId || amount - limit > 0.005) {
      showToast(`مبلغ تسویه از بدهی صراف و خالص حواله بیشتر است. حداکثر مبلغ مجاز ${formatNumber(limit)} می‌باشد.`, 'error');
      return;
    }
  }
  const now = new Date().toISOString();
  state.sarafTransactions.unshift({
    id: createLocalId(),
    transaction_type: transactionType,
    amount: Number(amount.toFixed(2)),
    transaction_date: transactionDate,
    vehicle_id: vehicleAdvance ? vehicleId : null,
    remittance_id: transactionType === 'repayment' || remittanceAdvance ? remittanceId : null,
    description: document.getElementById('sarafTransactionDescription').value.trim(),
    created_at: now,
    updated_at: now,
    _pending_sync: true,
  });
  recordAudit('INSERT', 'saraf_transactions', state.sarafTransactions[0]);
  saveLocalSarafData();
  event.target.reset();
  document.getElementById('sarafTransactionDate').value = getTodayInputDate();
  updateSarafTransactionForm();
  render();
  showToast(transactionType === 'advance' ? 'پیش‌پرداخت صراف ثبت شد.' : 'تسویه از حواله ثبت شد.', 'success');
  syncWithSupabase();
}

function handleSarafTransactionAction(event) {
  const button = event.target.closest('[data-saraf-transaction-action="delete"]');
  if (!button) return;
  if (!ensurePermission('delete')) return;
  const id = button.dataset.id;
  const transaction = state.sarafTransactions.find((item) => String(item.id) === String(id));
  if (!transaction) return;
  const warning = transaction.transaction_type === 'repayment'
    ? 'این تسویه حذف شود؟ با حذف آن بدهی باقی‌مانده به صراف دوباره افزایش می‌یابد.'
    : 'این پیش‌پرداخت حذف شود؟ مصارف ثبت‌شده در رکورد موتر تغییر نمی‌کند.';
  if (!confirm(warning)) return;
  recordAudit('DELETE', 'saraf_transactions', transaction);
  state.sarafTransactions = state.sarafTransactions.filter((item) => String(item.id) !== String(id));
  if (isUuid(id)) state.pendingSarafTransactionDeletes.push(id);
  saveLocalSarafData();
  render();
  syncWithSupabase();
}

function handlePartnerTransactionSubmit(event) {
  event.preventDefault();
  if (!ensurePermission('write')) return;
  const amount = Number(document.getElementById('partnerTransactionAmount').value);
  const transactionDate = document.getElementById('partnerTransactionDate').value;
  if (!Number.isFinite(amount) || amount <= 0 || !transactionDate) {
    showToast('مبلغ و تاریخ معتبر وارد کنید.', 'error');
    return;
  }
  const now = new Date().toISOString();
  const transaction = {
    id: createLocalId(),
    partner_id: PERSONAL_PARTNER_ID,
    transaction_type: document.getElementById('partnerTransactionType').value,
    currency: document.getElementById('partnerTransactionCurrency').value === 'USD' ? 'USD' : 'AFN',
    amount,
    transaction_date: transactionDate,
    description: document.getElementById('partnerTransactionDescription').value.trim(),
    created_at: now,
    updated_at: now,
    _pending_sync: true,
  };
  state.partnerTransactions.unshift(transaction);
  recordAudit('INSERT', 'partner_transactions', transaction);
  saveLocalPartnerData();
  event.target.reset();
  document.getElementById('partnerTransactionDate').value = getTodayInputDate();
  render();
  showToast('تراکنش شخصی ذخیره شد.', 'success');
  syncWithSupabase();
}

function handlePartnerTransactionAction(event) {
  const button = event.target.closest('[data-partner-transaction-action="delete"]');
  if (!button) return;
  if (!ensurePermission('delete')) return;
  if (!confirm('این تراکنش شخصی حذف شود؟')) return;
  const id = button.dataset.id;
  recordAudit('DELETE', 'partner_transactions', state.partnerTransactions.find((item) => item.id === id));
  state.partnerTransactions = state.partnerTransactions.filter((item) => item.id !== id);
  if (isUuid(id)) state.pendingPartnerTransactionDeletes.push(id);
  saveLocalPartnerData();
  render();
  syncWithSupabase();
}

function updateDailyTransactionForm(selectedCategory = '', selectedPartnerId = '') {
  const transactionType = document.getElementById('dailyTransactionType').value;
  const editingId = document.getElementById('dailyTransactionId').value;
  const existing = editingId
    ? state.dailyTransactions.find((transaction) => String(transaction.id) === String(editingId))
    : null;
  const categoryGroup = document.getElementById('dailyCategoryGroup');
  const categorySelect = document.getElementById('dailyTransactionCategory');
  const partnerGroup = document.getElementById('dailyTransactionPartnerGroup');
  const partnerSelect = document.getElementById('dailyTransactionPartner');
  const previousPartnerId = selectedPartnerId || partnerSelect.value;
  const isSettlement = transactionType === 'partner_settlement';
  const isPartnerDraw = transactionType === 'partner_draw';
  const isPartnerEntry = isSettlement || isPartnerDraw;
  const isAdvance = transactionType === 'border_advance';
  const isAdvanceReturn = transactionType === 'border_advance_return';
  const existingAllocations = existing ? getPartnerSettlementVehicleAllocations(existing) : [];
  const showSettlementVehicles = isSettlement && (!existing || existingAllocations.length > 1);
  document.getElementById('dailySettlementVehiclesGroup').hidden = !showSettlementVehicles;
  const vehicleLabel = document.getElementById('dailyTransactionVehicleId').closest('label');
  vehicleLabel.hidden = isPartnerDraw || showSettlementVehicles ||
    (isSettlement && existing?.transaction_type === 'partner_settlement');

  categoryGroup.hidden = transactionType !== 'expense';
  partnerGroup.hidden = !isPartnerEntry;
  document.getElementById('dailyAdvanceRecipientGroup').hidden = !isAdvance;
  document.getElementById('dailyAdvanceRecipient').required = isAdvance;
  document.getElementById('dailyAdvanceLinkGroup').hidden = !isAdvanceReturn;
  document.getElementById('dailyAdvanceLinkLabel').textContent = 'پیش‌پرداخت برای برگشت';
  if (!isAdvanceReturn) document.getElementById('dailyAdvanceTransactionId').value = '';
  if (!isAdvance) document.getElementById('dailyAdvanceRecipient').value = '';
  document.getElementById('dailyPaymentSourceGroup').hidden =
    !['expense', 'border_advance', 'partner_draw'].includes(transactionType);
  if (!['expense', 'border_advance', 'partner_draw'].includes(transactionType)) {
    document.getElementById('dailyPaymentSource').value = 'company_cash';
    document.getElementById('dailyFundingRemittanceId').value = '';
  }
  renderDailyFundingRemittanceOptions();
  categorySelect.innerHTML = [
    ['border_consumption', 'مصرف سرحدی'],
    ['other_expense', 'مصارف دیگر'],
  ].map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
  if (['border_consumption', 'other_expense'].includes(selectedCategory)) {
    categorySelect.value = selectedCategory;
  }

  partnerSelect.innerHTML = state.partners.map((partner) =>
    `<option value="${escapeHtml(partner.id)}">${escapeHtml(partner.name)}</option>`).join('');
  if (state.partners.some((partner) => String(partner.id) === String(previousPartnerId))) {
    partnerSelect.value = previousPartnerId;
  }
  renderDailySettlementVehicleOptions(
    existingAllocations.length > 1
      ? new Set(existingAllocations.map((allocation) => String(allocation.vehicleId)))
      : undefined,
    existing?.id || '',
  );
  updateDailyPaymentSourceForm();
  renderDailyAdvanceOptions(
    isAdvanceReturn ? document.getElementById('dailyAdvanceTransactionId').value : '',
    existing?.id || '',
  );
  updateDailyPartnerHint();
  renderDailyInvoiceOptions();
  updateDailyInvoiceHint();
  applyAppPermissions();
}

function updateDailyPaymentSourceForm() {
  const transactionType = document.getElementById('dailyTransactionType').value;
  const isExpense = transactionType === 'expense';
  const isAdvance = transactionType === 'border_advance';
  const isPartnerDraw = transactionType === 'partner_draw';
  const isAdvanceReturn = transactionType === 'border_advance_return';
  const source = document.getElementById('dailyPaymentSource').value || 'company_cash';
  const fundingGroup = document.getElementById('dailyFundingRemittanceGroup');
  const fundingSelect = document.getElementById('dailyFundingRemittanceId');
  const advanceGroup = document.getElementById('dailyAdvanceLinkGroup');
  const advanceSelect = document.getElementById('dailyAdvanceTransactionId');
  const vehicleSelect = document.getElementById('dailyTransactionVehicleId');
  const vehicleLabel = vehicleSelect.closest('label')?.querySelector('.form-label');
  const sourceGroup = document.getElementById('dailyPaymentSourceGroup');
  sourceGroup.hidden = !isExpense && !isAdvance && !isPartnerDraw;
  sourceGroup.querySelector('.form-label').textContent = isPartnerDraw
    ? 'برداشت از کدام پول پرداخت شد؟' : 'مصرف از کدام پول پرداخت شد؟';
  sourceGroup.querySelectorAll('option').forEach((option) => {
    option.hidden = isAdvance || isPartnerDraw
      ? !['company_cash', 'remittance_cash'].includes(option.value)
      : isExpense && option.value === 'saraf_deduction' ? false
        : !isExpense && option.value !== 'company_cash';
  });
  if ((isAdvance || isPartnerDraw) && !['company_cash', 'remittance_cash'].includes(source)) {
    document.getElementById('dailyPaymentSource').value = 'company_cash';
  }
  const currentSource = document.getElementById('dailyPaymentSource').value || 'company_cash';
  const requiresRemittance = (isExpense || isAdvance || isPartnerDraw) &&
    (currentSource === 'remittance_cash' || (isExpense && currentSource === 'saraf_deduction'));
  fundingGroup.hidden = !requiresRemittance;
  fundingSelect.required = requiresRemittance;
  if (!requiresRemittance) fundingSelect.value = '';
  const usesAdvance = isExpense && currentSource === 'border_advance';
  const needsAdvance = usesAdvance || isAdvanceReturn;
  advanceGroup.hidden = !needsAdvance;
  advanceSelect.required = needsAdvance;
  advanceGroup.querySelector('#dailyAdvanceLinkLabel').textContent = isAdvanceReturn
    ? 'پیش‌پرداخت برای برگشت' : 'پیش‌پرداخت مربوط به این مصرف';
  renderDailyAdvanceOptions(
    advanceSelect.value,
    document.getElementById('dailyTransactionId').value || '',
  );
  vehicleSelect.required = isExpense && currentSource === 'saraf_deduction';
  if (vehicleLabel) vehicleLabel.textContent = vehicleSelect.required
    ? 'موتر مرتبط (برای ثبت پرداخت صراف الزامی)' : 'موتر مرتبط (اختیاری)';
  document.getElementById('dailyFundingRemittanceLabel').textContent = currentSource === 'saraf_deduction'
    ? 'حواله‌ای که صراف از آن کسر می‌کند'
    : isAdvance ? 'حوالهٔ منبع پیش‌پرداخت'
    : isPartnerDraw ? 'حواله‌ای که برداشت از نقد آن پرداخت شد'
    : 'حواله‌ای که هزینه از نقد آن پرداخت می‌شود';
  document.getElementById('dailyFundingRemittanceHint').textContent = currentSource === 'saraf_deduction'
    ? 'این هزینه یک‌بار از مفاد موتر کم می‌شود؛ مبلغ کسر حواله را جدا در دفتر صراف ثبت کنید. از نقد شرکت کسر نمی‌شود.'
    : isAdvance
      ? 'مبلغ این پیش‌پرداخت از نقد حواله کم می‌شود؛ هزینهٔ واقعی هنگام تصفیه جدا ثبت می‌گردد.'
      : isPartnerDraw
        ? 'برداشت از ماندهٔ نقدیِ واقعاً دریافت‌شدهٔ این حواله کم می‌شود؛ موتر یا مفاد شرکت تغییر نمی‌کند.'
      : 'این هزینه از نقدی کم می‌شود که واقعاً از همین حواله دریافت کرده‌اید. موتر پیوندشده باید از همان حواله باشد.';
  const hint = document.getElementById('dailyAdvanceBalanceHint');
  if (hint && needsAdvance) {
    const balance = advanceSelect.value && getBorderAdvanceBalance(
      advanceSelect.value,
      state.dailyTransactions,
      document.getElementById('dailyTransactionId').value || '',
    );
    hint.textContent = balance
      ? `پیش‌پرداخت: ${formatNumber(balance.amount)}؛ مصرف نهایی: ${formatNumber(balance.expenseSettled)}؛ برگشت: ${formatNumber(balance.returned)}؛ مانده: ${formatNumber(balance.outstanding)} افغانی.`
      : isAdvanceReturn ? 'پیش‌پرداخت را انتخاب کنید تا برگشت از مانده بیشتر نشود.'
        : 'پیش‌پرداختی را انتخاب کنید که هزینه از آن پرداخت شده است.';
  }
}

function renderDailyAdvanceOptions(selectedId = '', excludedTransactionId = '') {
  const select = document.getElementById('dailyAdvanceTransactionId');
  if (!select) return;
  const existing = state.dailyTransactions.find((row) =>
    String(row.id) === String(excludedTransactionId));
  const preserveId = selectedId || existing?.advance_transaction_id || '';
  const balances = getBorderAdvanceBalances(state.dailyTransactions)
    .filter((balance) => balance.outstanding > 0.005 ||
      String(balance.advance.id) === String(preserveId));
  select.innerHTML = '<option value="">پیش‌پرداخت را انتخاب کنید</option>' + balances.map((balance) => {
    const recipient = balance.advance.advance_recipient || 'بدون نام';
    const date = formatReportDate(balance.advance.transaction_date);
    return `<option value="${escapeHtml(balance.advance.id)}">${escapeHtml(recipient)} · ${escapeHtml(date)} · مانده ${formatNumber(balance.outstanding)}</option>`;
  }).join('');
  if (balances.some((balance) => String(balance.advance.id) === String(preserveId))) {
    select.value = preserveId;
  }
}

function getPartnerSettlementBalance(partnerId, excludedTransactionId = '') {
  const partner = state.partners.find((item) => String(item.id) === String(partnerId));
  if (!partner) return null;
  const afnDailyTransactions = getAfnDailyTransactions();
  const companyProfit = calculateRemittanceTotals(
    state.remittances,
    state.records,
    afnDailyTransactions,
  ).netProfit;
  return calculatePartnerSettlementBalance(
    companyProfit,
    partner,
    afnDailyTransactions,
    excludedTransactionId,
  );
}

function getPartnerVehicleSettlementBalances(partnerId, excludedTransactionId = '') {
  const partner = state.partners.find((item) => String(item.id) === String(partnerId));
  if (!partner) return [];
  const remittanceIds = new Set(state.remittances.map((remittance) => String(remittance.id)));
  const afnTransactions = getAfnDailyTransactions();
  const vehicleProfits = state.records
    .filter((record) => !record.is_sample_record && remittanceIds.has(String(record.remittance_id)))
    .map((record) => {
      const directDailyExpenses = afnTransactions
        .filter((transaction) =>
          transaction.transaction_type === 'expense' &&
          String(transaction.vehicle_id || '') === String(record.id))
        .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);
      return {
        id: record.id,
        netProfit: computeRecordValues(record).net_profit - directDailyExpenses,
      };
    });
  return calculateVehicleSettlementBalances(
    partner,
    vehicleProfits,
    afnTransactions,
    excludedTransactionId,
  );
}

function renderDailySettlementVehicleOptions(selectedVehicleIds = null, excludedTransactionId = '') {
  const options = document.getElementById('dailySettlementVehicleOptions');
  if (!options) return;
  const partnerId = document.getElementById('dailyTransactionPartner').value;
  const selected = selectedVehicleIds || new Set(
    [...options.querySelectorAll('input[data-settlement-vehicle]:checked')]
      .map((input) => String(input.value)),
  );
  const balances = getPartnerVehicleSettlementBalances(partnerId, excludedTransactionId);
  if (!balances.length) {
    options.innerHTML = '<p class="empty-state-desc">برای این شریک موترِ دارای سهم پرداخت‌نشده پیدا نشد.</p>';
    return;
  }
  options.innerHTML = balances.map((balance) => {
    const record = state.records.find((item) => String(item.id) === String(balance.vehicleId));
    if (!record) return '';
    const hasShare = balance.earned >= 0.01;
    const isSettled = hasShare && balance.outstanding < 0.01;
    const isChecked = hasShare && !isSettled && selected.has(String(record.id));
    return `<label class="settlement-vehicle-option">
      <input type="checkbox" data-settlement-vehicle value="${escapeHtml(record.id)}"
        ${isChecked ? 'checked' : ''} ${!hasShare || isSettled ? 'disabled' : ''}>
      <span class="settlement-vehicle-label">
        <strong>${escapeHtml(record.plate_number || 'بدون پلیت')}</strong>
        <small>${escapeHtml(record.customer_name || 'نام مشتری ثبت نشده')}</small>
      </span>
      <span class="settlement-vehicle-outstanding ${isSettled ? 'is-settled' : ''}">
        ${hasShare ? `${formatNumber(balance.outstanding)} افغانی${isSettled ? ' · تسویه شد' : ''}` : 'سهم ندارد'}
      </span>
    </label>`;
  }).join('');
}

function updateDailyPartnerHint() {
  const hint = document.getElementById('dailyPartnerHint');
  const drawHint = document.getElementById('dailyPartnerDrawHint');
  if (!hint || !drawHint) return;
  const isSettlement = document.getElementById('dailyTransactionType').value === 'partner_settlement';
  const isDraw = document.getElementById('dailyTransactionType').value === 'partner_draw';
  hint.hidden = !isSettlement;
  drawHint.hidden = !isDraw;
  if (isDraw) {
    const partnerId = document.getElementById('dailyTransactionPartner').value;
    const editingId = document.getElementById('dailyTransactionId').value;
    const balance = getPartnerSettlementBalance(partnerId, editingId);
    drawHint.textContent = balance
      ? `سهم فعلی: ${formatNumber(balance.earned)} · تسویه: ${formatNumber(balance.paid)} · برداشت‌های قبلی: ${formatNumber(balance.drawn)} افغانی. این برداشت هزینهٔ شرکت نیست و از سهم بعدی همین شریک کم می‌شود. کسر موترها متناسب با سهم باقی‌مانده پخش می‌گردد.`
      : 'ابتدا شریکی را انتخاب کنید.';
    return;
  }
  if (!isSettlement) return;

  const partnerId = document.getElementById('dailyTransactionPartner').value;
  const editingId = document.getElementById('dailyTransactionId').value;
  const balance = getPartnerSettlementBalance(partnerId, editingId);
  if (!balance) {
    hint.textContent = 'ابتدا شریک را انتخاب کنید.';
    return;
  }
  const existing = editingId
    ? state.dailyTransactions.find((transaction) => String(transaction.id) === String(editingId))
    : null;
  const existingAllocations = existing ? getPartnerSettlementVehicleAllocations(existing) : [];
  const vehicleBalances = getPartnerVehicleSettlementBalances(partnerId, editingId);
  const selectedIds = existing
    ? existingAllocations.map((allocation) => String(allocation.vehicleId))
    : document.getElementById('dailyTransactionId').value
      ? [document.getElementById('dailyTransactionVehicleId').value].filter(Boolean)
      : [...document.querySelectorAll('#dailySettlementVehicleOptions input[data-settlement-vehicle]:checked')]
        .map((input) => String(input.value));
  if (!selectedIds.length) {
    hint.textContent = existing
      ? `این تسویهٔ قبلی به موتر وصل نیست؛ ماندهٔ کلی ${balance.partner.name}: ${formatNumber(balance.outstanding)} افغانی.`
      : `ماندهٔ کلی ${balance.partner.name}: ${formatNumber(balance.outstanding)} افغانی. برای ثبت تسویه، موترهای شامل پرداخت را انتخاب کنید.`;
    return;
  }
  const selectedBalances = vehicleBalances.filter((item) => selectedIds.includes(String(item.vehicleId)));
  const vehicleOutstanding = selectedBalances.reduce((sum, item) => sum + item.outstanding, 0);
  const maxAllowed = Math.max(0, Math.min(balance.outstanding, vehicleOutstanding));
  hint.textContent = maxAllowed > 0
    ? `ماندهٔ کلی شریک: ${formatNumber(balance.outstanding)}؛ سهم باقی‌ماندهٔ موترهای انتخاب‌شده: ${formatNumber(vehicleOutstanding)}؛ حداکثر این تسویه: ${formatNumber(maxAllowed)} افغانی.`
    : `برای موترهای انتخاب‌شده سهم قابل‌پرداخت باقی نمانده است.`;
}

function renderDailyPartnerBalances() {
  const container = document.getElementById('dailyPartnerBalances');
  if (!container) return;
  container.innerHTML = state.partners.map((partner) => {
    const balance = getPartnerSettlementBalance(partner.id);
    const dueLabel = balance.outstanding < -0.005 ? 'برداشت از سهم آینده' : 'باقی‌مانده برای تسویه';
    return `<article class="kpi-card" style="--card-accent:#557d83">
      <div class="kpi-label">${escapeHtml(partner.name)} · ${formatNumber(partner.share_percent)}٪</div>
      <div class="kpi-value">${formatNumber(balance.outstanding)}</div>
      <div class="kpi-meta">${dueLabel}؛ سهم: ${formatNumber(balance.earned)}، تسویه: ${formatNumber(balance.paid)}، برداشت: ${formatNumber(balance.drawn)}</div>
    </article>`;
  }).join('');
}

function renderDailyLedger() {
  const filter = document.getElementById('dailyFilterDate');
  if (!filter) return;
  syncLedgerFilterOptions('daily');
  const params = getLedgerQueryParams();
  if (params.get('allDates') === '1') filter.value = '';
  else if (params.get('date')) filter.value = params.get('date');
  else if (!filter.value) filter.value = getTodayInputDate();
  renderDailyCashDrawer(filter.value || getTodayInputDate());
  const ledgerFilters = getSelectedLedgerFilters('daily');
  const transactions = filterDailyLedgerRows(state.dailyTransactions, {
    ...ledgerFilters,
    currency: ['AFN', 'USD'].includes(ledgerFilters.currency) ? ledgerFilters.currency : 'AFN',
    transactionType: ledgerFilters.transactionType || 'all',
  }, state.records)
    .slice()
    .sort((a, b) => String(b.created_at || b.updated_at || '').localeCompare(String(a.created_at || a.updated_at || '')));
  const totals = calculateDailyLedgerSummary(transactions);
  document.getElementById('dailyIncomeTotal').textContent = formatNumber(totals.income);
  document.getElementById('dailyCustomerPayments').textContent = formatNumber(totals.customerPayments);
  document.getElementById('dailyExpenseTotal').textContent = formatNumber(totals.expenses);
  document.getElementById('dailyCashExpenseTotal').textContent = formatNumber(totals.cashExpenses);
  document.getElementById('dailySarafExpenseTotal').textContent = formatNumber(totals.sarafPaidExpenses);
  document.getElementById('dailyBorderTotal').textContent = formatNumber(totals.borderConsumption);
  document.getElementById('dailyBorderAdvanceTotal').textContent = formatNumber(totals.advances);
  document.getElementById('dailyBorderAdvanceReturns').textContent = formatNumber(totals.advanceReturns);
  document.getElementById('dailySettlementTotal').textContent = formatNumber(totals.settlements);
  document.getElementById('dailyPartnerDrawTotal').textContent = formatNumber(totals.partnerDraws);
  document.getElementById('dailyCashNet').textContent = formatNumber(totals.cashNet);
  renderDailyPartnerBalances();
  document.getElementById('dailyPeriodReportsBody').innerHTML = getDailyPeriodReports().map((row) => `<tr>
    <td>${escapeHtml(row['بازه'])}</td>
    ${['درآمد', 'دریافت مشتری', 'مصارف', 'پرداخت نقدی شرکت/حواله', 'پرداخت صراف', 'مصرف سرحدی', 'پیش‌پرداخت سرحدی', 'برگشت پیش‌پرداخت', 'تسویه شرکا', 'برداشت شخصی شرکا', 'خالص نقدی'].map((key) => `<td class="number-col">${formatNumber(row[key])}</td>`).join('')}
  </tr>`).join('');
  renderRemittanceCashPeriodReports();

  const body = document.getElementById('dailyTransactionsBody');
  renderPartnerDrawHistory();
  body.innerHTML = groupPartnerSettlementRows(transactions).map((transaction) => {
    const transactionTypeLabel = transaction.transaction_type === 'income' ? 'درآمد'
      : transaction.transaction_type === 'expense' ? 'مصرف'
        : transaction.transaction_type === 'customer_payment' ? 'دریافت مشتری'
          : transaction.transaction_type === 'border_advance' ? 'پیش‌پرداخت مصرف سرحدی'
            : transaction.transaction_type === 'border_advance_return' ? 'برگشت ماندهٔ پیش‌پرداخت'
              : transaction.transaction_type === 'partner_draw' ? 'برداشت شخصی شریک'
                : 'تسویه شریک';
    const categoryLabel = ['partner_settlement', 'partner_draw'].includes(transaction.transaction_type)
      ? state.partners.find((partner) => String(partner.id) === String(transaction.partner_id))?.name || 'شریک حذف‌شده'
      : transaction.transaction_type === 'customer_payment'
        ? state.customerInvoices.find((invoice) => invoice.id === transaction.customer_invoice_id)?.invoice_number || 'فاکتور ناموجود'
      : transaction.transaction_type === 'border_advance' ? transaction.advance_recipient || 'گیرندهٔ پیش‌پرداخت'
        : transaction.transaction_type === 'border_advance_return' ? 'برگشت مانده'
      : transaction.category === 'border_consumption' ? 'مصرف سرحدی'
        : transaction.category === 'other_expense' ? 'مصارف دیگر' : 'درآمد روزانه';
    const vehicleAllocations = getPartnerSettlementVehicleAllocations(transaction);
    const vehicleLabel = vehicleAllocations.length
      ? vehicleAllocations.map((allocation) => {
        const vehicle = state.records.find((record) => String(record.id) === String(allocation.vehicleId));
        return `${vehicle?.plate_number || 'موتر نامشخص'}: ${formatNumber(allocation.amount)} افغانی`;
      }).join('، ')
      : state.records.find((record) => String(record.id) === String(transaction.vehicle_id))?.plate_number || '—';
    const linkedAdvance = transaction.advance_transaction_id && state.dailyTransactions.find((row) =>
      String(row.id) === String(transaction.advance_transaction_id));
    const fundingRemittanceLabel = linkedAdvance
      ? `${linkedAdvance.advance_recipient || 'پیش‌پرداخت'} · ${formatNumber(linkedAdvance.amount)}`
      : getRemittanceById(transaction.funding_remittance_id)?.remittance_number || '—';
    const paymentSourceLabel = ['expense', 'border_advance', 'partner_draw'].includes(transaction.transaction_type)
      ? getExpensePaymentSourceLabel(transaction)
      : transaction.transaction_type === 'border_advance_return' ? 'بازگشت به صندوق' : '—';
    return `<tr>
      <td>${escapeHtml(formatReportDate(transaction.transaction_date))}</td>
      <td>${transactionTypeLabel}</td>
      <td>${escapeHtml(categoryLabel)}</td>
      <td>${escapeHtml(vehicleLabel)}</td>
      <td>${escapeHtml(paymentSourceLabel)}</td>
      <td>${escapeHtml(fundingRemittanceLabel)}</td>
      <td>${escapeHtml(transaction.description || '—')}</td>
      <td class="number-col">${formatNumber(transaction.amount)}</td>
      <td>${transaction.currency === 'USD' ? 'دالر · USD' : 'افغانی · AFN'}</td>
      <td class="action-cell">
        <button type="button" class="action-btn" data-permission="${['partner_settlement', 'partner_draw'].includes(transaction.transaction_type) ? 'settle' : 'write'}" data-daily-action="edit" data-id="${escapeHtml(transaction.id)}">ویرایش</button>
        <button type="button" class="action-btn delete" data-permission="${['partner_settlement', 'partner_draw'].includes(transaction.transaction_type) ? 'settle' : 'delete'}" data-daily-action="delete" data-id="${escapeHtml(transaction.id)}">حذف</button>
      </td>
    </tr>`;
  }).join('');
  document.getElementById('dailyTransactionsEmpty').hidden = transactions.length > 0;
  if (!transactions.length) {
    document.querySelector('#dailyTransactionsEmpty .empty-state-title').textContent =
      filter.value ? 'برای این روز و فیلتر تراکنشی ثبت نشده است' : 'برای این فیلتر تراکنشی ثبت نشده است';
    document.querySelector('#dailyTransactionsEmpty .empty-state-desc').textContent =
      'ارز، موتر یا حواله را تغییر دهید؛ برای دیدن همهٔ تاریخ‌ها تاریخ را پاک کنید.';
  }
  renderDailySettlementVehicleOptions();
  updateDailyPartnerHint();
  updateDailyInvoiceHint();
  applyAppPermissions();
  renderBorderExpenses();
}

function renderDailyCashDrawer(date) {
  const positions = getDailyCashDrawerPositions(date);
  const normalizedDate = positions.date;
  const dateLabel = formatReportDate(normalizedDate);
  document.getElementById('dailyCashDrawerDate').textContent = `تاریخ محاسبه: ${dateLabel}`;
  for (const [currency, suffix] of [['AFN', 'Afn'], ['USD', 'Usd']]) {
    const position = positions[currency];
    document.getElementById(`dailyCashDrawer${suffix}Opening`).textContent = formatNumber(position.openingBalance);
    document.getElementById(`dailyCashDrawer${suffix}Inflows`).textContent = formatNumber(position.inflows);
    document.getElementById(`dailyCashDrawer${suffix}Outflows`).textContent = formatNumber(position.outflows);
    document.getElementById(`dailyCashDrawer${suffix}Closing`).textContent = formatNumber(position.closingBalance);
  }
}

function refreshCashDrawerSummaries() {
  const dailyFilter = document.getElementById('dailyFilterDate');
  if (dailyFilter) renderDailyCashDrawer(dailyFilter.value || getTodayInputDate());

  const dashboardCash = getDailyCashDrawerPositions(getTodayInputDate());
  document.getElementById('dashboardCashDrawerAFN').textContent =
    formatNumber(dashboardCash.AFN.closingBalance);
  document.getElementById('dashboardCashDrawerUSD').textContent =
    formatNumber(dashboardCash.USD.closingBalance);
  document.getElementById('dashboardCashDrawerDate').textContent =
    `تا ختم ${formatReportDate(dashboardCash.date)}`;
}

function getDailyCashDrawerPositions(date = '') {
  const normalizedDate = date || getTodayInputDate();
  const positionFor = (currency) => calculateCashDrawerPosition({
    dailyTransactions: state.dailyTransactions,
    remittanceReceipts: state.remittanceReceipts,
    date: normalizedDate,
    currency,
  });
  return {
    date: normalizedDate,
    AFN: positionFor('AFN'),
    USD: positionFor('USD'),
  };
}

function getDailyCashDrawerExcelData() {
  const selectedDate = document.getElementById('dailyFilterDate')?.value || getTodayInputDate();
  const positions = getDailyCashDrawerPositions(selectedDate);
  return [
    ['AFN', 'افغانی'],
    ['USD', 'دالر'],
  ].map(([currency, currencyLabel]) => ({
    'تاریخ': positions.date,
    'ارز': `${currencyLabel} · ${currency}`,
    'ماندهٔ آغاز روز': positions[currency].openingBalance,
    'دریافت نقدی': positions[currency].inflows,
    'پرداخت نقدی': positions[currency].outflows,
    'ماندهٔ ختم روز': positions[currency].closingBalance,
  }));
}

function renderBorderFundingOptions() {
  const select = document.getElementById('borderExpenseFundingRemittanceId');
  const selected = select.value;
  const options = '<option value="">حواله را انتخاب کنید</option>' + state.remittances
    .slice()
    .sort((a, b) => String(b.remittance_date || '').localeCompare(String(a.remittance_date || '')))
    .map((remittance) =>
      `<option value="${escapeHtml(remittance.id)}">${escapeHtml(remittance.remittance_number || '—')}</option>`)
    .join('');
  select.innerHTML = options;
  if (state.remittances.some((remittance) => String(remittance.id) === String(selected))) {
    select.value = selected;
  }
  updateBorderExpenseFundingHint();
}

function updateBorderExpenseFundingHint() {
  const source = document.getElementById('borderExpensePaymentSource').value || 'company_cash';
  const fundingRemittanceId = document.getElementById('borderExpenseFundingRemittanceId').value;
  const advanceSelect = document.getElementById('borderExpenseAdvanceId');
  const fundingGroup = document.getElementById('borderExpenseFundingGroup');
  const advanceGroup = document.getElementById('borderExpenseAdvanceGroup');
  const vehicleSelect = document.getElementById('borderExpenseVehicleId');
  const hint = document.getElementById('borderExpenseFundingHint');
  const requiresRemittance = ['remittance_cash', 'saraf_deduction'].includes(source);
  const usesAdvance = source === 'border_advance';
  fundingGroup.hidden = !requiresRemittance;
  document.getElementById('borderExpenseFundingRemittanceId').required = requiresRemittance;
  vehicleSelect.required = requiresRemittance;
  if (!requiresRemittance) document.getElementById('borderExpenseFundingRemittanceId').value = '';
  advanceGroup.hidden = !usesAdvance;
  advanceSelect.required = usesAdvance;
  renderBorderExpenseAdvanceOptions(advanceSelect.value, document.getElementById('borderExpenseId').value);
  hint.textContent = source === 'saraf_deduction'
    ? 'مصرف از مفاد موتر یک‌بار کم می‌شود؛ مبلغ کسر حواله را جدا در دفتر صراف ثبت کنید. از صندوق شرکت کسر نمی‌شود.'
    : source === 'remittance_cash'
      ? 'این مصرف از نقدی کم می‌شود که واقعاً از حواله تحویل گرفته‌اید. موتر باید از همان حواله باشد.'
      : source === 'border_advance'
        ? 'این هزینهٔ واقعی از پیش‌پرداخت کم می‌شود؛ نقد در تاریخ پیش‌پرداخت از صندوق خارج شده و دوباره کم نمی‌شود.'
        : 'مصرف از صندوق شرکت پرداخت می‌شود و به ماندهٔ حواله ربط ندارد.';
  const balance = usesAdvance && advanceSelect.value && getBorderAdvanceBalance(
    advanceSelect.value, state.dailyTransactions, document.getElementById('borderExpenseId').value,
  );
  document.getElementById('borderExpenseAdvanceHint').textContent = balance
    ? `ماندهٔ پیش‌پرداخت: ${formatNumber(balance.outstanding)} افغانی.`
    : usesAdvance ? 'پیش‌پرداخت را انتخاب کنید؛ هزینهٔ ثبت‌شده از ماندهٔ آن بیشتر نمی‌شود.' : '';
}

function renderBorderExpenseAdvanceOptions(selectedId = '', excludedTransactionId = '') {
  const select = document.getElementById('borderExpenseAdvanceId');
  if (!select) return;
  const existing = state.dailyTransactions.find((row) =>
    String(row.id) === String(excludedTransactionId));
  const preserveId = selectedId || existing?.advance_transaction_id || '';
  const balances = getBorderAdvanceBalances(state.dailyTransactions)
    .filter((balance) => balance.outstanding > 0.005 ||
      String(balance.advance.id) === String(preserveId));
  select.innerHTML = '<option value="">پیش‌پرداخت را انتخاب کنید</option>' + balances.map((balance) => {
    const recipient = balance.advance.advance_recipient || 'بدون نام';
    return `<option value="${escapeHtml(balance.advance.id)}">${escapeHtml(recipient)} · ${escapeHtml(formatReportDate(balance.advance.transaction_date))} · مانده ${formatNumber(balance.outstanding)}</option>`;
  }).join('');
  if (balances.some((balance) => String(balance.advance.id) === String(preserveId))) {
    select.value = preserveId;
  }
}

function getExpensePaymentSourceLabel(transaction) {
  const source = getExpensePaymentSource(transaction);
  return source === 'border_advance' ? 'پیش‌پرداخت سرحدی'
    : source === 'saraf_deduction' ? 'پرداخت مستقیم صراف'
    : source === 'remittance_cash' ? 'نقد دریافتی حواله' : 'صندوق شرکت';
}

function renderBorderExpenses() {
  renderBorderAdvances();
  renderBorderFundingOptions();
  syncLedgerFilterOptions('border');
  const params = getLedgerQueryParams();
  const filterDate = document.getElementById('borderExpenseFilterDate');
  if (params.get('allDates') === '1') filterDate.value = '';
  else if (params.get('date')) filterDate.value = params.get('date');
  const ledgerFilters = getSelectedLedgerFilters('border');
  const transactions = filterDailyLedgerRows(state.dailyTransactions, {
    ...ledgerFilters,
    currency: ['AFN', 'USD'].includes(ledgerFilters.currency) ? ledgerFilters.currency : 'AFN',
    transactionType: 'expense',
    category: 'border_consumption',
  }, state.records);
  const total = transactions.reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);

  document.getElementById('borderExpenseCount').textContent = formatNumber(transactions.length);
  document.getElementById('borderExpenseTotal').textContent = formatNumber(total);
  document.getElementById('borderExpensesBody').innerHTML = transactions.map((transaction) => `
    <tr>
      <td>${escapeHtml(formatReportDate(transaction.transaction_date))}</td>
      <td>${escapeHtml(state.records.find((record) => String(record.id) === String(transaction.vehicle_id))?.plate_number || '—')}</td>
      <td>${escapeHtml(getExpensePaymentSourceLabel(transaction))}</td>
      <td>${escapeHtml(transaction.advance_transaction_id
        ? state.dailyTransactions.find((row) => String(row.id) === String(transaction.advance_transaction_id))?.advance_recipient || 'پیش‌پرداخت'
        : getRemittanceById(transaction.funding_remittance_id)?.remittance_number || '—')}</td>
      <td>${escapeHtml(transaction.description || '—')}</td>
      <td class="number-col">${formatNumber(transaction.amount)}</td>
      <td>${transaction.currency === 'USD' ? 'دالر · USD' : 'افغانی · AFN'}</td>
      <td>${transaction._pending_sync ? 'محلی؛ منتظر همگام‌سازی' : 'همگام‌شده'}</td>
      <td class="action-cell">
        <button type="button" class="action-btn" data-permission="write" data-border-action="edit" data-id="${escapeHtml(transaction.id)}">ویرایش</button>
        <button type="button" class="action-btn delete" data-permission="delete" data-border-action="delete" data-id="${escapeHtml(transaction.id)}">حذف</button>
      </td>
    </tr>`).join('');
  document.getElementById('borderExpensesEmpty').hidden = transactions.length > 0;
  if (!transactions.length) {
    document.querySelector('#borderExpensesEmpty .empty-state-title').textContent = 'برای این فیلتر مصرف سرحدی ثبت نشده است';
    document.querySelector('#borderExpensesEmpty .empty-state-desc').textContent = 'تاریخ، ارز، موتر یا حواله را تغییر دهید یا فیلترها را پاک کنید.';
  }
  applyAppPermissions();
}

function renderBorderAdvances() {
  const tbody = document.getElementById('borderAdvancesBody');
  if (!tbody) return;
  const balances = getBorderAdvanceBalances(state.dailyTransactions)
    .slice()
    .sort((a, b) => String(b.advance.transaction_date || '').localeCompare(String(a.advance.transaction_date || '')));
  const open = balances.filter((balance) => balance.outstanding > 0.005);
  document.getElementById('borderAdvanceOutstanding').textContent =
    formatNumber(open.reduce((sum, row) => sum + row.outstanding, 0));
  document.getElementById('borderAdvanceOpenCount').textContent = formatNumber(open.length);
  tbody.innerHTML = balances.map(({ advance, amount, expenseSettled, returned, outstanding }) => {
    const vehicle = advance.vehicle_id && state.records.find((row) =>
      String(row.id) === String(advance.vehicle_id));
    const source = getExpensePaymentSource(advance);
    const remittance = getRemittanceById(advance.funding_remittance_id);
    const sourceLabel = source === 'remittance_cash'
      ? `نقد حواله ${remittance?.remittance_number || '—'}`
      : 'صندوق شرکت';
    const hasPendingLink = state.dailyTransactions.some((row) =>
      String(row.advance_transaction_id || '') === String(advance.id) &&
      (row._pending_sync || row._sync_conflict));
    const syncLabel = advance._sync_conflict || state.dailyTransactions.some((row) =>
      String(row.id) === String(advance.id) && row._sync_conflict)
      ? 'تعارض همگام‌سازی'
      : advance._pending_sync || hasPendingLink ? 'محلی؛ منتظر همگام‌سازی' : 'همگام‌شده';
    const actions = `<button type="button" class="action-btn" data-advance-action="edit" data-id="${escapeHtml(advance.id)}">ویرایش</button>
      ${outstanding > 0.005
        ? `<button type="button" class="action-btn" data-advance-action="return" data-id="${escapeHtml(advance.id)}">ثبت برگشت</button>`
        : '<span class="profit-positive">تصفیه شد</span>'}`;
    return `<tr>
      <td>${escapeHtml(formatReportDate(advance.transaction_date))}</td>
      <td>${escapeHtml(advance.advance_recipient || '—')}</td>
      <td>${escapeHtml(vehicle?.plate_number || '—')}</td>
      <td>${escapeHtml(sourceLabel)}</td>
      <td class="number-col">${formatNumber(amount)}</td>
      <td class="number-col">${formatNumber(expenseSettled)}</td>
      <td class="number-col">${formatNumber(returned)}</td>
      <td class="number-col ${outstanding <= 0.005 ? 'profit-positive' : ''}">${formatNumber(outstanding)}</td>
      <td>${escapeHtml(syncLabel)}</td>
      <td class="action-cell">${actions}</td>
    </tr>`;
  }).join('');
  document.getElementById('borderAdvancesEmpty').hidden = balances.length > 0;
  applyAppPermissions();
}

function handleBorderAdvanceAction(event) {
  const button = event.target.closest('[data-advance-action]');
  if (!button) return;
  const advance = state.dailyTransactions.find((row) =>
    String(row.id) === String(button.dataset.id) && row.transaction_type === 'border_advance');
  if (!advance) return;
  if (button.dataset.advanceAction === 'return') {
    if (!ensurePermission('write')) return;
    const balance = getBorderAdvanceBalance(advance.id, state.dailyTransactions);
    if (!balance || balance.outstanding <= 0.005) {
      showToast('برای این پیش‌پرداخت مانده‌ای برای برگشت وجود ندارد.', 'error');
      return;
    }
    setAppView('daily');
    resetDailyTransactionForm();
    document.getElementById('dailyTransactionType').value = 'border_advance_return';
    document.getElementById('dailyAdvanceTransactionId').value = advance.id;
    updateDailyTransactionForm();
    document.getElementById('dailyTransactionAmount').focus();
    document.getElementById('dailyTransactionForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (button.dataset.advanceAction === 'edit') {
    setAppView('daily');
    document.getElementById('dailyFilterDate').value = advance.transaction_date || '';
    document.getElementById('dailyFilterType').value = 'all';
    renderDailyLedger();
    const editButton = [...document.querySelectorAll('#dailyTransactionsBody [data-daily-action="edit"]')]
      .find((item) => String(item.dataset.id) === String(advance.id));
    editButton?.click();
  }
}

function resetBorderExpenseForm() {
  document.getElementById('borderExpenseForm').reset();
  document.getElementById('borderExpenseId').value = '';
  document.getElementById('borderExpenseDate').value = getTodayInputDate();
  document.getElementById('borderExpenseVehicleId').value = '';
  document.getElementById('borderExpensePaymentSource').value = 'company_cash';
  document.getElementById('borderExpenseFundingRemittanceId').value = '';
  document.getElementById('borderExpenseAdvanceId').value = '';
  updateBorderExpenseFundingHint();
  document.getElementById('borderExpenseSaveButton').textContent = 'ثبت مصرف سرحدی';
  document.getElementById('borderExpenseCancelEdit').hidden = true;
}

function handleBorderExpenseSubmit(event) {
  event.preventDefault();
  if (!ensurePermission('write')) return;

  const id = document.getElementById('borderExpenseId').value;
  const existing = id
    ? state.dailyTransactions.find((item) => String(item.id) === String(id) &&
      item.transaction_type === 'expense' && item.category === 'border_consumption')
    : null;
  if (id && !existing) {
    showToast('مصرف سرحدی برای ویرایش پیدا نشد؛ صفحه را تازه کنید.', 'error');
    resetBorderExpenseForm();
    return;
  }

  const amount = Number(document.getElementById('borderExpenseAmount').value);
  const transactionDate = document.getElementById('borderExpenseDate').value;
  const vehicleId = document.getElementById('borderExpenseVehicleId').value || null;
  const paymentSource = document.getElementById('borderExpensePaymentSource').value || 'company_cash';
  const fundingRemittanceId = ['remittance_cash', 'saraf_deduction'].includes(paymentSource)
    ? document.getElementById('borderExpenseFundingRemittanceId').value || null : null;
  const advanceTransactionId = paymentSource === 'border_advance'
    ? document.getElementById('borderExpenseAdvanceId').value || null : null;
  const vehicle = vehicleId && state.records.find((record) => String(record.id) === String(vehicleId));
  const fundingRemittance = fundingRemittanceId && getRemittanceById(fundingRemittanceId);
  const advance = advanceTransactionId && state.dailyTransactions.find((row) =>
    String(row.id) === String(advanceTransactionId) && row.transaction_type === 'border_advance');
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(transactionDate)
    ? new Date(`${transactionDate}T00:00:00.000Z`)
    : null;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 999999999999.99 ||
      !parsedDate || Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== transactionDate ||
      (vehicleId && !vehicle)) {
    showToast('مبلغ و تاریخ معتبر وارد کنید.', 'error');
    return;
  }
  if (['remittance_cash', 'saraf_deduction'].includes(paymentSource) &&
      (!fundingRemittanceId || !fundingRemittance || !vehicle ||
      String(vehicle.remittance_id || '') !== String(fundingRemittanceId))) {
    showToast('برای این منبع پرداخت، حواله و موتر مرتبط از همان حواله را انتخاب کنید.', 'error');
    return;
  }
  if (paymentSource === 'border_advance') {
    const balance = advance && getBorderAdvanceBalance(
      advance.id, state.dailyTransactions, existing?.id || '',
    );
    if (!balance || !isBorderAdvanceSettlementAllowed(amount, balance)) {
      showToast(`پیش‌پرداخت را انتخاب کنید؛ مبلغ از ماندهٔ آن بیشتر است. ماندهٔ مجاز ${formatNumber(balance?.outstanding || 0)} افغانی است.`, 'error');
      return;
    }
    if (advance.vehicle_id && String(advance.vehicle_id) !== String(vehicleId || '')) {
      showToast('این پیش‌پرداخت به موتر دیگری وصل است؛ همان موتر را انتخاب کنید.', 'error');
      return;
    }
  }

  const now = new Date().toISOString();
  const transaction = {
    ...(existing || {}),
    id: existing?.id || createLocalId(),
    transaction_type: 'expense',
    category: 'border_consumption',
    partner_id: null,
    customer_invoice_id: null,
    vehicle_id: vehicleId,
    funding_remittance_id: fundingRemittanceId,
    payment_source: paymentSource,
    advance_transaction_id: advanceTransactionId,
    advance_recipient: null,
    currency: advance?.currency || existing?.currency || 'AFN',
    amount: Number(amount.toFixed(2)),
    transaction_date: transactionDate,
    description: document.getElementById('borderExpenseDescription').value.trim(),
    created_at: existing?.created_at || now,
    updated_at: now,
    _pending_sync: true,
  };

  state.dailyTransactions = existing
    ? state.dailyTransactions.map((item) => item.id === existing.id ? transaction : item)
    : [transaction, ...state.dailyTransactions];
  const auditEvent = adminService.createAuditEvent(
    existing ? 'UPDATE' : 'INSERT', 'daily_transactions', transaction, existing,
  );
  const nextAuditEvents = [...(state.localAuditEvents || []), auditEvent];
  persistLocalData('daily', { [STORAGE_KEYS.AUDIT_EVENTS]: nextAuditEvents });
  state.localAuditEvents = nextAuditEvents;
  adminService.renderHistory();
  document.getElementById('dailyFilterDate').value = transactionDate;
  document.getElementById('borderExpenseFilterDate').value = transactionDate;
  resetBorderExpenseForm();
  render();
  showToast(existing ? 'مصرف سرحدی ویرایش شد.' : 'مصرف سرحدی ثبت شد.', 'success');
  syncWithSupabase();
}

function handleBorderExpenseAction(event) {
  const button = event.target.closest('[data-border-action]');
  if (!button) return;
  const transaction = state.dailyTransactions.find((item) =>
    String(item.id) === String(button.dataset.id) &&
    item.transaction_type === 'expense' && item.category === 'border_consumption');
  if (!transaction) return;

  if (button.dataset.borderAction === 'edit') {
    if (!ensurePermission('write')) return;
    document.getElementById('borderExpenseId').value = transaction.id;
    document.getElementById('borderExpenseAmount').value = transaction.amount;
    document.getElementById('borderExpenseDate').value = transaction.transaction_date;
    document.getElementById('borderExpenseVehicleId').value = transaction.vehicle_id || '';
    document.getElementById('borderExpensePaymentSource').value = getExpensePaymentSource(transaction);
    document.getElementById('borderExpenseFundingRemittanceId').value = transaction.funding_remittance_id || '';
    document.getElementById('borderExpenseAdvanceId').value = transaction.advance_transaction_id || '';
    updateBorderExpenseFundingHint();
    document.getElementById('borderExpenseDescription').value = transaction.description || '';
    document.getElementById('borderExpenseFilterDate').value = transaction.transaction_date;
    document.getElementById('borderExpenseSaveButton').textContent = 'ذخیره ویرایش';
    document.getElementById('borderExpenseCancelEdit').hidden = false;
    document.getElementById('borderExpenseForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  if (button.dataset.borderAction !== 'delete' || !ensurePermission('delete')) return;
  if (!confirm('این مصرف سرحدی از دفتر روزانه حذف شود؟')) return;
  recordAudit('DELETE', 'daily_transactions', transaction);
  state.dailyTransactions = state.dailyTransactions.filter((item) => String(item.id) !== String(transaction.id));
  if (isUuid(transaction.id)) {
    state.pendingDailyTransactionDeletes = [...new Set([...state.pendingDailyTransactionDeletes, transaction.id])];
  }
  saveLocalDailyData();
  if (document.getElementById('borderExpenseId').value === String(transaction.id)) resetBorderExpenseForm();
  render();
  syncWithSupabase();
}

function handleDailyTransactionSubmit(event) {
  event.preventDefault();
  if (dailySettlementSaveInProgress) return;
  if (!ensurePermission('write')) return;
  const id = document.getElementById('dailyTransactionId').value;
  const existing = id ? state.dailyTransactions.find((transaction) => String(transaction.id) === String(id)) : null;
  if (id && !existing) {
    showToast('تراکنش برای ویرایش پیدا نشد؛ صفحه را تازه کنید.', 'error');
    resetDailyTransactionForm();
    return;
  }
  const transactionType = document.getElementById('dailyTransactionType').value;
  if (!['income', 'expense', 'partner_settlement', 'partner_draw', 'customer_payment', 'border_advance', 'border_advance_return'].includes(transactionType)) return;
  if ((['partner_settlement', 'partner_draw'].includes(transactionType) ||
       ['partner_settlement', 'partner_draw'].includes(existing?.transaction_type)) &&
      !ensurePermission('settle')) return;
  if (existing?.transaction_type === 'partner_draw' && transactionType !== 'partner_draw') {
    showToast('نوع برداشت شخصی تغییر نمی‌کند؛ برای اصلاح آن همان برداشت را ویرایش یا حذف کنید.', 'error');
    return;
  }
  if (existing?.transaction_type === 'border_advance' && transactionType !== 'border_advance') {
    showToast('نوع ثبت پیش‌پرداخت تغییر نمی‌کند؛ آن را جداگانه تصفیه یا حذف کنید.', 'error');
    return;
  }
  const amount = Number(document.getElementById('dailyTransactionAmount').value);
  const transactionDate = document.getElementById('dailyTransactionDate').value;
  const isAdvance = transactionType === 'border_advance';
  const isAdvanceReturn = transactionType === 'border_advance_return';
  const existingSettlementAllocations = existing?.transaction_type === 'partner_settlement'
    ? getPartnerSettlementVehicleAllocations(existing) : [];
  const editingMultiVehicleSettlement = transactionType === 'partner_settlement' &&
    existingSettlementAllocations.length > 1;
  const selectedSettlementVehicleIds = transactionType === 'partner_settlement' &&
      (!existing || editingMultiVehicleSettlement)
    ? [...document.querySelectorAll('#dailySettlementVehicleOptions input[data-settlement-vehicle]:checked')]
      .map((input) => String(input.value))
    : [];
  const vehicleId = ['border_advance_return', 'partner_draw'].includes(transactionType) ? null
    : transactionType === 'partner_settlement' && existing?.transaction_type === 'partner_settlement'
    ? editingMultiVehicleSettlement ? null : existing.vehicle_id || null
    : document.getElementById('dailyTransactionVehicleId').value || null;
  const partnerId = ['partner_settlement', 'partner_draw'].includes(transactionType)
    ? document.getElementById('dailyTransactionPartner').value : null;
  const customerInvoiceId = transactionType === 'customer_payment' ? document.getElementById('dailyCustomerInvoiceId').value : null;
  const category = transactionType === 'income' ? 'daily_income'
    : transactionType === 'expense' ? document.getElementById('dailyTransactionCategory').value
      : transactionType === 'customer_payment' ? 'customer_payment'
        : isAdvance ? 'border_advance'
          : isAdvanceReturn ? 'border_advance_return'
            : transactionType === 'partner_draw' ? 'partner_draw' : 'partner_settlement';
  const paymentSource = transactionType === 'expense' || isAdvance || transactionType === 'partner_draw'
    ? document.getElementById('dailyPaymentSource').value || 'company_cash'
    : null;
  const fundingRemittanceId = (transactionType === 'expense' || isAdvance || transactionType === 'partner_draw') &&
    ['remittance_cash', 'saraf_deduction'].includes(paymentSource)
    ? document.getElementById('dailyFundingRemittanceId').value || null : null;
  const advanceTransactionId = isAdvanceReturn || (transactionType === 'expense' && paymentSource === 'border_advance')
    ? document.getElementById('dailyAdvanceTransactionId').value || null : null;
  const advanceRecipient = isAdvance ? document.getElementById('dailyAdvanceRecipient').value.trim() : null;
  const linkedVehicle = vehicleId && state.records.find((record) => String(record.id) === String(vehicleId));
  const fundingRemittance = fundingRemittanceId && getRemittanceById(fundingRemittanceId);

  if (!Number.isFinite(amount) || amount <= 0 || amount > 999999999999.99 || !transactionDate ||
      (vehicleId && !linkedVehicle)) {
    showToast('مبلغ و تاریخ معتبر وارد کنید.', 'error');
    return;
  }
  if (fundingRemittanceId && !fundingRemittance) {
    showToast('حوالهٔ مرتبط پیدا نشد؛ صفحه را تازه کنید.', 'error');
    return;
  }
  if ((transactionType === 'expense' || isAdvance) &&
      ['remittance_cash', 'saraf_deduction'].includes(paymentSource) && !fundingRemittanceId) {
    showToast('برای پرداخت حواله یا صراف، حوالهٔ مرتبط را انتخاب کنید.', 'error');
    return;
  }
  if (transactionType === 'partner_draw') {
    const partner = state.partners.find((item) => String(item.id) === String(partnerId));
    if (!partner) {
      showToast('شریک را برای ثبت برداشت انتخاب کنید.', 'error');
      return;
    }
    if (!['company_cash', 'remittance_cash'].includes(paymentSource) ||
        (paymentSource === 'company_cash' && fundingRemittanceId) ||
        (paymentSource === 'remittance_cash' && !fundingRemittanceId)) {
      showToast('منبع برداشت را صندوق شرکت یا نقدِ حوالهٔ مشخص‌شده انتخاب کنید.', 'error');
      return;
    }
    if (paymentSource === 'remittance_cash') {
      const availableTransactions = state.dailyTransactions.filter((row) =>
        String(row.id) !== String(existing?.id || ''));
      const cashPosition = createRemittanceCashPositionIndex(
        availableTransactions,
        state.sarafTransactions,
        state.remittanceReceipts,
      ).get(fundingRemittanceId, getRemittanceGrossAmount(fundingRemittanceId));
      if (cashPosition.availableCash == null ||
          amount - cashPosition.availableCash > 0.005) {
        showToast(cashPosition.availableCash == null
          ? 'برای برداشت از حواله، دریافت واقعی آن را نخست ثبت کنید.'
          : `برداشت از نقد موجود حواله بیشتر است؛ ماندهٔ قابل‌خرج ${formatNumber(cashPosition.availableCash)} افغانی است.`,
        'error');
        return;
      }
    }
  }
  if (transactionType === 'expense' && paymentSource === 'saraf_deduction' && !linkedVehicle) {
    showToast('برای هزینه‌ای که صراف پرداخته، موتر مرتبط را هم انتخاب کنید.', 'error');
    return;
  }
  if (fundingRemittanceId && linkedVehicle &&
      String(linkedVehicle.remittance_id || '') !== String(fundingRemittanceId)) {
      showToast('موتر انتخابی به حوالهٔ مرتبط این مصرف وصل نیست.', 'error');
    return;
  }
  if (fundingRemittanceId && category === 'border_consumption' && !linkedVehicle) {
    showToast('برای مصرف سرحدیِ پرداخت‌شده از حواله، موتر همان حواله را انتخاب کنید.', 'error');
    return;
  }
  if (isAdvance && !advanceRecipient) {
    showToast('نام گیرندهٔ پیش‌پرداخت را وارد کنید.', 'error');
    return;
  }
  if (transactionType === 'expense' && paymentSource === 'border_advance' && category !== 'border_consumption') {
    showToast('پیش‌پرداخت سرحدی فقط برای ثبت مصرف واقعی سرحدی استفاده می‌شود.', 'error');
    return;
  }
  if (isAdvance && paymentSource === 'remittance_cash' &&
      (!fundingRemittanceId || !linkedVehicle ||
        String(linkedVehicle.remittance_id || '') !== String(fundingRemittanceId))) {
    showToast('برای پیش‌پرداخت از حواله، حواله و موتر همان حواله را انتخاب کنید.', 'error');
    return;
  }
  if ((isAdvanceReturn || (transactionType === 'expense' && paymentSource === 'border_advance'))) {
    const advance = advanceTransactionId && state.dailyTransactions.find((row) =>
      String(row.id) === String(advanceTransactionId) && row.transaction_type === 'border_advance');
    const balance = advance && getBorderAdvanceBalance(
      advance.id, state.dailyTransactions, existing?.id || '',
    );
    if (!balance || !isBorderAdvanceSettlementAllowed(amount, balance)) {
      showToast(`پیش‌پرداخت را انتخاب کنید؛ مبلغ از ماندهٔ آن بیشتر است. ماندهٔ مجاز ${formatNumber(balance?.outstanding || 0)} افغانی است.`, 'error');
      return;
    }
    if (transactionType === 'expense' && advance.vehicle_id &&
        String(advance.vehicle_id) !== String(vehicleId || '')) {
      showToast('این پیش‌پرداخت به موتر دیگری وصل است؛ همان موتر را انتخاب کنید.', 'error');
      return;
    }
  }
  if (existing?.transaction_type === 'border_advance') {
    const committed = getBorderAdvanceBalance(existing.id, state.dailyTransactions)?.amount -
      getBorderAdvanceBalance(existing.id, state.dailyTransactions)?.outstanding;
    if (Number.isFinite(committed) && amount + 0.005 < committed) {
      showToast(`مبلغ پیش‌پرداخت از مصرف و برگشت ثبت‌شده کمتر نمی‌شود؛ حداقل ${formatNumber(committed)} افغانی است.`, 'error');
      return;
    }
  }
  let settlementAllocations = null;
  if (transactionType === 'partner_settlement') {
    const balance = getPartnerSettlementBalance(partnerId, existing?.id);
    const vehicleBalances = getPartnerVehicleSettlementBalances(partnerId, existing?.id);
    let maxAllowed = Math.max(0, balance?.outstanding || 0);
    if (!existing || editingMultiVehicleSettlement) {
      if (selectedSettlementVehicleIds.length === 0) {
        showToast('برای تسویه، دست‌کم یک موتر را انتخاب کنید.', 'error');
        return;
      }
      const selectedBalances = vehicleBalances.filter((item) =>
        selectedSettlementVehicleIds.includes(String(item.vehicleId)));
      if (selectedBalances.length !== new Set(selectedSettlementVehicleIds).size) {
        showToast('یکی از موترهای انتخاب‌شده دیگر سهم پرداخت‌نشده ندارد؛ فهرست را تازه کنید.', 'error');
        return;
      }
      maxAllowed = Math.min(
        maxAllowed,
        selectedBalances.reduce((sum, item) => sum + item.outstanding, 0),
      );
      try {
        settlementAllocations = allocatePartnerSettlementProportionally(amount, selectedBalances);
      } catch {
        showToast(`مبلغ از سهم باقی‌ماندهٔ موترهای انتخاب‌شده بیشتر است. حداکثر مجاز ${formatNumber(maxAllowed)} افغانی می‌باشد.`, 'error');
        return;
      }
    } else if (vehicleId) {
      const vehicleBalance = vehicleBalances.find((item) => String(item.vehicleId) === String(vehicleId));
      maxAllowed = Math.min(maxAllowed, vehicleBalance?.outstanding || 0);
      settlementAllocations = [{ vehicleId: String(vehicleId), amount: Number(amount.toFixed(2)) }];
    }
    if (!balance || !isPartnerSettlementAllowed(amount, { outstanding: maxAllowed })) {
      showToast(`مبلغ تسویه از سهم پرداخت‌نشدهٔ قابل‌انتخاب بیشتر است. حداکثر مبلغ مجاز ${formatNumber(maxAllowed)} افغانی می‌باشد.`, 'error');
      return;
    }
  }
  if (transactionType === 'customer_payment') {
    const invoice = state.customerInvoices.find((row) => row.id === customerInvoiceId);
    const summary = invoice && calculateInvoicePaymentSummary(invoice, state.dailyTransactions, existing?.id);
    if (!summary || !isCustomerPaymentAllowed(amount, summary)) {
      showToast('فاکتور را انتخاب کنید؛ دریافت نمی‌تواند از ماندهٔ همان فاکتور بیشتر باشد.', 'error');
      return;
    }
  }

  const now = new Date().toISOString();
  const transactionId = existing?.id || createLocalId();
  const transaction = {
    ...(existing || {}),
    id: transactionId,
    payout_group_id: transactionType === 'partner_settlement'
      ? existing?.payout_group_id || existing?.id || transactionId
      : null,
    transaction_type: transactionType,
    category,
    partner_id: partnerId,
    customer_invoice_id: customerInvoiceId,
    vehicle_id: vehicleId,
    currency: transactionType === 'expense' && paymentSource === 'border_advance'
      ? state.dailyTransactions.find((row) => String(row.id) === String(advanceTransactionId))?.currency || 'AFN'
      : isAdvanceReturn
        ? state.dailyTransactions.find((row) => String(row.id) === String(advanceTransactionId))?.currency || 'AFN'
        : isAdvance || transactionType === 'partner_draw' ? 'AFN' : existing?.currency || 'AFN',
    advance_transaction_id: advanceTransactionId,
    advance_recipient: advanceRecipient,
    vehicle_allocations: transactionType === 'partner_draw' ? null : existing?.vehicle_allocations || null,
    ...(transactionType === 'expense' || isAdvance || transactionType === 'partner_draw' ||
        Object.prototype.hasOwnProperty.call(existing || {}, 'payment_source')
      ? { payment_source: transactionType === 'expense' || isAdvance || transactionType === 'partner_draw' ? paymentSource : null }
      : {}),
    ...(fundingRemittanceId || (existing && Object.prototype.hasOwnProperty.call(existing, 'funding_remittance_id'))
      ? { funding_remittance_id: fundingRemittanceId }
      : transactionType === 'expense' || isAdvance || transactionType === 'partner_draw' ? { funding_remittance_id: null }
      : {}),
    amount: Number(amount.toFixed(2)),
    transaction_date: transactionDate,
    description: document.getElementById('dailyTransactionDescription').value.trim(),
    created_at: existing?.created_at || now,
    updated_at: now,
    _pending_sync: true,
  };
  if (settlementAllocations?.length) {
    transaction.amount = Number(amount.toFixed(2));
    transaction.vehicle_id = settlementAllocations.length === 1
      ? settlementAllocations[0].vehicleId : null;
    transaction.vehicle_allocations = settlementAllocations.length > 1
      ? settlementAllocations.map(({ vehicleId: allocatedVehicleId, amount: allocatedAmount }) => ({
        vehicle_id: allocatedVehicleId,
        amount: allocatedAmount,
      }))
      : null;
  }
  const transactionsToSave = [transaction];
  if (existing) {
    state.dailyTransactions = state.dailyTransactions.map((item) =>
      String(item.id) === String(existing.id) ? transaction : item);
  } else {
    state.dailyTransactions.unshift(...transactionsToSave);
  }
  const nextAuditEvents = [
    ...(state.localAuditEvents || []),
    ...transactionsToSave.map((savedTransaction) => adminService.createAuditEvent(
      existing ? 'UPDATE' : 'INSERT',
      'daily_transactions',
      savedTransaction,
      existing,
    )),
  ];
  persistLocalData('daily', { [STORAGE_KEYS.AUDIT_EVENTS]: nextAuditEvents });
  state.localAuditEvents = nextAuditEvents;
  adminService.renderHistory();
  document.getElementById('dailyFilterDate').value = transactionDate;
  resetDailyTransactionForm();
  render();
  if (['partner_settlement', 'partner_draw'].includes(transactionType) ||
      ['partner_settlement', 'partner_draw'].includes(existing?.transaction_type)) {
    refreshPartnerSettlementViews();
  }
  showToast(existing
    ? 'تراکنش روزانه ویرایش شد.'
    : settlementAllocations
      ? `تسویهٔ شریک به ${settlementAllocations.length} موتر متناسب تقسیم و به‌صورت یک مورد ثبت شد.`
      : transactionType === 'partner_draw'
        ? 'برداشت ثبت شد؛ از دخل کم و از سهم آیندهٔ همین شریک کسر می‌شود.'
        : 'تراکنش روزانه ثبت شد.', 'success');
  if (['partner_settlement', 'partner_draw'].includes(transactionType)) {
    const form = document.getElementById('dailyTransactionForm');
    const formControls = [...form.elements];
    const previouslyDisabled = formControls.map((control) => control.disabled);
    dailySettlementSaveInProgress = true;
    form.setAttribute('aria-busy', 'true');
    formControls.forEach((control) => { control.disabled = true; });
    const releaseSaveLock = () => {
      dailySettlementSaveInProgress = false;
      formControls.forEach((control, index) => { control.disabled = previouslyDisabled[index]; });
      form.removeAttribute('aria-busy');
    };
    syncWithSupabase().then(releaseSaveLock, (error) => {
      console.error('Partner payout sync failed', error);
      releaseSaveLock();
    });
  } else {
    syncWithSupabase();
  }
}

function handleDailyTransactionAction(event) {
  const button = event.target.closest('[data-daily-action]');
  if (!button) return;
  const transaction = state.dailyTransactions.find((item) =>
    String(item.id) === String(button.dataset.id) ||
    String(item.payout_group_id || '') === String(button.dataset.id));
  if (!transaction) return;

  if (button.dataset.dailyAction === 'edit') {
    if (!ensurePermission(['partner_settlement', 'partner_draw'].includes(transaction.transaction_type)
      ? 'settle' : 'write')) return;
    document.getElementById('dailyTransactionId').value = transaction.id;
    document.getElementById('dailyTransactionType').value = transaction.transaction_type;
    document.getElementById('dailyPaymentSource').value = ['expense', 'border_advance', 'partner_draw'].includes(transaction.transaction_type)
      ? getExpensePaymentSource(transaction) : 'company_cash';
    document.getElementById('dailyAdvanceTransactionId').value = transaction.advance_transaction_id || '';
    document.getElementById('dailyAdvanceRecipient').value = transaction.advance_recipient || '';
    updateDailyTransactionForm(transaction.category, transaction.partner_id);
    document.getElementById('dailyCustomerInvoiceId').value = transaction.customer_invoice_id || '';
    document.getElementById('dailyTransactionVehicleId').value = transaction.vehicle_id || '';
    document.getElementById('dailyFundingRemittanceId').value = transaction.funding_remittance_id || '';
    document.getElementById('dailyTransactionAmount').value = transaction.amount;
    document.getElementById('dailyTransactionDate').value = transaction.transaction_date;
    document.getElementById('dailyTransactionDescription').value = transaction.description || '';
    document.getElementById('dailySaveButton').textContent = 'ذخیره ویرایش';
    document.getElementById('dailyCancelEdit').hidden = false;
    updateDailyPartnerHint();
    updateDailyInvoiceHint();
    document.getElementById('dailyTransactionForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  if (button.dataset.dailyAction !== 'delete') return;
  if (!ensurePermission(['partner_settlement', 'partner_draw'].includes(transaction.transaction_type)
    ? 'settle' : 'delete')) return;
  if (transaction.transaction_type === 'border_advance' &&
      state.dailyTransactions.some((row) => String(row.advance_transaction_id || '') === String(transaction.id))) {
    showToast('این پیش‌پرداخت مصرف یا برگشت ثبت‌شده دارد؛ ابتدا ثبت‌های پیوندشده را بررسی کنید.', 'error');
    return;
  }
  const payoutGroupId = transaction.payout_group_id || transaction.id;
  const rowsToDelete = transaction.transaction_type === 'partner_settlement'
    ? state.dailyTransactions.filter((item) =>
      item.transaction_type === 'partner_settlement' &&
      String(item.payout_group_id || item.id) === String(payoutGroupId))
    : [transaction];
  const warning = transaction.transaction_type === 'partner_settlement'
    ? 'این تسویه حذف شود؟ سهم پرداخت‌نشدهٔ شریک دوباره افزایش می‌یابد.'
    : transaction.transaction_type === 'partner_draw'
      ? 'این برداشت شخصی حذف شود؟ ماندهٔ سهم آیندهٔ شریک به اندازهٔ آن زیاد می‌شود و نقد نیز برمی‌گردد.'
    : 'این تراکنش دفتر روزانه حذف شود؟';
  if (!confirm(warning)) return;
  for (const row of rowsToDelete) recordAudit('DELETE', 'daily_transactions', row);
  const deletedIds = new Set(rowsToDelete.map((row) => String(row.id)));
  state.dailyTransactions = state.dailyTransactions.filter((item) => !deletedIds.has(String(item.id)));
  state.pendingDailyTransactionDeletes = [...new Set([
    ...state.pendingDailyTransactionDeletes,
    ...rowsToDelete.filter((row) => isUuid(row.id)).map((row) => row.id),
  ])];
  saveLocalDailyData();
  if (document.getElementById('dailyTransactionId').value === transaction.id) resetDailyTransactionForm();
  render();
  if (['partner_settlement', 'partner_draw'].includes(transaction.transaction_type)) refreshPartnerSettlementViews();
  syncWithSupabase();
}

function resetDailyTransactionForm() {
  const form = document.getElementById('dailyTransactionForm');
  form.reset();
  renderDailySettlementVehicleOptions(new Set());
  document.getElementById('dailyTransactionId').value = '';
  document.getElementById('dailyTransactionDate').value = getTodayInputDate();
  document.getElementById('dailyTransactionType').value = 'income';
  document.getElementById('dailyTransactionVehicleId').value = '';
  document.getElementById('dailySaveButton').textContent = 'ثبت تراکنش';
  document.getElementById('dailyCancelEdit').hidden = true;
  updateDailyTransactionForm();
}

function getPartnerExcelData() {
  const periods = getCurrentPeriods();
  const reports = [
    ['هفته جاری', getPartnerReport(periods.week)],
    ['ماه جاری', getPartnerReport(periods.month)],
  ];
  const activePeriod = getActivePartnerPeriod();
  if (state.partnerReportMode === 'custom' && activePeriod) reports.push(['بازه انتخابی', getPartnerReport(activePeriod)]);
  const rows = reports.map(([label, report]) => {
    const [share52, share42, share6] = getPartnerShareAmounts(report);
    return {
      'بازه گزارش': `${label} (${reportPeriodLabel(report.period)})`,
      'مفاد خالص': report.companyNetProfit,
      'مصارف دفتر روزانهٔ پیوندشده': report.companyDailyExpenses,
      'سهم ۵۲ درصد': share52,
      'سهم ۴۲ درصد': share42,
      'سهم ۶ درصد': share6,
    };
  });
  return { rows, transactions: state.partnerTransactions.filter((item) => item.partner_id === PERSONAL_PARTNER_ID) };
}

function getSarafExcelData() {
  return state.sarafTransactions.map((item) => {
    const vehicle = state.records.find((record) => String(record.id) === String(item.vehicle_id));
    const remittance = getRemittanceById(item.remittance_id);
    return {
      'شناسه تراکنش': item.id,
      'کد نوع': item.transaction_type,
      'نوع تراکنش': item.transaction_type === 'advance' ? 'پیش‌پرداخت صراف' : 'تسویه از حواله',
      'مبلغ': Number(item.amount) || 0,
      'تاریخ': item.transaction_date || '',
      'شماره موتر': vehicle?.plate_number || '',
      'شناسه موتر': item.vehicle_id || '',
      'شماره حواله': remittance?.remittance_number || '',
      'شناسه حواله': item.remittance_id || '',
      'شرح': item.description || '',
    };
  });
}

function getDailyLedgerExcelData() {
  const transactions = groupPartnerSettlementRows(state.dailyTransactions).map((item) => {
    const partner = state.partners.find((entry) => String(entry.id) === String(item.partner_id));
    const vehicle = state.records.find((record) => String(record.id) === String(item.vehicle_id));
    const fundingRemittance = getRemittanceById(item.funding_remittance_id);
    const vehicleAllocations = item.transaction_type === 'partner_settlement'
      ? getPartnerSettlementVehicleAllocations(item).map((allocation) => ({
        ...allocation,
        vehicleLabel: state.records.find((record) => String(record.id) === String(allocation.vehicleId))
          ?.plate_number || 'موتر نامشخص',
      }))
      : [];
    return {
      ...item,
      vehicleLabel: vehicle?.plate_number || '',
      vehicleAllocations,
      fundingRemittanceLabel: fundingRemittance?.remittance_number || '',
      advanceLabel: item.advance_transaction_id
        ? state.dailyTransactions.find((row) => String(row.id) === String(item.advance_transaction_id))?.advance_recipient || ''
        : '',
      paymentSourceLabel: ['expense', 'border_advance', 'partner_draw'].includes(item.transaction_type)
        ? getExpensePaymentSourceLabel(item) : item.transaction_type === 'border_advance_return' ? 'برگشت به صندوق' : '',
      typeLabel: item.transaction_type === 'income' ? 'درآمد'
        : item.transaction_type === 'expense' ? 'مصرف'
          : item.transaction_type === 'customer_payment' ? 'دریافت مشتری'
            : item.transaction_type === 'border_advance' ? 'پیش‌پرداخت سرحدی'
              : item.transaction_type === 'border_advance_return' ? 'برگشت پیش‌پرداخت'
                : item.transaction_type === 'partner_draw' ? 'برداشت شخصی شریک'
                  : 'تسویه شریک',
      categoryLabel: ['partner_settlement', 'partner_draw'].includes(item.transaction_type) ? partner?.name || 'شریک حذف‌شده'
        : item.transaction_type === 'customer_payment' ? 'دریافت فاکتور مشتری'
        : item.transaction_type === 'border_advance' ? item.advance_recipient || 'گیرندهٔ پیش‌پرداخت'
        : item.transaction_type === 'border_advance_return' ? 'برگشت مانده'
        : item.category === 'border_consumption' ? 'مصرف سرحدی'
          : item.category === 'other_expense' ? 'مصارف دیگر' : 'درآمد روزانه',
      partnerName: partner?.name || '',
    };
  });
  const partnerBalances = state.partners.map((partner) => {
    const balance = getPartnerSettlementBalance(partner.id);
    return {
      'شریک': partner.name,
      'درصد سهم': Number(partner.share_percent) || 0,
      'سهم از مفاد ثبت‌شده': balance.earned,
      'تسویه‌های ثبت‌شده': balance.paid,
      'برداشت شخصی ثبت‌شده': balance.drawn,
      'سهم پرداخت‌نشده': balance.outstanding,
    };
  });
  const partnerDraws = transactions
    .filter((transaction) => transaction.transaction_type === 'partner_draw')
    .map((transaction) => ({
      'شناسه': transaction.id,
      'شریک': transaction.partnerName,
      'تاریخ': transaction.transaction_date || '',
      'منبع پول': transaction.paymentSourceLabel,
      'شماره حواله': transaction.fundingRemittanceLabel,
      'مبلغ افغانی': Number(transaction.amount) || 0,
      'شرح': transaction.description || '',
    }));
  return {
    transactions,
    partnerDraws,
    partnerBalances,
    periodReports: getDailyPeriodReports(),
    remittanceCashPeriodReports: getRemittanceCashPeriodExcelRows(),
  };
}

function getRemittanceCashPeriodExcelRows() {
  return createRemittanceCashPeriodExcelRows({
    periods: getCurrentPeriods(),
    selectedPeriod: state.remittanceCashPeriod,
    remittances: state.remittances,
    records: state.records,
    dailyTransactions: state.dailyTransactions,
    sarafTransactions: state.sarafTransactions,
    remittanceReceipts: state.remittanceReceipts,
    formatPeriodLabel: (period) => `${period.label} (${reportPeriodLabel(period)})`,
  });
}

function getDailyPeriodReports() {
  const periods = getCurrentPeriods();
  return [periods.week, periods.month].map((period) => {
    const totals = calculateDailyLedgerSummary(state.dailyTransactions.filter((row) => {
      const date = parseReportDate(row.transaction_date);
      return date && date >= period.start && date <= period.end;
    }));
    return { 'بازه': `${period.label} (${reportPeriodLabel(period)})`, 'درآمد': totals.income,
      'دریافت مشتری': totals.customerPayments, 'مصارف': totals.expenses,
      'پرداخت نقدی شرکت/حواله': totals.cashExpenses, 'پرداخت صراف': totals.sarafPaidExpenses,
      'مصرف سرحدی': totals.borderConsumption, 'پیش‌پرداخت سرحدی': totals.advances,
      'برگشت پیش‌پرداخت': totals.advanceReturns,
      'تسویه شرکا': totals.settlements, 'برداشت شخصی شرکا': totals.partnerDraws,
      'خالص نقدی': totals.cashNet };
  });
}

function getRemittanceCashPeriodReports() {
  if (!state.remittanceCashPeriod) return [];
  return calculateRemittanceCashPeriodReports({
    period: state.remittanceCashPeriod,
    remittances: state.remittances,
    records: state.records,
    dailyTransactions: state.dailyTransactions,
    sarafTransactions: state.sarafTransactions,
    remittanceReceipts: state.remittanceReceipts,
  });
}

function renderRemittanceCashPeriodReports() {
  const body = document.getElementById('remittanceCashPeriodReportsBody');
  if (!body) return;

  const selectedPeriodLabel = state.remittanceCashPeriod
    ? reportPeriodLabel(state.remittanceCashPeriod)
    : '';
  document.getElementById('remittanceCashPeriodLabel').textContent = selectedPeriodLabel
    ? `بازهٔ گزارش: ${selectedPeriodLabel}` : '';
  body.innerHTML = renderRemittanceCashPeriodReportRows(getRemittanceCashPeriodReports(), {
    formatNumber,
    escapeHtml,
    formatPeriodLabel: (period) => `${period.label} (${reportPeriodLabel(period)})`,
  });
}

function syncRemittanceCashPeriodControls() {
  const month = getCurrentPeriods().month;
  state.remittanceCashPeriodStart ||= reportDateToISO(month.start);
  state.remittanceCashPeriodEnd ||= reportDateToISO(month.end);
  document.getElementById('remittanceCashPeriodStart').value = state.remittanceCashPeriodStart;
  document.getElementById('remittanceCashPeriodEnd').value = state.remittanceCashPeriodEnd;
  state.remittanceCashPeriod = createCustomPeriod(
    state.remittanceCashPeriodStart,
    state.remittanceCashPeriodEnd,
  );
  renderRemittanceCashSavedPeriods();
}

function renderRemittanceCashSavedPeriods() {
  const select = document.getElementById('remittanceCashSavedPeriodSelect');
  if (!select) return;
  const selectedId = state.selectedRemittanceCashSavedPeriodId;
  select.innerHTML = '<option value="">انتخاب بازه</option>' + state.remittanceCashSavedPeriods
    .map((range) => `<option value="${escapeHtml(range.id)}">${escapeHtml(range.name)}</option>`)
    .join('');
  select.value = state.remittanceCashSavedPeriods.some((range) => range.id === selectedId) ? selectedId : '';
  const selected = state.remittanceCashSavedPeriods.find((range) => range.id === select.value);
  document.getElementById('btnRenameRemittanceCashPeriod').disabled = !selected;
  document.getElementById('btnDeleteRemittanceCashPeriod').disabled = !selected;
  if (selected && document.activeElement !== document.getElementById('remittanceCashSavedPeriodName')) {
    document.getElementById('remittanceCashSavedPeriodName').value = selected.name;
  }
}

function persistRemittanceCashSavedPeriods(periods) {
  state.remittanceCashSavedPeriods = periods;
  try {
    persistLocalData({
      [STORAGE_KEYS.REMITTANCE_CASH_SAVED_PERIODS]: periods,
    });
    return true;
  } catch (error) {
    renderRemittanceCashSavedPeriods();
    if (!error?.localStorageWriteFailure) throw error;
    return false;
  }
}

function handleRemittanceCashSavedPeriodSelect(event) {
  const selectedId = event.currentTarget.value;
  const selected = state.remittanceCashSavedPeriods.find((range) => range.id === selectedId);
  state.selectedRemittanceCashSavedPeriodId = selected?.id || '';
  renderRemittanceCashSavedPeriods();
  if (!selected) return;

  document.getElementById('remittanceCashPeriodStart').value = selected.start;
  document.getElementById('remittanceCashPeriodEnd').value = selected.end;
  applyRemittanceCashPeriod();
}

function saveRemittanceCashSavedPeriod() {
  if (!ensurePermission('write') || !applyRemittanceCashPeriod()) return;
  const name = document.getElementById('remittanceCashSavedPeriodName').value;
  let range;
  try {
    range = createSavedDateRange({
      id: createLocalId(),
      name,
      start: state.remittanceCashPeriodStart,
      end: state.remittanceCashPeriodEnd,
    }, state.remittanceCashSavedPeriods);
  } catch (error) {
    showToast(error.message, 'error');
    return;
  }
  if (!persistRemittanceCashSavedPeriods([...state.remittanceCashSavedPeriods, range])) return;
  state.selectedRemittanceCashSavedPeriodId = range.id;
  renderRemittanceCashSavedPeriods();
  showToast('بازهٔ تاریخ ذخیره شد.', 'success');
}

function renameRemittanceCashSavedPeriod() {
  if (!ensurePermission('write')) return;
  const selectedId = document.getElementById('remittanceCashSavedPeriodSelect').value;
  if (!selectedId) return;
  try {
    const periods = renameSavedDateRange(
      state.remittanceCashSavedPeriods,
      selectedId,
      document.getElementById('remittanceCashSavedPeriodName').value,
    );
    if (!persistRemittanceCashSavedPeriods(periods)) return;
    renderRemittanceCashSavedPeriods();
    showToast('نام بازه تغییر کرد.', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

function deleteRemittanceCashSavedPeriod() {
  if (!ensurePermission('write')) return;
  const selectedId = document.getElementById('remittanceCashSavedPeriodSelect').value;
  const selected = state.remittanceCashSavedPeriods.find((range) => range.id === selectedId);
  if (!selected || !confirm(`بازهٔ «${selected.name}» حذف شود؟`)) return;
  if (!persistRemittanceCashSavedPeriods(removeSavedDateRange(state.remittanceCashSavedPeriods, selectedId))) return;
  state.selectedRemittanceCashSavedPeriodId = '';
  document.getElementById('remittanceCashSavedPeriodName').value = '';
  renderRemittanceCashSavedPeriods();
  showToast('بازهٔ ذخیره‌شده حذف شد.', 'success');
}

function applyRemittanceCashPeriod() {
  const startInput = document.getElementById('remittanceCashPeriodStart');
  const endInput = document.getElementById('remittanceCashPeriodEnd');
  const startController = getDateFieldController(startInput);
  const endController = getDateFieldController(endInput);
  const startISO = startController?.validate() || null;
  const endISO = endController?.validate() || null;
  const period = startISO && endISO ? createCustomPeriod(startISO, endISO) : null;
  const error = document.getElementById('remittanceCashPeriodError');
  const errorText = !startISO || !endISO
    ? 'تاریخ آغاز و پایان را به شکل معتبر شمسی وارد کنید.'
    : !period ? 'تاریخ آغاز باید پیش از یا برابر تاریخ پایان باشد.' : '';

  state.remittanceCashPeriodStart = startISO || startInput.value;
  state.remittanceCashPeriodEnd = endISO || endInput.value;
  state.remittanceCashPeriod = period;
  error.textContent = errorText;
  error.hidden = !errorText;
  renderRemittanceCashPeriodReports();
  return Boolean(period);
}

function handleValidatedExcelExport() {
  if (!applyRemittanceCashPeriod()) return;
  excelService.handleExcelExport();
}

function printRemittanceCashPeriodReport() {
  if (!applyRemittanceCashPeriod()) return;

  const clearPrintMode = () => document.body.classList.remove('print-remittance-cash-report');
  document.body.classList.add('print-remittance-cash-report');
  window.addEventListener('afterprint', clearPrintMode, { once: true });
  window.print();
}

function renderKPIs() {
  const totalTrucks = state.records.length;
  const activeTrucks = state.records.filter(r => r.stage !== 'حواله شد').length;

  const totals = calculateRemittanceTotals(
    state.remittances,
    state.records,
    getAfnDailyTransactions(),
  );
  const totalRemittance = totals.totalAmount;
  const totalExpenses = totals.totalExpenses + totals.dailyExpenseDeduction;
  const totalProfit = totals.netProfit;

  document.getElementById('kpiTotalTrucks').textContent = formatNumber(totalTrucks);
  document.getElementById('kpiStageActive').textContent = formatNumber(activeTrucks);
  document.getElementById('kpiTotalRemittance').textContent = formatNumber(totalRemittance);
  document.getElementById('kpiTotalExpenses').textContent = formatNumber(totalExpenses);
  
  const profitEl = document.getElementById('kpiTotalProfit');
  profitEl.textContent = formatNumber(totalProfit);
  profitEl.style.color = totalProfit >= 0 ? '#10b981' : '#f43f5e';

  const split = getPartnerSplit();
  const partnerShareSummary = document.getElementById('partnerShareSummary');
  partnerShareSummary.textContent = split
    ? `سهم‌ها از مفاد افغانی: اول ${formatNumber(totalProfit * split.p1 / 100)} · دوم ${formatNumber(totalProfit * split.p2 / 100)} · سوم ${formatNumber(totalProfit * split.p3 / 100)}`
    : 'درصد سهم شرکا را در تنظیمات وارد کنید';
}

function sumCurrencyAmounts(transactions, predicate = () => true) {
  return transactions.reduce((totals, transaction) => {
    if (transaction.transaction_type !== 'expense' || !predicate(transaction)) return totals;
    const currency = transaction.currency === 'USD' ? 'USD' : 'AFN';
    totals[currency] += Number(transaction.amount) || 0;
    return totals;
  }, { AFN: 0, USD: 0 });
}

function renderDashboardFinanceBreakdown() {
  const dailyExpenses = sumCurrencyAmounts(state.dailyTransactions);
  const borderExpenses = sumCurrencyAmounts(
    state.dailyTransactions,
    (transaction) => transaction.category === 'border_consumption',
  );
  const directVehicleExpenses = state.records.reduce(
    (sum, record) => sum + (Number(record.total_expenses) || 0), 0,
  );
  const directVehicleBorderExpenses = state.records.reduce(
    (sum, record) => sum + (Number(record.border_expense) || 0), 0,
  );
  const sarafAFN = calculateSarafLedgerByCurrency(state.sarafTransactions, 'AFN');

  document.getElementById('dashboardVehicleExpenseTotal').textContent = formatNumber(directVehicleExpenses);
  document.getElementById('dashboardVehicleBorderExpense').textContent = formatNumber(directVehicleBorderExpenses);
  document.getElementById('dashboardDailyExpensesAFN').textContent = formatNumber(dailyExpenses.AFN);
  document.getElementById('dashboardDailyExpensesUSD').textContent = formatNumber(dailyExpenses.USD);
  document.getElementById('dashboardBorderExpensesAFN').textContent = formatNumber(borderExpenses.AFN);
  document.getElementById('dashboardBorderExpensesUSD').textContent = formatNumber(borderExpenses.USD);
  document.getElementById('dashboardSarafBalanceAFN').textContent = formatNumber(sarafAFN.outstanding);
  const sarafUsdLine = document.getElementById('dashboardSarafUsdLine');
  const sarafUsdOutstanding = calculateSarafLedgerByCurrency(state.sarafTransactions, 'USD').outstanding;
  sarafUsdLine.hidden = !state.sarafTransactions.some((transaction) => transaction.currency === 'USD');
  document.getElementById('dashboardSarafBalanceUSD').textContent = formatNumber(sarafUsdOutstanding);
  const cashDate = getTodayInputDate();
  const cashPositions = getDailyCashDrawerPositions(cashDate);
  const afnCash = cashPositions.AFN;
  const usdCash = cashPositions.USD;
  document.getElementById('dashboardCashDrawerAFN').textContent = formatNumber(afnCash.closingBalance);
  document.getElementById('dashboardCashDrawerUSD').textContent = formatNumber(usdCash.closingBalance);
  document.getElementById('dashboardCashDrawerDate').textContent = `تا ختم ${formatReportDate(cashDate)}`;
}

function renderDashboardOverview() {
  const recordsInProgress = state.records.filter((record) => record.stage !== 'حواله شد');
  const list = document.getElementById('dashboardClearanceList');
  const count = document.getElementById('dashboardClearanceCount');
  const syncRows = [
    ...state.records,
    ...state.remittances,
    ...state.partnerTransactions,
    ...state.sarafTransactions,
    ...state.dailyTransactions,
    ...state.customerInvoices,
    ...state.remittanceReceipts,
    ...state.clearanceTrackingCases,
  ];
  const pendingDeletes = [
    state.pendingRecordDeletes,
    state.pendingRemittanceDeletes,
    state.pendingPartnerTransactionDeletes,
    state.pendingSarafTransactionDeletes,
    state.pendingDailyTransactionDeletes,
    state.pendingCustomerInvoiceDeletes,
    state.pendingRemittanceReceiptDeletes,
  ].reduce((total, entries) => total + entries.length, 0);
  const pendingCount = syncRows.filter((row) => row._pending_sync || row._sync_conflict).length + pendingDeletes;
  const conflictCount = collectSyncConflicts(state).length;
  const pendingEl = document.getElementById('dashboardPendingCount');
  const conflictEl = document.getElementById('dashboardConflictCount');
  const connectionEl = document.getElementById('dashboardConnectionStatus');
  const connectionItem = connectionEl?.closest('.dashboard-attention-item');
  const syncBadge = document.getElementById('syncBadge');
  const syncText = document.getElementById('syncText');

  if (count) count.textContent = formatNumber(recordsInProgress.length);
  if (pendingEl) pendingEl.textContent = formatNumber(pendingCount);
  if (conflictEl) conflictEl.textContent = formatNumber(conflictCount);
  if (connectionEl && syncText) connectionEl.textContent = syncText.textContent;
  if (connectionItem && syncBadge) {
    connectionItem.classList.toggle('is-online', syncBadge.classList.contains('online'));
    connectionItem.classList.toggle('is-offline', syncBadge.classList.contains('offline'));
  }
  if (!list) return;
  list.innerHTML = recordsInProgress.length
    ? recordsInProgress.slice(0, 4).map((record) => `
      <article class="dashboard-clearance-item">
        <div><strong>${escapeHtml(record.plate_number || '—')}</strong><small>${escapeHtml(record.customer_name || '—')}${record.container_number ? ` · ${escapeHtml(record.container_number)}` : ''}</small></div>
        <span class="stage-tag ${getStageClassName(record.stage)}">${escapeHtml(record.stage || 'پیش‌ورودی')}</span>
      </article>`).join('')
    : '<p class="dashboard-clearance-empty">در حال حاضر موتر در جریان ترخیص ثبت نشده است.</p>';
}

function renderRemittanceOptions() {
  const select = document.getElementById('inpRemittanceId');
  if (select) {
    const selected = select.value;
    select.innerHTML = '<option value="">بدون حواله</option>' + state.remittances
      .slice()
      .sort((a, b) => String(b.remittance_date || '').localeCompare(String(a.remittance_date || '')))
      .map((remittance) => `<option value="${escapeHtml(remittance.id)}">${escapeHtml(remittance.remittance_number)}${remittance.remittance_date ? ` — ${escapeHtml(remittance.remittance_date)}` : ''}</option>`)
      .join('');
    if (state.remittances.some((item) => String(item.id) === String(selected))) select.value = selected;
  }
  renderDailyFundingRemittanceOptions();
  renderDailyVehicleOptions();
}

function renderDailyFundingRemittanceOptions() {
  const select = document.getElementById('dailyFundingRemittanceId');
  if (!select) return;
  const selected = select.value;
  select.innerHTML = '<option value="">از صندوق دیگر / بدون پیوند به حواله</option>' + state.remittances
    .slice()
    .sort((a, b) => String(b.remittance_date || '').localeCompare(String(a.remittance_date || '')))
    .map((remittance) =>
      `<option value="${escapeHtml(remittance.id)}">${escapeHtml(remittance.remittance_number || '—')}</option>`)
    .join('');
  if (state.remittances.some((item) => String(item.id) === String(selected))) {
    select.value = selected;
  }
}

function renderDailyVehicleOptions() {
  const optionMarkup = '<option value="">بدون پیوند به موتر</option>' + state.records
    .slice()
    .sort((a, b) => String(a.plate_number || '').localeCompare(String(b.plate_number || '')))
    .map((record) => {
      const label = [record.plate_number, record.customer_name].filter(Boolean).join(' — ') || 'موتر';
      return `<option value="${escapeHtml(record.id)}">${escapeHtml(label)}</option>`;
    })
    .join('');
  for (const id of ['dailyTransactionVehicleId', 'borderExpenseVehicleId']) {
    const select = document.getElementById(id);
    if (!select) continue;
    const selected = select.value;
    select.innerHTML = optionMarkup;
    if (state.records.some((record) => String(record.id) === String(selected))) select.value = selected;
  }
}

function buildVehicleSearchHref(remittance) {
  const params = new URLSearchParams();
  if (remittance?.remittance_number) params.set('vehicleSearch', remittance.remittance_number);
  if (remittance?.id) params.set('remittanceId', remittance.id);
  return `./index.html?${params.toString()}#searchInput`;
}

function dashboardValueLink(href, value, label) {
  return `<a class="table-link" href="${escapeHtml(href)}" aria-label="${escapeHtml(label)}">${escapeHtml(value)}</a>`;
}

function renderRemittanceSummary() {
  const tbody = document.getElementById('remittanceSummaryBody');
  const empty = document.getElementById('remittanceSummaryEmpty');
  if (!tbody || !empty) return;
  const afnDailyTransactions = getAfnDailyTransactions();
  const afnSarafTransactions = state.sarafTransactions.filter((transaction) => transaction.currency !== 'USD');
  const summaryIndex = createRemittanceSummaryIndex(state.records, afnDailyTransactions);
  const cashIndex = createRemittanceCashPositionIndex(
    afnDailyTransactions, afnSarafTransactions, state.remittanceReceipts,
  );
  tbody.innerHTML = '';
  empty.hidden = state.remittances.length > 0;
  state.remittances.forEach((remittance) => {
    const summary = summaryIndex.get(remittance);
    const cashPosition = cashIndex.get(remittance.id, summary.totalAmount);
    const receivedLabel = cashPosition.receiptStatus === 'recorded'
      ? formatNumber(cashPosition.receivedFromSaraf) : 'ثبت نشده';
    const availableLabel = cashPosition.availableCash == null
      ? 'دریافت ثبت نشده' : formatNumber(cashPosition.availableCash);
    const availableClass = cashPosition.availableCash == null ? '' :
      cashPosition.availableCash >= 0 ? 'profit-positive' : 'profit-negative';
    const remittanceHref = buildLedgerDrilldownHref('remittances', { remittanceId: remittance.id });
    const sarafHref = buildLedgerDrilldownHref('saraf', { currency: 'AFN', remittanceId: remittance.id });
    const dailyHref = buildLedgerDrilldownHref('daily', {
      allDates: true, currency: 'AFN', transactionType: 'expense', remittanceId: remittance.id,
    });
    const drawHref = buildLedgerDrilldownHref('daily', {
      allDates: true, currency: 'AFN', transactionType: 'partner_draw', remittanceId: remittance.id,
    });
    const vehicleHref = buildVehicleSearchHref(remittance);
    const row = document.createElement('tr');
    row.innerHTML = `<td>${dashboardValueLink(remittanceHref, remittance.remittance_number || '—', 'دیدن حوالهٔ مرتبط')}</td>
      <td>${formatNumber(summary.truckCount)}</td><td class="number-col">${dashboardValueLink(remittanceHref, formatNumber(summary.totalAmount), 'دیدن جزئیات حواله')}</td>
      <td class="number-col">${dashboardValueLink(sarafHref, formatNumber(cashPosition.sarafDeduction), 'دیدن تسویهٔ صراف برای این حواله')}</td>
      <td class="number-col">${dashboardValueLink(remittanceHref, formatNumber(cashPosition.cashAfterSaraf), 'دیدن ماندهٔ این حواله')}</td>
      <td class="number-col">${dashboardValueLink(remittanceHref, receivedLabel, 'دیدن دریافت واقعی حواله')}</td>
      <td class="number-col">${dashboardValueLink(dailyHref, formatNumber(cashPosition.fundedExpensesPaid), 'دیدن مصارف پرداخت‌شده از نقد حواله')}</td>
      <td class="number-col">${dashboardValueLink(drawHref, formatNumber(cashPosition.fundedPartnerDrawsPaid), 'دیدن برداشت‌های شخصی پرداخت‌شده از نقد حواله')}</td>
      <td class="number-col ${availableClass}">${dashboardValueLink(remittanceHref, availableLabel, 'دیدن نقد قابل‌خرج حواله')}</td>
      <td class="number-col">${dashboardValueLink(vehicleHref, formatNumber(summary.totalExpenses), 'دیدن مصارف مستقیم موترهای این حواله')}</td>
      <td class="number-col">${dashboardValueLink(dailyHref, formatNumber(summary.dailyExpenseDeduction), 'دیدن مصارف روزانهٔ موترهای این حواله')}</td>
      <td class="number-col ${summary.netProfit >= 0 ? 'profit-positive' : 'profit-negative'}">${dashboardValueLink(vehicleHref, formatNumber(summary.netProfit), 'دیدن موترهای این حواله و مفاد خالص')}</td>`;
    tbody.appendChild(row);
  });
}

function renderRemittanceManager() {
  const tbody = document.getElementById('remittancesTableBody');
  const empty = document.getElementById('remittancesEmpty');
  if (!tbody || !empty) return;
  syncLedgerFilterOptions('remittances');
  const filters = getSelectedLedgerFilters('remittances');
  const remittances = filterRemittanceRows(state.remittances, filters, state.records)
    .slice()
    .sort((a, b) => String(b.remittance_date || '').localeCompare(String(a.remittance_date || '')));
  const summaryIndex = createRemittanceSummaryIndex(state.records, state.dailyTransactions);
  const cashIndex = createRemittanceCashPositionIndex(
    state.dailyTransactions, state.sarafTransactions, state.remittanceReceipts,
  );
  tbody.innerHTML = '';
  empty.hidden = remittances.length > 0;
  if (!remittances.length && (filters.remittanceId || filters.vehicleId)) {
    empty.querySelector('.empty-state-title').textContent = 'برای فیلتر انتخاب‌شده حواله‌ای پیدا نشد';
    empty.querySelector('.empty-state-desc').textContent = 'فیلتر حواله یا موتر را پاک کنید یا ارتباط ثبت را بررسی نمایید.';
  } else {
    empty.querySelector('.empty-state-title').textContent = 'حواله‌ای ثبت نشده است';
    empty.querySelector('.empty-state-desc').textContent = 'برای شروع، یک حوالهٔ جدید بسازید یا فایل اکسل را وارد کنید.';
  }
  remittances.forEach((remittance) => {
      const summary = summaryIndex.get(remittance);
      const cashPosition = cashIndex.get(remittance.id, summary.totalAmount);
      const receivedLabel = cashPosition.receiptStatus === 'recorded'
        ? formatNumber(cashPosition.receivedFromSaraf) : 'ثبت نشده';
      const availableLabel = cashPosition.availableCash == null
        ? 'دریافت ثبت نشده' : formatNumber(cashPosition.availableCash);
      const availableClass = cashPosition.availableCash == null ? '' :
        cashPosition.availableCash >= 0 ? 'profit-positive' : 'profit-negative';
      const sarafHref = buildLedgerDrilldownHref('saraf', { currency: 'AFN', remittanceId: remittance.id });
      const dailyHref = buildLedgerDrilldownHref('daily', {
        allDates: true, currency: 'AFN', transactionType: 'expense', remittanceId: remittance.id,
      });
      const drawHref = buildLedgerDrilldownHref('daily', {
        allDates: true, currency: 'AFN', transactionType: 'partner_draw', remittanceId: remittance.id,
      });
      const vehicleHref = buildVehicleSearchHref(remittance);
      const vehicleBreakdown = summary.records.map((record) => {
        const vehicleName = [record.plate_number, record.customer_name].filter(Boolean).join(' — ') || 'موتر';
        const netProfit = Number(record.net_profit) || 0;
        const profitClass = netProfit >= 0 ? 'profit-positive' : 'profit-negative';
        const vehicleHref = `./index.html?${new URLSearchParams({ vehicleSearch: record.plate_number || record.container_number || '' }).toString()}#searchInput`;
        const dailyHref = buildLedgerDrilldownHref('daily', {
          allDates: true, currency: 'AFN', transactionType: 'expense',
          vehicleId: record.id, remittanceId: remittance.id,
        });
        return `<div>${dashboardValueLink(vehicleHref, vehicleName, 'دیدن پروندهٔ موتر')} — <span class="${profitClass}">مفاد خالص: ${dashboardValueLink(vehicleHref, formatNumber(netProfit), 'دیدن موتر و مفاد خالص')}</span>
          <small class="form-hint">مصرف دفتر روزانه: ${dashboardValueLink(dailyHref, formatNumber(record.dailyExpenseDeduction || 0), 'دیدن مصارف روزانهٔ این موتر')}</small></div>`;
      }).join('') || '—';
      const row = document.createElement('tr');
      row.innerHTML = `<td><strong>${escapeHtml(remittance.remittance_number || '—')}</strong></td>
        <td>${escapeHtml(remittance.remittance_date || '—')}</td><td>${escapeHtml(remittance.sender_name || '—')}</td>
        <td>${escapeHtml(remittance.receiver_name || '—')}</td><td>${formatNumber(summary.truckCount)}</td>
        <td class="number-col">${dashboardValueLink(buildLedgerDrilldownHref('remittances', { remittanceId: remittance.id }), formatNumber(summary.totalAmount), 'نمایش جزئیات حواله')}</td>
        <td class="number-col">${dashboardValueLink(sarafHref, formatNumber(cashPosition.sarafDeduction), 'دیدن تسویهٔ صراف برای این حواله')}</td>
        <td class="number-col">${dashboardValueLink(buildLedgerDrilldownHref('remittances', { remittanceId: remittance.id }), formatNumber(cashPosition.cashAfterSaraf), 'نمایش ماندهٔ حواله')}</td>
        <td class="number-col">${dashboardValueLink(buildLedgerDrilldownHref('remittances', { remittanceId: remittance.id }), receivedLabel, 'نمایش دریافت واقعی حواله')}</td>
        <td class="number-col">${dashboardValueLink(dailyHref, formatNumber(cashPosition.fundedExpensesPaid), 'دیدن مصارف پرداخت‌شده از نقد حواله')}</td>
        <td class="number-col">${dashboardValueLink(drawHref, formatNumber(cashPosition.fundedPartnerDrawsPaid), 'دیدن برداشت‌های شخصی پرداخت‌شده از نقد حواله')}</td>
        <td class="number-col ${availableClass}">${dashboardValueLink(buildLedgerDrilldownHref('remittances', { remittanceId: remittance.id }), availableLabel, 'نمایش نقد قابل‌خرج حواله')}</td>
        <td class="number-col">${dashboardValueLink(vehicleHref, formatNumber(summary.totalExpenses), 'دیدن مصارف مستقیم موترهای این حواله')}</td>
        <td class="number-col">${dashboardValueLink(dailyHref, formatNumber(summary.dailyExpenseDeduction), 'دیدن مصارف روزانهٔ موترهای این حواله')}</td>
        <td class="number-col ${summary.netProfit >= 0 ? 'profit-positive' : 'profit-negative'}">${dashboardValueLink(vehicleHref, formatNumber(summary.netProfit), 'دیدن موترهای این حواله و مفاد خالص')}</td>
        <td class="related-plates">${vehicleBreakdown}</td>
        <td><div class="row-actions"><button type="button" class="action-btn" data-remittance-action="edit" data-id="${escapeHtml(remittance.id)}">ویرایش</button>
        <button type="button" class="action-btn delete" data-permission="delete" data-remittance-action="delete" data-id="${escapeHtml(remittance.id)}">حذف</button></div></td>`;
      tbody.appendChild(row);
    });
}

function handleRemittanceTableAction(event) {
  const button = event.target.closest('[data-remittance-action]');
  if (!button) return;
  const remittance = getRemittanceById(button.dataset.id);
  if (!remittance) return;
  if (button.dataset.remittanceAction === 'edit') openRemittanceModal(remittance);
  if (button.dataset.remittanceAction === 'delete') deleteRemittance(remittance.id);
}

function renderTable() {
  const tbody = document.getElementById('recordsTableBody');
  const emptyState = document.getElementById('emptyState');
  tbody.innerHTML = '';

  if (state.filteredRecords.length === 0) {
    emptyState.style.display = 'flex';
    return;
  }
  emptyState.style.display = 'none';

  const summaries = createRemittanceSummaryIndex(state.records, state.dailyTransactions);
  const remittancesById = new Map(state.remittances.map((item) => [String(item.id), item]));
  const relevantRemittanceIds = new Set(
    state.filteredRecords.map((record) => String(record.remittance_id)),
  );
  const profitByVehicleId = new Map();
  for (const remittanceId of relevantRemittanceIds) {
    const remittance = remittancesById.get(remittanceId);
    if (!remittance) continue;
    for (const record of summaries.get(remittance).records) {
      profitByVehicleId.set(String(record.id), Number(record.net_profit) || 0);
    }
  }

  state.filteredRecords.forEach(record => {
    const tr = document.createElement('tr');

    const stageClass = getStageClassName(record.stage);
    const displayedProfit = profitByVehicleId.get(String(record.id)) ??
      (Number(record.net_profit) || 0);
    const profitClass = displayedProfit >= 0 ? 'profit-positive' : 'profit-negative';

    tr.innerHTML = `
      <td><strong>${escapeHtml(record.plate_number)}</strong></td>
      <td>${escapeHtml(record.container_number || '-')}</td>
      <td>${escapeHtml(record.customer_name)}</td>
      <td><span class="stage-tag ${stageClass}">${escapeHtml(record.stage || 'پیش‌ورودی')}</span></td>
      <td>${escapeHtml(record.pre_entry_date || '-')}</td>
      <td>${escapeHtml(record.remittance_number || '-')}</td>
      <td class="number-col">${formatNumber(record.truck_commission)}</td>
      <td class="number-col">${formatNumber(record.remittance)}</td>
      <td class="number-col">${formatNumber(record.total_expenses)}</td>
      <td class="number-col ${profitClass}">${formatNumber(displayedProfit)}</td>
      <td class="action-cell">
        <div class="row-actions">
          <button type="button" class="action-btn" title="ویرایش" data-record-action="edit" data-id="${escapeHtml(record.id)}">
            <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
            </svg>
          </button>
          <button type="button" class="action-btn delete" title="حذف" data-permission="delete" data-record-action="delete" data-id="${escapeHtml(record.id)}">
            <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

window.editRecord = function(id) {
  const rec = state.records.find(r => r.id === id);
  if (rec) openRecordModal(rec);
};

window.deleteRecord = deleteRecord;

function getStageClassName(stage) {
  switch (stage) {
    case 'حواله شد': return 'stage-remittance';
    case 'ترخیص': return 'stage-clearance';
    case 'ورود به گمرک': return 'stage-customs';
    case 'سرحد': return 'stage-border';
    default: return 'stage-pre-entry';
  }
}

function normalizeKey(str) {
  return (str || '').toString().trim().toLowerCase();
}

// Supabase Auth is shared with the login page and RLS uses app_metadata.authorized.
function checkSupabaseSession(user) {
  state.user = user;
  updateSyncUI(true, 'متصل: ' + (user.email || 'کاربر مجاز'));
  const status = document.getElementById('authStatusText');
  if (status) status.textContent = 'متصل به حساب (' + (user.email || 'کاربر مجاز') + ')';
}

async function withBrokenLinkRepairSyncLock(operation) {
  while (state.syncInFlight) await state.syncInFlight;
  let release;
  const lock = new Promise((resolve) => { release = resolve; });
  brokenLinkRepairInFlight = lock;
  try {
    return await operation();
  } finally {
    brokenLinkRepairInFlight = null;
    release();
  }
}

function syncWithSupabase(manualAlert = false) {
  if (state.restoreInProgress) return Promise.resolve(false);
  if (brokenLinkRepairInFlight) {
    state.syncManualRequested ||= manualAlert;
    if (!brokenLinkRepairQueuedSync) {
      brokenLinkRepairQueuedSync = brokenLinkRepairInFlight.then(() => {
        const queuedManualAlert = state.syncManualRequested;
        state.syncManualRequested = false;
        brokenLinkRepairQueuedSync = null;
        return syncWithSupabase(queuedManualAlert);
      });
    }
    return brokenLinkRepairQueuedSync;
  }
  if (state.syncInFlight) {
    state.syncRequested = true;
    state.syncManualRequested ||= manualAlert;
    return state.syncInFlight;
  }
  state.syncInFlight = (async () => {
    let result = false;
    do {
      state.syncRequested = false;
      const alert = manualAlert || state.syncManualRequested;
      state.syncManualRequested = false;
      result = await performSupabaseSync(alert);
      manualAlert = false;
    } while (state.syncRequested);
    return result;
  })().finally(() => { state.syncInFlight = null; });
  return state.syncInFlight;
}

async function flushDailyDeletes() {
  const ids = [...new Set(state.pendingDailyTransactionDeletes.filter(isUuid))];
  if (!ids.length) return;
  for (const id of ids) {
    const { error } = await state.supabaseClient
      .from(DAILY_TRANSACTIONS_TABLE)
      .delete()
      .in('id', [id]);
    if (error) throw error;
    state.pendingDailyTransactionDeletes = state.pendingDailyTransactionDeletes
      .filter((pendingId) => String(pendingId) !== String(id));
    saveLocalDailyData();
  }
}

async function checkSyncRevisionMigration(client) {
  for (const table of VERSIONED_SYNC_TABLES) {
    const { error } = await client.from(table).select('sync_revision').limit(1);
    if (error) return { ok: false, table, error };
  }
  return { ok: true };
}

async function performSupabaseSync(manualAlert = false) {
  if (navigator.onLine === false) {
    updateSyncUI(false, state.localStorageFailedKeys.size
      ? 'ذخیرهٔ محلی ناموفق بود؛ ثبت تازه در صف ارسال نیست'
      : 'آفلاین؛ ثبت‌ها در این دستگاه محفوظ و منتظر ارسال‌اند');
    return false;
  }
  if (!state.supabaseClient || !state.user) {
    if (manualAlert) {
      showToast('برای همگام‌سازی ابتدا از بخش تنظیمات وارد حساب Supabase شوید.', 'error');
    }
    return false;
  }

  try {
    const verified = await requireAuthorizedUser({ allowOffline: false, redirect: false });
    if (!verified) {
      updateSyncUI(false, 'ارسال متوقف است؛ اتصال یا ورود معتبر را بررسی کنید. ثبت‌های محلی محفوظ‌اند');
      return false;
    }
    state.user = verified;
    const revisionCheck = await checkSyncRevisionMigration(state.supabaseClient);
    if (!revisionCheck.ok) {
      const missingRevision = /sync_revision/i.test(String(revisionCheck.error?.message || '')) &&
        /(column|schema cache|could not find|does not exist)/i.test(String(revisionCheck.error?.message || ''));
      const failedTable = revisionCheck.table || 'نامشخص';
      const errorCode = String(revisionCheck.error?.code || '').trim().slice(0, 24);
      const errorCodeLabel = errorCode ? ` (کد ${errorCode})` : '';
      const message = missingRevision
        ? `ثبت‌های محلی محفوظ‌اند؛ ستون sync_revision در جدول ${failedTable} موجود نیست`
        : `بررسی نسخه‌بندی جدول ${failedTable} ناکام شد${errorCodeLabel}؛ اتصال و دسترسی را بررسی کنید`;
      updateSyncUI(false, message);
      if (manualAlert) {
        showToast(missingRevision
          ? 'برای جلوگیری از بازنویسی، پس از پشتیبان migration 20261102123000_sync_revision_conflicts.sql را در Supabase اجرا کنید. ثبت‌های محلی پاک نمی‌شوند.'
          : `بررسی نسخه‌بندی جدول ${failedTable} ناکام شد${errorCodeLabel}؛ هیچ ثبت مالی ارسال نشد و ثبت‌های محلی محفوظ‌اند.`, 'error');
      }
      return false;
    }

    parentSyncFailures = [];
    ledgerSyncFailures = [];
    let parentsSynced = true;
    let clearanceTrackingSyncResult = { ok: true, skipped: true };
    if (state.clearanceTrackingCases.length) {
      clearanceTrackingSyncResult = await clearanceTrackingService.sync({ force: true });
    }
    const orphanedRemittanceLinkRecords = new Set();
    const blockedRemittanceDeletes = [];
    for (const id of state.pendingRecordDeletes.slice()) {
      const { error } = await supabase.from(SUPABASE_TABLE).delete().eq('id', id);
      if (error) throw error;
      state.pendingRecordDeletes = state.pendingRecordDeletes.filter((item) => item !== id);
      saveLocalRecords();
    }
    for (const id of state.pendingRemittanceDeletes.slice()) {
      const { data: linkedReceipts, error: receiptLookupError } = await supabase
        .from('remittance_receipts')
        .select('id')
        .eq('remittance_id', id)
        .limit(1);
      if (receiptLookupError) throw receiptLookupError;
      if (hasRemittanceReceipts(id, state.remittanceReceipts) || linkedReceipts?.length) {
        state.pendingRemittanceDeletes = state.pendingRemittanceDeletes
          .filter((pendingId) => String(pendingId) !== String(id));
        blockedRemittanceDeletes.push(id);
        saveLocalRemittances();
        continue;
      }
      const { error } = await supabase.from(REMITTANCES_TABLE).delete().eq('id', id);
      if (error) throw error;
      state.pendingRemittanceDeletes = state.pendingRemittanceDeletes.filter((pendingId) => pendingId !== id);
      saveLocalRemittances();
    }
    const remoteRemittances = await fetchAllRows(supabase, REMITTANCES_TABLE);

    // Compare revisions before keeping local edits; matching numbers also
    // reconcile offline remittances to the server's canonical ID.
    const localRemittances = state.remittances.slice();
    state.remittances = mergeSyncedRows(
      (remoteRemittances || []).map((row) => ({ ...row, total_amount: Number(row.total_amount) || 0 })),
      localRemittances,
      state.pendingRemittanceDeletes,
      {
        matches: (remote, local) => {
          const remoteNumber = normalizeRemittanceNumber(remote.remittance_number);
          const localNumber = normalizeRemittanceNumber(local.remittance_number);
          return remote.id === local.id || Boolean(remoteNumber && remoteNumber === localNumber);
        },
      },
    );
    for (const local of localRemittances) {
      const match = state.remittances.find((remote) =>
        remote.id === local.id ||
        Boolean(normalizeRemittanceNumber(remote.remittance_number) &&
          normalizeRemittanceNumber(remote.remittance_number) === normalizeRemittanceNumber(local.remittance_number)));
      if (match) {
        const oldId = local.id;
        for (const record of state.records) {
          if (String(record.remittance_id || '') === String(oldId)) {
            if (String(record.remittance_id) !== String(match.id)) record._pending_sync = true;
            record.remittance_id = match.id;
            record.remittance_number = match.remittance_number;
            record.remittance_date = match.remittance_date || '';
          }
        }
        for (const transaction of state.sarafTransactions) {
          if (String(transaction.remittance_id || '') === String(oldId)) {
            transaction.remittance_id = match.id;
            transaction._pending_sync = true;
          }
        }
        for (const transaction of state.dailyTransactions) {
          if (String(transaction.funding_remittance_id || '') === String(oldId)) {
            transaction.funding_remittance_id = match.id;
            transaction._pending_sync = true;
          }
        }
        saveLocalDailyData();
      } else if (!match && local._pending_sync !== false && !state.pendingRemittanceDeletes.includes(local.id)) {
        state.remittances.push(local);
      }
    }

    // Fetch the shared vehicle table after its parent remittances are available.
    const remoteRows = await fetchAllRows(state.supabaseClient, SUPABASE_TABLE);

    // Merge remote rows into local state, matching vehicles independently of a remittance.
    const removedSample = state.records.some(record => record.is_sample_record);
    state.records = state.records.filter(record => !record.is_sample_record);
    state.remittances = state.remittances.filter((remittance) => !remittance.is_sample_record);
    const remoteRecords = (remoteRows || []).map((remote) => {
      const parsedRemote = recordFromSupabase(remote);
      const linkedRemittance = getRemittanceById(parsedRemote.remittance_id) || state.remittances.find((item) =>
        normalizeRemittanceNumber(item.remittance_number) === normalizeRemittanceNumber(parsedRemote.remittance_number));
      if (linkedRemittance) {
        parsedRemote.remittance_id = linkedRemittance.id;
        parsedRemote.remittance_number = linkedRemittance.remittance_number;
        parsedRemote.remittance_date = linkedRemittance.remittance_date || parsedRemote.remittance_date || '';
      } else {
        parsedRemote.remittance_number = '';
        parsedRemote.remittance_date = '';
      }
      parsedRemote.stage = computeRecordValues(parsedRemote).stage;
      return parsedRemote;
    });
    const localRecords = state.records.filter((record) => !record.is_sample_record);
    const matchesVehicle = (remote, local) => {
      const plate = normalizeKey(local.plate_number);
      const customer = normalizeKey(local.customer_name);
      return remote.id === local.id || Boolean(plate && customer &&
        plate === normalizeKey(remote.plate_number) &&
        normalizeKey(local.pre_entry_date) === normalizeKey(remote.pre_entry_date) &&
        customer === normalizeKey(remote.customer_name));
    };
    for (const local of localRecords) {
      const remote = remoteRecords.find((item) => matchesVehicle(item, local));
      if (remote && local.id !== remote.id) reconcileVehicleId(local.id, remote.id);
    }
    state.records = mergeSyncedRows(
      remoteRecords,
      localRecords,
      state.pendingRecordDeletes,
      { matches: matchesVehicle },
    );
    for (const record of state.records) {
      if (record._sync_conflict || (!record.remittance_id && !record.remittance_number)) continue;
      const { remittance, code } = resolveRemittanceForRecord(record);
      if (!remittance && code === 'REMITTANCE_NOT_FOUND' &&
          record.remittance_id && record._pending_sync !== false) {
        record.remittance_id = null;
        record._pending_sync = true;
        orphanedRemittanceLinkRecords.add(record);
      }
    }
    if (orphanedRemittanceLinkRecords.size) {
      saveLocalRecords();
    }
    if (removedSample || (remoteRows && remoteRows.length > 0) || (remoteRemittances && remoteRemittances.length > 0)) {
      saveRecordsAndRemittances();
      render();
    }

    refreshRemittanceTotals();
    // Push parent remittances first so every truck can safely store its remittance_id.
    for (const remittance of state.remittances.slice()) {
      if (!(await syncRemittanceToSupabase(remittance))) parentsSynced = false;
    }

    // Upload local vehicles after parent IDs have been reconciled.
    let orphanedRemittanceLinksSynced = 0;
    for (const localRec of state.records) {
      if (localRec.is_sample_record) continue;
      if (!(await syncRecordToSupabase(localRec, false))) {
        parentsSynced = false;
      } else if (orphanedRemittanceLinkRecords.has(localRec)) {
        orphanedRemittanceLinksSynced += 1;
      }
    }
    if (state.clearanceTrackingCases.length) {
      clearanceTrackingSyncResult = await clearanceTrackingService.sync({ force: true });
    }
    const partnersSynced = await syncPartnerDataWithSupabase(false);
    const sarafSynced = await syncSarafDataWithSupabase(false);
    let invoicesSynced = false;
    let dailySynced = false;
    let receiptsSynced = false;
    try {
      await flushDailyDeletes();
      invoicesSynced = await customerService.syncInvoices();
      dailySynced = await syncDailyTransactionsWithSupabase(false);
      receiptsSynced = await settlementService.syncRemittanceReceipts();
    } catch (error) {
      console.error('Customer accounts sync failed', error);
      updateSyncUI(false, 'حساب مشتریان محلی است؛ اتصال و migration را بررسی کنید');
    }
    const historySynced = await adminService.syncHistory();
    saveAllData();
    render();
    const trackingSynced = clearanceTrackingSyncResult.ok;
    const allSynced = parentsSynced && partnersSynced && sarafSynced && invoicesSynced &&
      dailySynced && receiptsSynced && historySynced && trackingSynced;
    const storageReady = state.localStorageFailedKeys.size === 0;
    const conflictCount = collectSyncConflicts(state).length;
    const settlementSyncIssue = settlementService.getSyncIssue();
    const success = allSynced && storageReady;
    const syncFailureAreas = [
      [!parentsSynced, `موترها و حواله‌ها${parentSyncFailures.length ? ` (${parentSyncFailures.join('، ')})` : ''}`],
      [!partnersSynced, labelLedgerSyncFailure('سهم شرکا', PARTNER_TRANSACTIONS_TABLE)],
      [!sarafSynced, labelLedgerSyncFailure('دفتر صراف', SARAF_TRANSACTIONS_TABLE)],
      [!invoicesSynced, 'حساب مشتریان'],
      [!dailySynced, labelLedgerSyncFailure('دفتر روزانه و مصرف سرحدی', DAILY_TRANSACTIONS_TABLE)],
      [!receiptsSynced, 'دریافت حواله'],
      [!trackingSynced, 'پیگیری پرونده‌ها'],
      [!historySynced, 'تاریخچهٔ عملیات'],
    ].filter(([failed]) => failed).map(([, label]) => label);
    const syncFailureMessage = settlementSyncIssue ||
      `همگام‌سازی این بخش‌ها کامل نشد: ${syncFailureAreas.join('، ') || 'بخش نامشخص'}`;
    const baseSyncStatus = !storageReady
      ? 'ذخیرهٔ محلی ناموفق بود؛ ثبت تازه در صف ارسال نیست'
      : conflictCount
        ? `${conflictCount} تعارض همگام‌سازی؛ نسخه‌ها را بررسی و انتخاب کنید`
      : success ? 'همگام با سرور'
        : syncFailureMessage;
    const remittanceUnlinkStatus = orphanedRemittanceLinkRecords.size
      ? `؛ پیوند حواله از ${orphanedRemittanceLinkRecords.size} موتر برداشته شد` +
        (orphanedRemittanceLinksSynced === orphanedRemittanceLinkRecords.size
          ? ' و در سرور ثبت شد'
          : '؛ موتر محفوظ و منتظر ارسال است')
      : '';
    const protectedRemittanceStatus = blockedRemittanceDeletes.length
      ? `؛ حذف ${blockedRemittanceDeletes.length} حواله به‌دلیل داشتن دریافت لغو شد و حواله حفظ ماند`
      : '';
    updateSyncUI(success, `${baseSyncStatus}${remittanceUnlinkStatus}${protectedRemittanceStatus}`);

    if (manualAlert && !success) {
      showToast(!storageReady
        ? 'ذخیرهٔ محلی ناموفق بود؛ ثبت تازه در صف ارسال نیست. پشتیبان بگیرید و فضای دستگاه را خالی کنید.'
        : syncFailureMessage, 'error');
    } else if (manualAlert) {
      const successMessage = orphanedRemittanceLinkRecords.size
        ? `همگام‌سازی موفق؛ پیوند حواله از ${orphanedRemittanceLinkRecords.size} موتر برداشته شد.`
        : 'همگام‌سازی با موفقیت انجام شد.';
      showToast(`${successMessage}${blockedRemittanceDeletes.length
        ? ` حذف ${blockedRemittanceDeletes.length} حواله به‌خاطر دریافت‌های ثبت‌شده لغو شد.`
        : ''}`, 'success');
    }
    return success;
  } catch (err) {
    console.error('Sync failed', err);
    updateSyncUI(false, err?.localStorageWriteFailure || state.localStorageFailedKeys.size
      ? 'ذخیرهٔ محلی ناموفق بود؛ ثبت تازه در صف ارسال نیست'
      : describeSyncFailure(err));
    if (manualAlert) showToast('خطا در همگام‌سازی داده‌ها.', 'error');
    return false;
  }
}

async function resolveSyncConflict(conflict, choice) {
  if (state.syncInFlight) await state.syncInFlight;
  if (conflict.collection === 'clearanceTrackingCases') {
    const result = await clearanceTrackingService.resolveConflict(conflict.row.id, choice);
    if (activeAppView === 'dashboard') renderDashboardOverview();
    return result;
  }
  const config = SYNC_CONFLICT_TABLES[conflict.collection];
  if (!config || !state.supabaseClient) {
    return { ok: false, message: 'اتصال سرور برای حل تعارض در دسترس نیست؛ هر دو نسخه محفوظ‌اند.' };
  }
  const rows = state[conflict.collection];
  const index = rows.findIndex((item) => String(item.id) === String(conflict.row.id));
  const row = rows[index];
  if (!row?._sync_conflict) {
    return { ok: false, message: 'این تعارض دیگر موجود نیست؛ فهرست تازه شد.' };
  }

  if (choice === 'server') {
    if (navigator.onLine === false) {
      return { ok: false, message: 'برای انتخاب نسخهٔ سرور، اینترنت را وصل کنید؛ نسخهٔ این دستگاه محفوظ است.' };
    }
    if (conflict.collection === 'records' && !row._sync_conflict.remoteRow &&
      hasLinkedVehicleEntries(row.id)) {
      return { ok: false, message: 'این موتر ثبت‌های وابسته دارد؛ پیش از پذیرفتن حذف سرور، پیوند آن ثبت‌ها را بررسی کنید.' };
    }

    let data;
    let error;
    try {
      ({ data, error } = await state.supabaseClient.from(config.table)
        .select('*').eq('id', row.id).maybeSingle());
    } catch (readError) {
      console.error('Fresh server conflict read failed', readError);
      return { ok: false, message: 'نسخهٔ تازهٔ سرور خوانده نشد؛ هیچ‌کدام از نسخه‌ها حذف نشد.' };
    }
    if (error) {
      return { ok: false, message: 'نسخهٔ تازهٔ سرور خوانده نشد؛ هیچ‌کدام از نسخه‌ها حذف نشد.' };
    }

    const previousRemote = row._sync_conflict.remoteRow;
    const expectedRevision = normalizeSyncRevision(previousRemote?.sync_revision);
    const currentRevision = normalizeSyncRevision(data?.sync_revision);
    if (Boolean(data) !== (expectedRevision !== null) || currentRevision !== expectedRevision) {
      const latest = data ? normalizeRemoteSyncRow(conflict.collection, data) : null;
      markSyncConflict(row, latest, latest ? 'remote_changed' : 'remote_deleted');
      config.save();
      render();
      return { ok: false, message: 'نسخهٔ سرور دوباره تغییر کرده است؛ نسخهٔ تازه را با نسخهٔ این دستگاه مقایسه کنید.' };
    }

    if (data) {
      state[conflict.collection][index] = normalizeRemoteSyncRow(conflict.collection, data);
    } else {
      state[conflict.collection] = rows.filter((item) => item !== row);
      if (conflict.collection === 'remittances') unlinkLocalRemittance(row.id);
    }
    config.save();
    saveAllData();
    render();
    if (conflict.collection === 'sarafTransactions') {
      recordSarafConflictChoice(row, choice, data);
    }
    return {
      ok: true,
      message: data
        ? 'نسخهٔ سرور انتخاب شد؛ نسخهٔ محلی جایگزین شد.'
        : 'حذف سرور پذیرفته شد؛ ثبت محلی موتر حذف شد.',
    };
  }

  if (choice !== 'local') {
    return { ok: false, message: 'انتخاب نسخه شناخته نشد؛ هر دو نسخه محفوظ‌اند.' };
  }

  if (conflict.collection === 'records' && !row._sync_conflict.remoteRow) {
    if (state.syncInFlight) await state.syncInFlight;
    const current = state.records.find((item) => String(item.id) === String(conflict.row.id));
    if (!current?._sync_conflict) {
      return { ok: false, message: 'این تعارض دیگر موجود نیست؛ فهرست تازه شد.' };
    }
    if (current._sync_conflict.remoteRow) {
      return { ok: false, message: 'سرور دوباره تغییر کرده است؛ تعارض تازه را با نسخهٔ این دستگاه مقایسه کنید.' };
    }
    if (navigator.onLine === false) {
      return { ok: false, message: 'برای بازگرداندن موتر، اینترنت را وصل کنید؛ ثبت این دستگاه محفوظ است.' };
    }

    // Keep the displayed conflict until INSERT confirms the restoration. A
    // duplicate ID is handled by uploadQueuedRow as a fresh conflict, never an
    // overwrite of a row another device may have recreated.
    const candidate = {
      ...current,
      _sync_base_revision: null,
      _pending_sync: true,
    };
    delete candidate._sync_conflict;
    const restored = await syncRecordToSupabase(candidate, false);
    if (!restored) {
      if (candidate._sync_conflict) {
        current._sync_conflict = candidate._sync_conflict;
      }
      current._pending_sync = true;
      config.save();
      render();
      return {
        ok: false,
        message: candidate._sync_conflict
          ? 'سرور هنگام بازگرداندن موتر تغییر کرد؛ تعارض تازه برای بررسی محفوظ است.'
          : 'موتر در سرور دوباره ساخته نشد؛ ثبت این دستگاه در صف محفوظ است. اتصال را بررسی و دوباره تلاش کنید.',
      };
    }

    Object.assign(current, candidate);
    delete current._sync_conflict;
    config.save();
    saveAllData();
    render();
    await syncWithSupabase();
    const latest = state.records.find((item) => String(item.id) === String(current.id));
    if (latest?._sync_conflict) {
      return { ok: false, message: 'سرور دوباره تغییر کرده است؛ تعارض تازه برای بررسی محفوظ است.' };
    }
    return {
      ok: true,
      message: latest?._pending_sync
        ? 'موتر در سرور ساخته شد؛ ثبت‌های وابسته هنوز در صف همگام‌سازی‌اند.'
        : 'ثبت این موتر دوباره در سرور ساخته و همگام شد.',
    };
  }

  const remote = row._sync_conflict.remoteRow;
  row._sync_base_revision = normalizeSyncRevision(remote?.sync_revision);
  delete row._sync_conflict;
  row._pending_sync = true;
  config.save();
  render();
  const synced = await syncWithSupabase();
  const current = state[conflict.collection].find((item) => String(item.id) === String(row.id));
  if (current?._sync_conflict) {
    return { ok: false, message: 'سرور دوباره تغییر کرده؛ تعارض تازه برای بررسی نگه داشته شد.' };
  }
  if (conflict.collection === 'sarafTransactions') {
    recordSarafConflictChoice(row, choice, current || row);
  }
  return {
    ok: true,
    message: synced && !current?._pending_sync
      ? 'نسخهٔ این دستگاه ذخیره و با سرور همگام شد.'
      : 'نسخهٔ این دستگاه انتخاب شد و تا همگام‌سازی در صف محفوظ است.',
  };
}

function recordSarafConflictChoice(row, choice, selectedRow) {
  const choiceLabel = choice === 'server' ? 'نسخهٔ سرور' : 'نسخهٔ این دستگاه';
  const transactionType = selectedRow?.transaction_type === 'advance'
    ? 'پیش‌پرداخت یا قرض صراف'
    : selectedRow?.transaction_type === 'repayment' ? 'تسویه از حواله' : '—';
  const amount = selectedRow?.amount == null
    ? '—'
    : `${formatNumber(selectedRow.amount)} ${selectedRow.currency || ''}`.trim();
  const date = selectedRow?.transaction_date
    ? formatReportDate(selectedRow.transaction_date)
    : '—';
  const description = selectedRow?.description || '—';
  recordAudit('RESOLVE', 'saraf_transactions', {
    id: row.id,
    summary: `تعارض دفتر صراف: ${choiceLabel} انتخاب شد؛ مبلغ ${amount}؛ تاریخ ${date}؛ نوع ${transactionType}؛ شرح ${description}`,
  });
}

function normalizeRemoteSyncRow(collection, data) {
  if (collection === 'records') {
    return {
      ...recordFromSupabase(data),
      _sync_base_revision: normalizeSyncRevision(data.sync_revision),
      _pending_sync: false,
    };
  }
  return {
    ...data,
    ...(Object.prototype.hasOwnProperty.call(data, 'amount') ? { amount: Number(data.amount) || 0 } : {}),
    ...(Object.prototype.hasOwnProperty.call(data, 'total_amount') ? { total_amount: Number(data.total_amount) || 0 } : {}),
    _sync_base_revision: normalizeSyncRevision(data.sync_revision),
    _pending_sync: false,
  };
}

function hasLinkedVehicleEntries(vehicleId) {
  return [
    ...state.customerInvoices,
    ...state.dailyTransactions,
    ...state.sarafTransactions,
    ...state.clearanceTrackingCases,
  ]
    .some((entry) => String(entry.vehicle_id) === String(vehicleId) ||
      (Array.isArray(entry.vehicle_allocations) ? entry.vehicle_allocations : []).some((allocation) =>
        String(allocation.vehicle_id) === String(vehicleId)));
}

function unlinkLocalRemittance(remittanceId) {
  for (const record of state.records) {
    if (String(record.remittance_id) !== String(remittanceId)) continue;
    record.remittance_id = null;
    record.remittance_number = '';
    record.remittance_date = '';
    record._pending_sync = true;
  }
  for (const transaction of state.sarafTransactions) {
    if (String(transaction.remittance_id) !== String(remittanceId)) continue;
    transaction.remittance_id = null;
    transaction._pending_sync = true;
  }
  for (const transaction of state.dailyTransactions) {
    if (String(transaction.funding_remittance_id) !== String(remittanceId)) continue;
    transaction.funding_remittance_id = null;
    transaction._pending_sync = true;
  }
  persistLocalData('records', 'saraf', 'daily');
}

function formatSyncConflictValue(key, value) {
  if (['vehicle_id', 'vehicle'].includes(key)) {
    return state.records.find((row) => String(row.id) === String(value))?.plate_number || String(value);
  }
  if (['partner_id'].includes(key)) {
    return state.partners.find((partner) => String(partner.id) === String(value))?.name || String(value);
  }
  if (['remittance_id', 'funding_remittance_id'].includes(key)) {
    return state.remittances.find((item) => String(item.id) === String(value))?.remittance_number || String(value);
  }
  if (key === 'customer_invoice_id') {
    return state.customerInvoices.find((item) => String(item.id) === String(value))?.invoice_number || String(value);
  }
  if (['amount', 'total_amount', 'truck_commission', 'license_fee', 'driver_balance',
    'loading_cost', 'border_expense', 'staff_expense', 'unloading_expense'].includes(key)) {
    return formatNumber(value);
  }
  if (['transaction_date', 'invoice_date', 'due_date', 'remittance_date', 'pre_entry_date',
    'gate_entry_date', 'inspection_date', 'loading_date', 'exit_date', 'paid_date'].includes(key)) {
    try { return formatReportDate(value) || String(value); } catch { return String(value); }
  }
  return String(value);
}

async function syncSarafDataWithSupabase(manualAlert = false) {
  if (!state.supabaseClient || !state.user) {
    noteLedgerSyncFailure(SARAF_TRANSACTIONS_TABLE, { code: 'NO_AUTH' });
    return false;
  }
  try {
    for (const id of state.pendingSarafTransactionDeletes.slice()) {
      const { error } = await state.supabaseClient.from(SARAF_TRANSACTIONS_TABLE).delete().eq('id', id);
      if (error) throw error;
      state.pendingSarafTransactionDeletes = state.pendingSarafTransactionDeletes.filter((pendingId) => pendingId !== id);
    }

    const remoteTransactions = await fetchAllRows(state.supabaseClient, SARAF_TRANSACTIONS_TABLE);
    state.sarafTransactions = mergeSyncedRowsPreservingLocal(
      remoteTransactions.map((row) => ({ ...row, amount: Number(row.amount) })),
      state.sarafTransactions,
      state.pendingSarafTransactionDeletes,
      (row) => Boolean(row.currency && row.currency !== 'AFN'),
    );

    for (const transaction of state.sarafTransactions.slice()) {
      if (!transaction._pending_sync) continue;
      const unsupportedCurrency = Boolean(transaction.currency && transaction.currency !== 'AFN');
      if (unsupportedCurrency) {
        noteLedgerSyncFailure(SARAF_TRANSACTIONS_TABLE, { code: 'UNSUPPORTED_CURRENCY' });
      }
      if (transaction._sync_conflict) {
        noteLedgerSyncFailure(SARAF_TRANSACTIONS_TABLE, { code: 'REVISION_CONFLICT' });
        continue;
      }
      // The live Saraf table is AFN-only. Keep legacy non-AFN rows local instead
      // of silently uploading their amounts as AFN.
      if (unsupportedCurrency) continue;
      // New offline vehicles and remittances must receive server IDs before a linked ledger row is uploaded.
      if (transaction.vehicle_id && !hasSyncedParent(state.records, transaction.vehicle_id)) {
        noteLedgerSyncFailure(
          SARAF_TRANSACTIONS_TABLE,
          { code: 'VEHICLE_PENDING' },
          describePendingParent(state.records, transaction.vehicle_id, {
            entityLabel: 'موتر',
            displayField: 'plate_number',
            displayLabel: 'پلیت',
          }),
        );
        continue;
      }
      if (transaction.remittance_id && !hasSyncedParent(state.remittances, transaction.remittance_id)) {
        noteLedgerSyncFailure(
          SARAF_TRANSACTIONS_TABLE,
          { code: 'REMITTANCE_PENDING' },
          describePendingParent(state.remittances, transaction.remittance_id, {
            entityLabel: 'حواله',
            displayField: 'remittance_number',
            displayLabel: 'حواله',
          }),
        );
        continue;
      }
      transaction.updated_at ||= new Date().toISOString();
      const payload = {
        transaction_type: transaction.transaction_type,
        amount: Number(transaction.amount) || 0,
        transaction_date: normalizeSyncDate(transaction.transaction_date),
        vehicle_id: isUuid(transaction.vehicle_id) ? transaction.vehicle_id : null,
        remittance_id: isUuid(transaction.remittance_id) ? transaction.remittance_id : null,
        description: transaction.description || '',
        updated_at: transaction.updated_at,
      };
      if (isUuid(transaction.id)) payload.id = transaction.id;
      const { error } = await uploadQueuedRow(
        state.supabaseClient,
        SARAF_TRANSACTIONS_TABLE,
        payload,
        transaction,
        {
          normalize: (saved) => ({ amount: Number(saved.amount) || 0 }),
          persist: saveLocalSarafData,
        },
      );
      if (error) throw error;
    }
    saveLocalSarafData();
    const pendingRows = state.sarafTransactions.some((row) => row._pending_sync || row._sync_conflict);
    if (pendingRows && !ledgerSyncFailures.some((detail) => detail.startsWith(`${SARAF_TRANSACTIONS_TABLE}:`))) {
      noteLedgerSyncFailure(SARAF_TRANSACTIONS_TABLE, { code: 'LOCAL_ROWS_PENDING' });
    }
    return !pendingRows;
  } catch (error) {
    noteLedgerSyncFailure(SARAF_TRANSACTIONS_TABLE, error);
    console.error('Saraf data sync failed', error);
    updateSyncUI(false, error?.localStorageWriteFailure
      ? 'ذخیرهٔ محلی ناموفق بود؛ ثبت تازه در صف ارسال نیست'
      : 'حساب صراف محلی است؛ همگام‌سازی Supabase نیاز به بررسی دارد');
    if (manualAlert) showToast('همگام‌سازی دفتر صراف کامل نشد؛ جزئیات را در پیام وضعیت ببینید.', 'error');
    return false;
  }
}

async function syncPartnerDataWithSupabase(manualAlert = false) {
  if (!state.supabaseClient || !state.user) return false;
  serverPartnerIds = new Set();
  try {
    for (const id of state.pendingPartnerTransactionDeletes.slice()) {
      const { error } = await state.supabaseClient.from(PARTNER_TRANSACTIONS_TABLE).delete().eq('id', id);
      if (error) throw error;
      state.pendingPartnerTransactionDeletes = state.pendingPartnerTransactionDeletes.filter((pendingId) => pendingId !== id);
    }

    const { data: remotePartners, error: partnersError } = await state.supabaseClient
      .from(PARTNERS_TABLE).select('id, name, share_percent');
    if (partnersError) throw partnersError;
    serverPartnerIds = new Set((remotePartners || []).map((partner) => String(partner.id)));
    state.partners = DEFAULT_PARTNERS.map((partner) => {
      const remote = (remotePartners || []).find((item) => item.id === partner.id);
      return { ...partner, ...(remote || {}), name: partner.name, share_percent: partner.share_percent };
    });

    const remoteTransactions = await fetchAllRows(state.supabaseClient, PARTNER_TRANSACTIONS_TABLE);
    state.partnerTransactions = mergeSyncedRows(remoteTransactions.map((row) => ({ ...row, amount: Number(row.amount) })), state.partnerTransactions, state.pendingPartnerTransactionDeletes);

    for (const transaction of state.partnerTransactions.slice()) {
      if (!transaction._pending_sync) continue;
      if (transaction._sync_conflict) continue;
      if (!serverPartnerIds.has(String(transaction.partner_id))) {
        noteLedgerSyncFailure(PARTNER_TRANSACTIONS_TABLE, { code: 'PARTNER_PENDING' });
        continue;
      }
      transaction.updated_at ||= new Date().toISOString();
      const payload = {
        partner_id: transaction.partner_id,
        transaction_type: transaction.transaction_type,
        amount: Number(transaction.amount) || 0,
        transaction_date: transaction.transaction_date,
        description: transaction.description || '',
        updated_at: transaction.updated_at,
        ...(transaction.currency === 'USD' ? { currency: 'USD' } : {}),
      };
      if (isUuid(transaction.id)) payload.id = transaction.id;
      const { error } = await uploadQueuedRow(
        state.supabaseClient,
        PARTNER_TRANSACTIONS_TABLE,
        payload,
        transaction,
        {
          normalize: (saved) => ({ amount: Number(saved.amount) || 0 }),
          persist: saveLocalPartnerData,
        },
      );
      if (error) throw error;
    }
    saveLocalPartnerData();
    return !state.partnerTransactions.some((row) => row._pending_sync || row._sync_conflict);
  } catch (error) {
    noteLedgerSyncFailure(PARTNER_TRANSACTIONS_TABLE, error);
    console.error('Partner data sync failed', error);
    const currencyColumnMissing = state.partnerTransactions.some((row) => row._pending_sync && row.currency === 'USD')
      && /currency|column|schema cache/i.test(`${error?.message || ''} ${error?.details || ''}`);
    updateSyncUI(false, error?.localStorageWriteFailure
      ? 'ذخیرهٔ محلی ناموفق بود؛ ثبت تازه در صف ارسال نیست'
      : currencyColumnMissing
        ? 'ثبت دالری غفران در دستگاه محفوظ است؛ ستون ارز در پایگاه داده برای همگام‌سازی موجود نیست'
      : 'Partner data saved locally; Supabase sync needs attention');
    if (manualAlert) showToast('Partner reports need the partners migration in Supabase.', 'error');
    return false;
  }
}

async function syncDailyTransactionsWithSupabase(manualAlert = false) {
  if (!state.supabaseClient || !state.user) {
    noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'NO_AUTH' });
    return false;
  }
  try {
    let needsVehicleLinkMigration = false;
    let needsVehicleAllocationsMigration = false;
    let needsFundingRemittanceMigration = false;
    let needsPaymentSourceMigration = false;
    let needsPayoutGroupMigration = false;
    let needsBorderAdvanceMigration = false;
    let needsPartnerDrawMigration = false;
    await flushDailyDeletes();
    const remoteTransactions = await fetchAllRows(state.supabaseClient, DAILY_TRANSACTIONS_TABLE);
    state.dailyTransactions = mergeSyncedRows(
      remoteTransactions.map((row) => ({ ...row, amount: Number(row.amount) })),
      state.dailyTransactions,
      state.pendingDailyTransactionDeletes,
    ).map((transaction) => {
      if (transaction.transaction_type !== 'partner_settlement' || transaction.payout_group_id) return transaction;
      return {
        ...transaction,
        payout_group_id: String(transaction.id),
        _pending_sync: true,
      };
    });

    const hasLocalAdvanceRows = state.dailyTransactions.some((row) =>
      row.transaction_type === 'border_advance' ||
      row.transaction_type === 'border_advance_return' ||
      row.advance_transaction_id ||
      getExpensePaymentSource(row) === 'border_advance');
    if (hasLocalAdvanceRows) {
      const { error: advanceSchemaError } = await state.supabaseClient
        .from(DAILY_TRANSACTIONS_TABLE)
        .select('advance_transaction_id,advance_recipient')
        .limit(1);
      if (advanceSchemaError &&
          /advance_transaction_id|advance_recipient/i.test(String(advanceSchemaError.message || '')) &&
          /(column|schema cache|could not find)/i.test(String(advanceSchemaError.message || ''))) {
        needsBorderAdvanceMigration = true;
        noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'BORDER_ADVANCE_MIGRATION' });
      } else if (advanceSchemaError) {
        throw advanceSchemaError;
      }
    }

    const transactionsToSync = state.dailyTransactions.slice().sort((left, right) =>
      (left.transaction_type === 'border_advance' ? 0 : 1) -
      (right.transaction_type === 'border_advance' ? 0 : 1));
    for (const transaction of transactionsToSync) {
      if (!transaction._pending_sync) continue;
      const isAdvanceEntry = transaction.transaction_type === 'border_advance' ||
        transaction.transaction_type === 'border_advance_return' ||
        Boolean(transaction.advance_transaction_id) ||
        getExpensePaymentSource(transaction) === 'border_advance';
      if (needsBorderAdvanceMigration && isAdvanceEntry) continue;
      if (transaction._sync_conflict) {
        noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'REVISION_CONFLICT' });
        continue;
      }
      if (transaction.vehicle_id && !hasSyncedParent(state.records, transaction.vehicle_id)) {
        noteLedgerSyncFailure(
          DAILY_TRANSACTIONS_TABLE,
          { code: 'VEHICLE_PENDING' },
          describePendingParent(state.records, transaction.vehicle_id, {
            entityLabel: 'موتر',
            displayField: 'plate_number',
            displayLabel: 'پلیت',
          }),
        );
        continue;
      }
      const pendingAllocatedVehicle = (Array.isArray(transaction.vehicle_allocations)
        ? transaction.vehicle_allocations : []).find((allocation) =>
        !isUuid(allocation?.vehicle_id) || !hasSyncedParent(state.records, allocation.vehicle_id));
      if (pendingAllocatedVehicle) {
        noteLedgerSyncFailure(
          DAILY_TRANSACTIONS_TABLE,
          { code: 'VEHICLE_PENDING' },
          describePendingParent(state.records, pendingAllocatedVehicle.vehicle_id, {
            entityLabel: 'موتر',
            displayField: 'plate_number',
            displayLabel: 'پلیت',
          }),
        );
        continue;
      }
      if (transaction.funding_remittance_id &&
          !hasSyncedParent(state.remittances, transaction.funding_remittance_id)) {
        noteLedgerSyncFailure(
          DAILY_TRANSACTIONS_TABLE,
          { code: 'REMITTANCE_PENDING' },
          describePendingParent(state.remittances, transaction.funding_remittance_id, {
            entityLabel: 'حواله',
            displayField: 'remittance_number',
            displayLabel: 'حواله',
          }),
        );
        continue;
      }
      if (transaction.advance_transaction_id) {
        const parent = state.dailyTransactions.find((row) =>
          String(row.id) === String(transaction.advance_transaction_id) &&
          row.transaction_type === 'border_advance');
        if (!parent || !hasSyncedParent(state.dailyTransactions, transaction.advance_transaction_id) ||
            parent._pending_sync || parent._sync_conflict) {
          noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'BORDER_ADVANCE_PENDING' });
          continue;
        }
      }
      if (transaction.transaction_type === 'customer_payment') {
        const parent = state.customerInvoices.find((row) =>
          String(row.id) === String(transaction.customer_invoice_id));
        if (!hasSyncedParent(state.customerInvoices, transaction.customer_invoice_id) ||
            !parent || parent._pending_sync || parent._sync_conflict) {
          noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'INVOICE_PENDING' });
          continue;
        }
      }
      if (['partner_settlement', 'partner_draw'].includes(transaction.transaction_type) &&
          !serverPartnerIds.has(String(transaction.partner_id))) {
        noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'PARTNER_PENDING' });
        continue;
      }
      transaction.updated_at ||= new Date().toISOString();
      const payload = {
        transaction_type: transaction.transaction_type,
        category: transaction.category,
        partner_id: ['partner_settlement', 'partner_draw'].includes(transaction.transaction_type)
          ? transaction.partner_id : null,
        customer_invoice_id: transaction.transaction_type === 'customer_payment' ? transaction.customer_invoice_id : null,
        ...(Object.prototype.hasOwnProperty.call(transaction, 'vehicle_id')
          ? { vehicle_id: transaction.vehicle_id && isUuid(transaction.vehicle_id) ? transaction.vehicle_id : null }
          : {}),
        ...(Object.prototype.hasOwnProperty.call(transaction, 'vehicle_allocations')
          ? { vehicle_allocations: Array.isArray(transaction.vehicle_allocations)
            ? transaction.vehicle_allocations.map((allocation) => ({
              vehicle_id: allocation.vehicle_id,
              amount: Number(allocation.amount) || 0,
            }))
            : null }
          : {}),
        ...(Object.prototype.hasOwnProperty.call(transaction, 'funding_remittance_id')
          ? { funding_remittance_id: transaction.funding_remittance_id && isUuid(transaction.funding_remittance_id)
            ? transaction.funding_remittance_id : null }
          : {}),
        ...(Object.prototype.hasOwnProperty.call(transaction, 'payment_source')
          ? { payment_source: transaction.payment_source }
          : {}),
        ...(isAdvanceEntry ? {
          advance_transaction_id: isUuid(transaction.advance_transaction_id)
            ? transaction.advance_transaction_id : null,
          advance_recipient: transaction.advance_recipient || null,
        } : {}),
        amount: Number(transaction.amount) || 0,
        transaction_date: normalizeSyncDate(transaction.transaction_date),
        description: transaction.description || '',
        updated_at: transaction.updated_at,
      };
      if (transaction.transaction_type === 'partner_settlement') {
        payload.payout_group_id = transaction.payout_group_id || transaction.id;
      }
      if (isUuid(transaction.id)) payload.id = transaction.id;
      const { data, error } = await uploadQueuedRow(
        state.supabaseClient,
        DAILY_TRANSACTIONS_TABLE,
        payload,
        transaction,
        {
          normalize: (saved) => ({ amount: Number(saved.amount) || 0 }),
          persist: saveLocalDailyData,
        },
      );
      if (error) {
        const missingVehicleColumn = payload.vehicle_id &&
          /vehicle_id/i.test(String(error.message || '')) &&
          /(column|schema cache|could not find)/i.test(String(error.message || ''));
        const missingFundingRemittanceColumn = payload.funding_remittance_id &&
          /funding_remittance_id/i.test(String(error.message || '')) &&
          /(column|schema cache|could not find)/i.test(String(error.message || ''));
        const missingPaymentSourceColumn = Object.prototype.hasOwnProperty.call(payload, 'payment_source') &&
          /payment_source/i.test(String(error.message || '')) &&
          /(column|schema cache|could not find)/i.test(String(error.message || ''));
        const missingVehicleAllocationsColumn = Object.prototype.hasOwnProperty.call(payload, 'vehicle_allocations') &&
          /vehicle_allocations/i.test(String(error.message || '')) &&
          /(column|schema cache|could not find)/i.test(String(error.message || ''));
        const missingPayoutGroupColumn = /payout_group_id/i.test(String(error.message || '')) &&
          /(column|schema cache|could not find)/i.test(String(error.message || ''));
        const missingBorderAdvanceColumn = isAdvanceEntry &&
          /advance_transaction_id|advance_recipient/i.test(String(error.message || '')) &&
          /(column|schema cache|could not find)/i.test(String(error.message || ''));
        const partnerDrawConstraintFailure = transaction.transaction_type === 'partner_draw' &&
          String(error.code || '') === '23514' &&
          /daily_transactions_(transaction_type|category|type_category)_check|partner_draw/i.test([
            error.constraint, error.details, error.message,
          ].filter(Boolean).join(' '));
        if (partnerDrawConstraintFailure) {
          needsPartnerDrawMigration = true;
          noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'PARTNER_DRAW_MIGRATION' });
          continue;
        }
        if (missingVehicleColumn) {
          needsVehicleLinkMigration = true;
          noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'MISSING_VEHICLE_LINK_COLUMN' });
          continue;
        }
        if (missingFundingRemittanceColumn) {
          needsFundingRemittanceMigration = true;
          noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'MISSING_REMITTANCE_LINK_COLUMN' });
          continue;
        }
        if (missingPaymentSourceColumn) {
          needsPaymentSourceMigration = true;
          noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'MISSING_PAYMENT_SOURCE_COLUMN' });
          continue;
        }
        if (missingVehicleAllocationsColumn) {
          needsVehicleAllocationsMigration = true;
          noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'MISSING_VEHICLE_ALLOCATIONS_COLUMN' });
          continue;
        }
        if (missingPayoutGroupColumn) {
          needsPayoutGroupMigration = true;
          noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'MISSING_PAYOUT_GROUP_COLUMN' });
          continue;
        }
        if (missingBorderAdvanceColumn) {
          needsBorderAdvanceMigration = true;
          noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'BORDER_ADVANCE_MIGRATION' });
          continue;
        }
        throw error;
      }
    }
    saveLocalDailyData();
    if (needsVehicleLinkMigration || needsFundingRemittanceMigration || needsPaymentSourceMigration ||
        needsVehicleAllocationsMigration || needsPayoutGroupMigration || needsBorderAdvanceMigration ||
        needsPartnerDrawMigration) {
      const migrations = [
        needsVehicleLinkMigration ? 'پیوند موتر' : '',
        needsFundingRemittanceMigration ? 'منبع حواله' : '',
        needsPaymentSourceMigration ? 'منبع پرداخت مصرف' : '',
        needsVehicleAllocationsMigration ? 'پیوند چندموترهٔ تسویه' : '',
        needsPayoutGroupMigration ? 'شناسهٔ گروه تسویه' : '',
        needsBorderAdvanceMigration ? 'حساب پیش‌پرداخت سرحدی' : '',
        needsPartnerDrawMigration ? 'برداشت شخصی شرکا' : '',
      ].filter(Boolean).join(' و ');
      updateSyncUI(false, `ثبت محلی محفوظ است؛ migration ${migrations} لازم است`);
      noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'MIGRATION_REQUIRED' });
      if (manualAlert) showToast(`ثبت‌ها محفوظ‌اند؛ migration ${migrations} را در Supabase اجرا و دوباره همگام کنید.`, 'error');
      return false;
    }
    const pendingRows = state.dailyTransactions.some((row) => row._pending_sync || row._sync_conflict);
    if (pendingRows && !ledgerSyncFailures.some((detail) => detail.startsWith(`${DAILY_TRANSACTIONS_TABLE}:`))) {
      noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, { code: 'LOCAL_ROWS_PENDING' });
    }
    return !pendingRows;
  } catch (error) {
    noteLedgerSyncFailure(DAILY_TRANSACTIONS_TABLE, error);
    console.error('Daily ledger sync failed', error);
    updateSyncUI(false, error?.localStorageWriteFailure
      ? 'ذخیرهٔ محلی ناموفق بود؛ ثبت تازه در صف ارسال نیست'
      : 'دفتر روزانه محلی است؛ برای همگام‌سازی migration لازم است');
    if (manualAlert) showToast('همگام‌سازی دفتر روزانه کامل نشد؛ جزئیات را در پیام وضعیت ببینید.', 'error');
    return false;
  }
}

async function syncRecordToSupabase(record, showAlert = true) {
  if (!state.supabaseClient || !state.user) {
    noteParentSyncFailure(SUPABASE_TABLE, { code: 'NO_AUTH' });
    return false;
  }
  if (record._pending_sync === false) return true;
  if (record._sync_conflict) {
    noteParentSyncFailure(SUPABASE_TABLE, { code: 'REVISION_CONFLICT' });
    return false;
  }
  if (record.remittance_id || record.remittance_number) {
    const { remittance, code } = resolveRemittanceForRecord(record);
    if (!remittance) {
      if (record.remittance_id) {
        noteParentSyncFailure(SUPABASE_TABLE, { code: code || 'REMITTANCE_PENDING' });
      }
      return !record.remittance_id;
    }
    if (!isUuid(remittance.id) || remittance._pending_sync !== false || remittance._sync_conflict) {
      noteParentSyncFailure(SUPABASE_TABLE, { code: 'REMITTANCE_QUEUED' });
      return false;
    }
  }

  try {
    const payload = supabasePayloadFromRecord(record);
    record.updated_at ||= payload.updated_at;
    const oldId = record.id;
    const { data, error, conflict } = await uploadQueuedRow(
      state.supabaseClient,
      SUPABASE_TABLE,
      payload,
      record,
      {
        normalize: (saved) => recordFromSupabase(saved),
        persist: saveLocalRecords,
      },
    );

    if (error) {
      noteParentSyncFailure(SUPABASE_TABLE, error);
      if (showAlert) console.error('Supabase compare-and-set error', error);
      return false;
    } else if (conflict) {
      noteParentSyncFailure(SUPABASE_TABLE, { code: 'REVISION_CONFLICT' });
      return false;
    } else if (!error && data?.id) {
      delete record.is_sample_record;
      if (oldId !== data.id) {
        reconcileVehicleId(oldId, data.id);
      }
      saveLocalRecords();
      return !record._pending_sync && !record._sync_conflict;
    }
  } catch (err) {
    noteParentSyncFailure(SUPABASE_TABLE, err);
    console.error('Sync record err', err);
    return false;
  }
  noteParentSyncFailure(SUPABASE_TABLE, { code: 'NO_ROW_SAVED' });
  return false;
}

function reconcileVehicleId(oldId, newId) {
  if (oldId === newId) return;
  for (const row of [...state.sarafTransactions, ...state.customerInvoices, ...state.dailyTransactions]) {
    if (row.vehicle_id === oldId) { row.vehicle_id = newId; row._pending_sync = true; }
    if (Array.isArray(row.vehicle_allocations) &&
        row.vehicle_allocations.some((allocation) => allocation.vehicle_id === oldId)) {
      row.vehicle_allocations = row.vehicle_allocations.map((allocation) =>
        allocation.vehicle_id === oldId ? { ...allocation, vehicle_id: newId } : allocation);
      row._pending_sync = true;
    }
  }
  saveLocalSarafData();
  saveLocalCustomerData();
  saveLocalDailyData();
}

function recordFromSupabase(row) {
  const {
    permit_fee,
    clearance_cost,
    clearance_amount,
    driver_hold,
    driver_hold_included,
    ...currentColumns
  } = row;
  return computeRecordValues({
    ...currentColumns,
    id: row.id,
    remittance_id: row.remittance_id || null,
    plate_number: row.plate ?? row.plate_number ?? '',
    container_number: row.container_number ?? '',
    customer_name: row.customer ?? row.customer_name ?? '',
    border_date: row.gate_entry_date ?? row.border_date ?? '',
    customs_entry_date: row.inspection_date ?? row.customs_entry_date ?? '',
    clearance_date: row.exit_date ?? row.clearance_date ?? '',
    license_fee: row.license_fee ?? 0,
    driver_balance: row.driver_balance ?? 0,
    unloading_expense: row.unloading_expense ?? 0,
  });
}

function supabasePayloadFromRecord(record) {
  const payload = {
    plate: record.plate_number || '',
    driver_name: record.driver_name || '',
    driver_phone: record.driver_phone || '',
    customer: record.customer_name || '',
    container_number: record.container_number || '',
    cargo: record.cargo || '',
    hangar: record.hangar || '',
    decision: record.decision || record.stage || '',
    pre_entry_date: record.pre_entry_date || '',
    gate_entry_date: record.border_date || '',
    inspection_date: record.customs_entry_date || '',
    loading_date: record.loading_date || '',
    exit_date: record.clearance_date || '',
    remittance_date: record.remittance_date || '',
    staff_expense: Number(record.staff_expense) || 0,
    loading_cost: Number(record.loading_cost) || 0,
    unloading_expense: Number(record.unloading_expense) || 0,
    driver_balance: Number(record.driver_balance) || 0,
    truck_commission: Number(record.truck_commission) || 0,
    license_fee: Number(record.license_fee) || 0,
    border_expense: Number(record.border_expense) || 0,
    paid_to: record.paid_to || '',
    paid_date: record.paid_date || '',
    notes: record.notes || '',
    updated_at: record.updated_at || new Date().toISOString()
  };
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(record.remittance_id || '')) {
    payload.remittance_id = record.remittance_id;
  } else {
    payload.remittance_id = null;
  }
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(record.id || '')) {
    payload.id = record.id;
  }
  return payload;
}

function updateSyncUI(isOnline, text) {
  const badge = document.getElementById('syncBadge');
  const textEl = document.getElementById('syncText');
  if (textEl) textEl.textContent = text;
  syncConflictUI?.refresh();
  if (!badge) return;

  if (isOnline) {
    badge.classList.remove('offline');
    badge.classList.add('online');
  } else {
    badge.classList.remove('online');
    badge.classList.add('offline');
  }
  if (activeAppView === 'dashboard') renderDashboardOverview();
}

// Utilities
function formatNumber(num) {
  if (num === null || num === undefined || isNaN(num)) return '0';
  return Number(num).toLocaleString('en-US');
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function showToast(message, type = 'info', action = null) {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  const content = document.createElement('span');
  content.textContent = toEnglishDigits(message);
  toast.appendChild(content);
  if (action?.label && typeof action.onClick === 'function') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary btn-sm';
    button.textContent = action.label;
    button.addEventListener('click', () => {
      action.onClick();
      toast.remove();
    });
    toast.appendChild(button);
  }

  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, action ? 15000 : 4000);
}
