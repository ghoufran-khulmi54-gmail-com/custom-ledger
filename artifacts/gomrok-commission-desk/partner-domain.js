import { createRemittanceSummaryIndex } from "./remittance-domain.js";

export const DEFAULT_PARTNERS = Object.freeze([
  { id: '30000000-0000-4000-8000-000000000001', name: 'غفران', share_percent: 52 },
  { id: '30000000-0000-4000-8000-000000000002', name: 'شریک دوم', share_percent: 42 },
  { id: '30000000-0000-4000-8000-000000000003', name: 'شریک سوم', share_percent: 6 },
]);

const PERSIAN_DATE_FORMATTER = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
  timeZone: 'UTC',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});
const PERSIAN_DATE_CACHE = new Map();

export function parseReportDate(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return utcDate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
  }
  const normalized = normalizeDigits(String(value ?? '').trim());
  const match = normalized.match(/^(\d{3,4})[\/-](\d{1,2})[\/-](\d{1,2})/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year > 1700) return validUtcDate(year, month, day);
  return persianToGregorian(year, month, day);
}

export function areReportDatesEqual(firstValue, secondValue) {
  const firstDate = parseReportDate(firstValue);
  const secondDate = parseReportDate(secondValue);
  if (firstDate && secondDate) {
    return reportDateToISO(firstDate) === reportDateToISO(secondDate);
  }
  return String(firstValue ?? '').trim() === String(secondValue ?? '').trim();
}

export function getCurrentPeriods(now = new Date()) {
  const today = utcDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
  const dayFromSaturday = (today.getUTCDay() + 1) % 7;
  const weekStart = addDays(today, -dayFromSaturday);
  const weekEnd = addDays(weekStart, 6);

  const persian = getPersianParts(today);
  const monthStart = persianToGregorian(persian.year, persian.month, 1);
  const nextMonth = persian.month === 12
    ? persianToGregorian(persian.year + 1, 1, 1)
    : persianToGregorian(persian.year, persian.month + 1, 1);
  const monthEnd = addDays(nextMonth, -1);

  return {
    week: { start: weekStart, end: weekEnd, label: 'هفته جاری' },
    month: { start: monthStart, end: monthEnd, label: 'ماه جاری' },
  };
}

export function createCustomPeriod(startValue, endValue) {
  const start = parseReportDate(startValue);
  const end = parseReportDate(endValue);
  if (!start || !end || start > end) return null;
  return { start, end, label: 'بازه انتخابی' };
}

export function filterTransactionsByDateRange(transactions = [], startValue = '', endValue = '', dateField = 'transaction_date') {
  if (!startValue && !endValue) return transactions.slice();
  const start = startValue ? parseReportDate(startValue) : null;
  const end = endValue ? parseReportDate(endValue) : null;
  if ((startValue && !start) || (endValue && !end) || (start && end && start > end)) return [];

  return transactions.filter((transaction) => {
    const date = parseReportDate(transaction?.[dateField]);
    return Boolean(date && (!start || date >= start) && (!end || date <= end));
  });
}

export function summarizePartnerTransactions(transactions = [], partnerId, startValue = '', endValue = '') {
  const filtered = filterTransactionsByDateRange(transactions, startValue, endValue)
    .filter((transaction) => String(transaction.partner_id) === String(partnerId));
  const totals = {
    AFN: { income: 0, expense: 0 },
    USD: { income: 0, expense: 0 },
  };
  for (const transaction of filtered) {
    const currency = transaction.currency === 'USD' ? 'USD' : 'AFN';
    const type = transaction.transaction_type === 'income' ? 'income' : 'expense';
    totals[currency][type] += Number(transaction.amount) || 0;
  }
  return { transactions: filtered, totals };
}

