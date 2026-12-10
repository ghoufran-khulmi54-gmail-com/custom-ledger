import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSavedDateRange,
  normalizeSavedDateRanges,
  removeSavedDateRange,
  renameSavedDateRange,
} from './saved-date-ranges-domain.js';

const firstRange = {
  id: 'month-one',
  name: 'تسویه ماهانه',
  start: '2025-03-21',
  end: '2025-04-20',
};

test('creates a named date range after trimming its name and validating its dates', () => {
  assert.deepEqual(createSavedDateRange({
    id: 'period-one',
    name: '  تسویه فروردین  ',
    start: '1404/01/01',
    end: '1404/01/31',
  }), {
    id: 'period-one',
    name: 'تسویه فروردین',
    start: '1404/01/01',
    end: '1404/01/31',
  });
});

test('rejects blank, duplicate, overlong, and reversed saved ranges', () => {
  assert.throws(() => createSavedDateRange({ ...firstRange, name: ' ' }), /نام وارد کنید/);
  assert.throws(() => createSavedDateRange({ ...firstRange, name: 'تسویه ماهانه' }, [firstRange]), /قبلاً/);
  assert.throws(() => createSavedDateRange({ ...firstRange, name: 'a'.repeat(81) }), /۸۰/);
  assert.throws(() => createSavedDateRange({ ...firstRange, start: '2025-04-20', end: '2025-03-21' }), /معتبر نیست/);
});

test('renames a range without changing its dates and prevents duplicate names', () => {
  const renamed = renameSavedDateRange([firstRange], firstRange.id, '  پایان ماه  ');
  assert.deepEqual(renamed, [{ ...firstRange, name: 'پایان ماه' }]);
  assert.throws(
    () => renameSavedDateRange([firstRange, { ...firstRange, id: 'month-two', name: 'سه‌ماهه' }], firstRange.id, 'سه‌ماهه'),
    /قبلاً/,
  );
});

test('removes only the selected range and ignores invalid stored entries on load', () => {
  assert.deepEqual(removeSavedDateRange([firstRange, { ...firstRange, id: 'month-two' }], firstRange.id), [
    { ...firstRange, id: 'month-two' },
  ]);
  assert.deepEqual(normalizeSavedDateRanges([
    firstRange,
    { ...firstRange, id: 'bad', start: '2025-04-20', end: '2025-03-21' },
    null,
  ]), [firstRange]);
});
