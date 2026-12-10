import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('./supabase/migrations/20261115090000_partner-settlement-vehicle-allocations.sql', import.meta.url),
  'utf8',
);

test('payout allocation migration adds attribution to existing rows and validates total preservation', () => {
  assert.match(migration, /add column if not exists vehicle_allocations jsonb/i);
  assert.match(migration, /allocated_total <> new\.amount/i);
  assert.match(migration, /before insert or update on public\.daily_transactions/i);
  assert.doesNotMatch(migration, /insert\s+into\s+public\.daily_transactions/i);
});
