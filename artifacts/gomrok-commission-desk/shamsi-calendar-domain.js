import { parseReportDate } from './partner-domain.js';

// The calendar is a read-only view. Dates at its boundary are ISO date-only
// strings; it never rewrites dates in accounting records or browser storage.
export const SHAMSI_MONTHS = Object.freeze([
  'حمل', 'ثور', 'جوزا', 'سرطان', 'اسد', 'سنبله',
  'میزان', 'عقرب', 'قوس', 'جدی', 'دلو', 'حوت',
]);
export const SHAMSI_WEEKDAYS = Object.freeze([
  'شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه',
]);
export const MIN_SHAMSI_YEAR = 1000;
export const MAX_SHAMSI_YEAR = 1699;

const shamsiFormatter = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
  timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric',
});
const kabulFormatter = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
  timeZone: 'Asia/Kabul', year: 'numeric', month: '2-digit', day: '2-digit',
});
const gregorianFormatter = new Intl.DateTimeFormat('fa-AF-u-ca-gregory', {
  timeZone: 'UTC', numberingSystem: 'latn', year: 'numeric', month: 'long', day: 'numeric',
});
const DAY_MS = 86_400_000;

function partsFor(formatter, date) {
  return Object.fromEntries(formatter.formatToParts(date)
    .filter(({ type }) => ['year', 'month', 'day'].includes(type))
    .map(({ type, value }) => [type, Number(value)]));
}

function parseISODate(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    throw new RangeError('Expected an ISO date-only value (YYYY-MM-DD).');
  }
  const date = new Date(`${iso}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    throw new RangeError('Invalid calendar date.');
  }
  return date;
}

function assertMonth(year, month) {
  if (!Number.isInteger(year) || year < MIN_SHAMSI_YEAR || year > MAX_SHAMSI_YEAR ||
      !Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError('Shamsi year or month is outside the calendar range.');
  }
}

export function getTodayISO(now = new Date()) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new RangeError('Expected a valid current instant.');
  }
  const { year, month, day } = partsFor(kabulFormatter, now);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getShamsiParts(iso) {
  return partsFor(shamsiFormatter, parseISODate(iso));
}

export function shamsiToISO(year, month, day) {
  if (!Number.isInteger(year) || year < MIN_SHAMSI_YEAR || year > MAX_SHAMSI_YEAR ||
      !Number.isInteger(month) || month < 1 || month > 12 ||
      !Number.isInteger(day) || day < 1 || day > 31) return null;
  // Reuse the accounting reports' Intl-backed conversion, without modifying it.
  const date = parseReportDate(`${year}/${month}/${day}`);
  return date ? date.toISOString().slice(0, 10) : null;
}

export function getMonthDays(year, month) {
  assertMonth(year, month);
  const firstISO = shamsiToISO(year, month, 1);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  // The upper boundary still needs the following year's first day to determine
  // the length of Hout. That date is not offered as a selectable calendar year.
  const next = parseReportDate(`${nextYear}/${nextMonth}/1`);
  const first = parseISODate(firstISO);
  const count = Math.round((next.getTime() - first.getTime()) / DAY_MS);
  const offset = (first.getUTCDay() + 1) % 7;
  return {
    year, month, offset,
    days: Array.from({ length: count }, (_, index) => ({
      day: index + 1,
      iso: addISODays(firstISO, index),
      weekday: (offset + index) % 7,
    })),
  };
}

export function shiftShamsiMonth(year, month, delta) {
  assertMonth(year, month);
  if (!Number.isInteger(delta)) throw new RangeError('Month offset must be an integer.');
  const absolute = year * 12 + month - 1 + delta;
  const result = { year: Math.floor(absolute / 12), month: ((absolute % 12) + 12) % 12 + 1 };
  assertMonth(result.year, result.month);
  return result;
}

export function addISODays(iso, amount) {
  if (!Number.isInteger(amount)) throw new RangeError('Day offset must be an integer.');
  const date = parseISODate(iso);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function toPersianDigits(value) {
  return String(value).replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
}

export function toEnglishDigits(value) {
  return String(value ?? '')
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

export function parseShamsiInput(value) {
  const match = toEnglishDigits(value).trim().match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  return match ? shamsiToISO(...match.slice(1).map(Number)) : null;
}

export function storedDateToISO(value) {
  const normalized = toEnglishDigits(value).trim();
  if (!normalized) return null;
  const match = normalized.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (!match) return null;
  if (Number(match[1]) < 1700) return parseShamsiInput(normalized);
  const iso = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  try { parseISODate(iso); return iso; } catch { return null; }
}

export function formatShamsiInput(iso) {
  const { year, month, day } = getShamsiParts(iso);
  return `${year}/${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
}

export function formatShamsiDate(iso, { includeWeekday = false } = {}) {
  const { year, month, day } = getShamsiParts(iso);
  const date = `${day} ${SHAMSI_MONTHS[month - 1]} ${year}`;
  const weekday = SHAMSI_WEEKDAYS[(parseISODate(iso).getUTCDay() + 1) % 7];
  return includeWeekday ? `${weekday}، ${date}` : date;
}

export function formatGregorianDate(iso) {
  return gregorianFormatter.format(parseISODate(iso));
}
