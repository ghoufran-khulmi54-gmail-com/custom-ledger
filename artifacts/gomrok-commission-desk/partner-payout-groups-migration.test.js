import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('./supabase/migrations/20261115120000_partner-payout-groups.sql', import.meta.url),
  'utf8',
);
const bootstrap = readFileSync(
  new URL('./supabase/migrations/daily-transactions.sql', import.meta.url),
  'utf8',
);

test('payout identity migration safely backfills existing settlements and enforces one row per payout', () => {
  assert.match(migration, /add column if not exists payout_group_id uuid/i);
  assert.match(migration, /set payout_group_id = id/i);
  assert.match(migration, /create unique index if not exists daily_transactions_payout_group_idx/i);
  assert.match(migration, /before insert or update on public\.daily_transactions/i);
  assert.match(migration, /coalesce\(new\.payout_group_id, new\.id\)/i);
  assert.doesNotMatch(migration, /\b(drop table|truncate|delete\s+from|insert\s+into)\b/i);
});

test('fresh cashbook tables include the payout identity constraint', () => {
  assert.match(bootstrap, /payout_group_id uuid/i);
  assert.match(bootstrap, /transaction_type = 'partner_settlement' and payout_group_id is not null/i);
});
