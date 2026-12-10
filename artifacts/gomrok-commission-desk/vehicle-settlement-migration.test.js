import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationPath = new URL('./supabase/migrations/20261104160000_vehicle_settlement_receipts_and_sources.sql', import.meta.url);

test('vehicle settlement migration is additive and protects receipts from over-settlement', async () => {
  const sql = await readFile(migrationPath, 'utf8');
  assert.match(sql, /add column if not exists payment_source/i);
  assert.match(sql, /create table if not exists public\.remittance_receipts/i);
  assert.match(sql, /sync_revision bigint not null default 1/i);
  assert.match(sql, /gomrok_check_remittance_settlement_total/i);
  assert.match(sql, /before update of total_amount on public\.remittances/i);
  assert.match(sql, /receipts_total \+ saraf_total > gross/i);
  assert.match(sql, /create policy gomrok_role_delete[\s\S]*?= 'admin'/i);
  assert.doesNotMatch(sql, /\b(?:truncate|drop table|delete from|update public\.)\b/i);
});
