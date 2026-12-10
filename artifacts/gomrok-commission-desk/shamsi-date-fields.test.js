import test from 'node:test';
import assert from 'node:assert/strict';
import { parseShamsiInput, storedDateToISO, formatShamsiInput } from './shamsi-calendar-domain.js';

test('English-digit Shamsi input converts to the corresponding ISO date', () => {
  const stored = parseShamsiInput('1404/01/01');
  assert.equal(stored, '2025-03-21');
  assert.equal(formatShamsiInput(stored), '1404/01/01');
});

test('existing ISO and Shamsi transaction dates both remain readable', () => {
  for (const [stored, expected] of [
    ['2025-03-21', '2025-03-21'],
    ['1404/01/01', '2025-03-21'],
    ['۱۴۰۴/۰۱/۰۱', '2025-03-21'],
  ]) {
    assert.equal(storedDateToISO(stored), expected);
    assert.equal(formatShamsiInput(expected), '1404/01/01');
  }
});