export function buildPartnerReport({
  period,
  partners = [],
  remittances = [],
  records = [],
  transactions = [],
  dailyTransactions = [],
  personalPartnerId,
}) {
  if (!period?.start || !period?.end) return emptyReport(period);

  let companyRevenue = 0;
  let companyExpenses = 0;
  let companyDailyExpenses = 0;
  const summaryIndex = createRemittanceSummaryIndex(records, dailyTransactions);
  for (const remittance of remittances) {
    const linkedRecords = summaryIndex.recordsFor(remittance.id);
    const remittanceDate = parseReportDate(remittance.remittance_date) ||
      linkedRecords.map((record) => parseReportDate(record.remittance_date)).find(Boolean);
    if (!isInPeriod(remittanceDate, period)) continue;
    const summary = summaryIndex.get(remittance);
    companyRevenue += summary.totalAmount;
    companyExpenses += summary.totalExpenses;
    companyDailyExpenses += summary.dailyExpenseDeduction;
  }

  const companyNetProfit = companyRevenue - companyExpenses - companyDailyExpenses;
  const partnerShares = partners.map((partner) => ({
    ...partner,
    amount: companyNetProfit * (Number(partner.share_percent) || 0) / 100,
  }));
  const ghShare = partnerShares.find((partner) => partner.name === 'غفران' || String(partner.id) === String(personalPartnerId));
  const partnerTransactions = transactions.filter((transaction) =>
    String(transaction.partner_id) === String(personalPartnerId) &&
    isInPeriod(parseReportDate(transaction.transaction_date), period));
  const personalIncome = partnerTransactions
    .filter((transaction) => transaction.transaction_type === 'income')
    .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);
  const personalExpenses = partnerTransactions
    .filter((transaction) => transaction.transaction_type === 'expense')
    .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);
  const ghProfitShare = Number(ghShare?.amount) || 0;

  return {
    period,
    companyRevenue,
    companyExpenses,
    companyDailyExpenses,
    companyNetProfit,
    partnerShares,
    ghProfitShare,
    personalIncome,
    personalExpenses,
    // Ghoufran's personal cash account is independent of the company's profit share.
    ghBalance: personalIncome - personalExpenses,
  };
}

export function formatReportDate(value) {
  if (!value) return '—';
  const date = value instanceof Date ? value : parseReportDate(value);
  if (!date) return String(value);
  return new Intl.DateTimeFormat('fa-AF-u-ca-persian-nu-latn', {
    timeZone: 'UTC',
    dateStyle: 'medium',
  }).format(date);
}

export function reportDateToISO(date) {
  return date instanceof Date ? date.toISOString().slice(0, 10) : '';
}

function emptyReport(period) {
  return {
    period,
    companyRevenue: 0,
    companyExpenses: 0,
    companyDailyExpenses: 0,
    companyNetProfit: 0,
    partnerShares: [],
    ghProfitShare: 0,
    personalIncome: 0,
    personalExpenses: 0,
    ghBalance: 0,
  };
}

function isInPeriod(date, period) {
  return Boolean(date && date >= period.start && date <= period.end);
}

function getPersianParts(date) {
  const parts = PERSIAN_DATE_FORMATTER.formatToParts(date);
  return {
    year: Number(parts.find((part) => part.type === 'year')?.value),
    month: Number(parts.find((part) => part.type === 'month')?.value),
    day: Number(parts.find((part) => part.type === 'day')?.value),
  };
}

function persianToGregorian(year, month, day) {
  const key = `${year}/${month}/${day}`;
  if (PERSIAN_DATE_CACHE.has(key)) return PERSIAN_DATE_CACHE.get(key);
  const gregorianYear = year + 621;
  for (let offset = 0; offset < 380; offset += 1) {
    const candidate = utcDate(gregorianYear, 3, 19 + offset);
    const parts = getPersianParts(candidate);
    if (parts.year === year && parts.month === month && parts.day === day) {
      PERSIAN_DATE_CACHE.set(key, candidate);
      return candidate;
    }
  }
  PERSIAN_DATE_CACHE.set(key, null);
  return null;
}

function normalizeDigits(value) {
  return value
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

function validUtcDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = utcDate(year, month, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day
    ? date
    : null;
}

function utcDate(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day));
}

function addDays(date, amount) {
  return utcDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate() + amount);
}
