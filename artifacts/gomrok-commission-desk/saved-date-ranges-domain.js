import { createCustomPeriod } from './partner-domain.js';

const MAX_NAME_LENGTH = 80;

function normalizeName(name) {
  return String(name ?? '').trim();
}

function validateName(name, ranges, ignoredId = '') {
  const normalizedName = normalizeName(name);
  if (!normalizedName) throw new Error('برای بازه یک نام وارد کنید.');
  if (normalizedName.length > MAX_NAME_LENGTH) throw new Error('نام بازه نباید بیشتر از ۸۰ نویسه باشد.');
  const duplicate = ranges.some((range) =>
    range.id !== ignoredId && range.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase());
  if (duplicate) throw new Error('این نام قبلاً برای یک بازه استفاده شده است.');
  return normalizedName;
}

function isValidPeriod(start, end) {
  return Boolean(createCustomPeriod(start, end));
}

export function normalizeSavedDateRanges(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((range) =>
    range && typeof range.id === 'string' && range.id.trim() &&
    typeof range.name === 'string' && normalizeName(range.name).length <= MAX_NAME_LENGTH &&
    isValidPeriod(range.start, range.end))
    .map((range) => ({
      id: range.id,
      name: normalizeName(range.name),
      start: String(range.start),
      end: String(range.end),
    }));
}

export function createSavedDateRange(range, existingRanges = []) {
  const normalizedName = validateName(range?.name, existingRanges);
  if (!range?.id || !isValidPeriod(range.start, range.end)) {
    throw new Error('بازهٔ تاریخ معتبر نیست.');
  }
  return {
    id: String(range.id),
    name: normalizedName,
    start: String(range.start),
    end: String(range.end),
  };
}

export function renameSavedDateRange(ranges, id, name) {
  const existing = ranges.find((range) => range.id === id);
  if (!existing) throw new Error('بازهٔ انتخاب‌شده پیدا نشد.');
  const normalizedName = validateName(name, ranges, id);
  return ranges.map((range) => range.id === id ? { ...range, name: normalizedName } : range);
}

export function removeSavedDateRange(ranges, id) {
  return ranges.filter((range) => range.id !== id);
}
