import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHAMSI_MONTHS, SHAMSI_WEEKDAYS, getTodayISO, getShamsiParts, shamsiToISO,
  getMonthDays, shiftShamsiMonth, addISODays, toPersianDigits,
  formatShamsiDate, formatGregorianDate,
} from './shamsi-calendar-domain.js';

test('Kabul today changes at 19:30 UTC, independently of the device timezone', () => {
  assert.equal(getTodayISO(new Date('2026-10-30T19:29:59Z')), '2026-10-30');
  assert.equal(getTodayISO(new Date('2026-10-30T19:30:00Z')), '2026-10-31');
  assert.equal(getTodayISO(new Date('2025-03-20T19:30:00Z')), '2025-03-21');
  assert.throws(() => getTodayISO(new Date('invalid')), RangeError);
});

test('Shamsi conversion handles Nowruz, the Gregorian year boundary and leap Hout', () => {
  assert.deepEqual(getShamsiParts('2025-03-21'), { year: 1404, month: 1, day: 1 });
  assert.equal(shamsiToISO(1404, 1, 1), '2025-03-21');
  assert.equal(shamsiToISO(1399, 12, 30), '2021-03-20');
  assert.equal(shamsiToISO(1400, 12, 30), null);
  assert.equal(shamsiToISO(1403, 12, 30), '2025-03-20');
  assert.equal(shamsiToISO(1404, 10, 11), '2026-01-01');
  for (const iso of ['2024-02-29', '2024-03-20', '2025-12-31', '2026-10-30']) {
    const { year, month, day } = getShamsiParts(iso);
    assert.equal(shamsiToISO(year, month, day), iso);
  }
});

test('calendar uses Afghan names, English digits and Saturday-first weeks', () => {
  assert.equal(SHAMSI_MONTHS.length, 12);
  assert.equal(SHAMSI_MONTHS[0], 'حمل');
  assert.equal(SHAMSI_MONTHS[11], 'حوت');
  assert.equal(SHAMSI_WEEKDAYS[0], 'شنبه');
  assert.equal(SHAMSI_WEEKDAYS[6], 'جمعه');
  assert.equal(formatShamsiDate('2025-03-21', { includeWeekday: true }), 'جمعه، 1 حمل 1404');
  assert.equal(toPersianDigits('1404/01/09'), '۱۴۰۴/۰۱/۰۹');
  assert.ok(formatGregorianDate('2025-03-21').includes('2025'));
});

test('month models include valid contiguous dates and correctly aligned weekdays', () => {
  for (const [year, month, expected] of [[1404, 1, 31], [1404, 7, 30], [1400, 12, 29], [1399, 12, 30]]) {
    const model = getMonthDays(year, month);
    assert.equal(model.days.length, expected);
    assert.equal(model.days[0].weekday, model.offset);
    assert.ok(model.offset >= 0 && model.offset <= 6);
    for (const [index, day] of model.days.entries()) {
      assert.deepEqual(getShamsiParts(day.iso), { year, month, day: index + 1 });
      assert.equal(day.weekday, (model.offset + index) % 7);
      assert.equal(day.iso, addISODays(model.days[0].iso, index));
    }
  }
  assert.equal(getMonthDays(1404, 1).offset, 6); // Nowruz is Friday.
  assert.ok([29, 30].includes(getMonthDays(1699, 12).days.length));
});

test('month/day navigation crosses years without altering the selected value', () => {
  assert.deepEqual(shiftShamsiMonth(1404, 1, -1), { year: 1403, month: 12 });
  assert.deepEqual(shiftShamsiMonth(1403, 12, 1), { year: 1404, month: 1 });
  assert.deepEqual(shiftShamsiMonth(1403, 12, 13), { year: 1405, month: 1 });
  assert.equal(addISODays('2025-03-20', 1), '2025-03-21');
  assert.equal(addISODays('2025-01-01', -1), '2024-12-31');
  assert.equal(addISODays('2024-02-28', 1), '2024-02-29');
});

test('invalid dates and unsupported navigation fail explicitly', () => {
  for (const date of ['2025-02-29', '2025-13-01', '2025-01-32', '۱۴۰۴/۰۱/۰۱', '', null]) {
    assert.throws(() => getShamsiParts(date), RangeError);
  }
  for (const args of [[1404, 7, 31], [1404, 13, 1], [1404, 1, 0], [1404, 1, 1.5], [999, 1, 1], [1700, 1, 1]]) {
    assert.equal(shamsiToISO(...args), null);
  }
  assert.throws(() => getMonthDays(1404, 0), RangeError);
  assert.throws(() => shiftShamsiMonth(1000, 1, -1), RangeError);
  assert.throws(() => shiftShamsiMonth(1699, 12, 1), RangeError);
  assert.throws(() => addISODays('2025-01-01', 0.5), RangeError);
});
