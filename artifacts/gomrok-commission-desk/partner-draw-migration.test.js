import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('./supabase/migrations/20261124160000_partner-draws.sql', import.meta.url),
  'utf8',
);

test('partner draw migration is additive and protects its partner and cash links', () => {
  assert.match(migration, /begin;[\s\S]*commit;/i);
  assert.match(migration, /transaction_type = 'partner_draw' and category = 'partner_draw'/i);
  assert.match(migration, /partner_id is not null/i);
  assert.match(migration, /vehicle_id is null and vehicle_allocations is null/i);
  assert.match(migration, /payment_source = 'company_cash' and funding_remittance_id is null/i);
  assert.match(migration, /payment_source = 'remittance_cash' and funding_remittance_id is not null/i);
  assert.match(migration, /receipt_total - remittance_cash_spent/i);
  assert.match(migration, /transaction_type in \('partner_settlement', 'partner_draw'\)/i);
  assert.match(migration, /transaction_type not in \('partner_settlement', 'partner_draw'\)/i);
  assert.doesNotMatch(migration, /insert\s+into\s+public\.daily_transactions/i);
  assert.doesNotMatch(migration, /delete\s+from\s+public\.daily_transactions/i);
});
