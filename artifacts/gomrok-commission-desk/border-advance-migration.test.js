import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('./supabase/migrations/20261124150000_border-expense-advances.sql', import.meta.url),
  'utf8',
);

test('border advance migration is additive and keeps parent rows when deleting linked advances', () => {
  assert.match(migration, /add column if not exists advance_transaction_id/i);
  assert.match(migration, /add column if not exists advance_recipient/i);
  assert.match(migration, /references public\.daily_transactions\(id\) on delete restrict/i);
  assert.match(migration, /begin;[\s\S]*commit;/i);
  assert.doesNotMatch(migration, /\bdelete\s+from\s+public\.daily_transactions\b/i);
  assert.doesNotMatch(migration, /\btruncate\b/i);
});

test('border advance migration limits linked expenses and refunds to their advance amount', () => {
  assert.match(migration, /border_advance_return/);
  assert.match(migration, /Border advance settlements exceed the advance amount/i);
  assert.match(migration, /for update/i);
  assert.match(migration, /vehicle must belong to its funding remittance/i);
});
