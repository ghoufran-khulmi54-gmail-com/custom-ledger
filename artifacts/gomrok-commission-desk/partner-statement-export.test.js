import assert from 'node:assert/strict';
import test from 'node:test';
import { serializePartnerStatementCsv } from './partner-statement-export.js';

test('statement CSV preserves ISO dates, separates columns, and includes only supplied totals', () => {
  const csv = serializePartnerStatementCsv({
    title: 'صورت‌حساب غفران',
    start: '2026-10-30',
    end: '2026-10-30',
    headers: ['تاریخ', 'شرح', 'مبلغ', 'ارز'],
    rows: [['2026-10-30', 'درآمد', 120, 'افغانی']],
    summaryRows: [['جمع در بازه', '', 120, 'افغانی']],
  });

  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /"2026-10-30"/);
  assert.match(csv, /"جمع در بازه","","120","افغانی"/);
  assert.doesNotMatch(csv, /2026\/10\/30/);
});

test('statement CSV neutralizes spreadsheet formulas in text cells', () => {
  const csv = serializePartnerStatementCsv({
    title: 'دفتر',
    headers: ['شرح'],
    rows: [['=HYPERLINK("https://example.invalid")']],
  });

  assert.match(csv, /"'=HYPERLINK\(""https:\/\/example\.invalid""\)"/);
});
