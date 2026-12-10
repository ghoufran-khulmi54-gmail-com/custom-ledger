import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migration = await readFile(
  new URL('./supabase/migrations/20261104190000_clearance-tracking-shared-data.sql', import.meta.url),
  'utf8',
);

test('clearance tracking migration preserves existing records and finance tables', () => {
  assert.match(migration, /create table if not exists public\.clearance_tracking_cases/i);
  assert.match(migration, /references public\.truck_commissions\(id\) on delete set null/i);
  assert.doesNotMatch(migration, /\b(drop table|truncate|delete\s+from|update\s+public\.(truck_commissions|remittances|daily_transactions|partners))\b/i);
});

test('tracking table has explicit authorization and revision protections', () => {
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /app_metadata[\s\S]{0,80}authorized/i);
  assert.match(migration, /public\.gomrok_sync_revision_guard\(\)/i);
});

test('public lookup returns only the privacy-safe tracking fields', () => {
  const functionSql = migration.split('create or replace function public.get_public_clearance_tracking')[1];
  assert.ok(functionSql, 'public tracking function is present');
  for (const field of ['vehicle_plate', 'container_number', 'status', 'missing_documents', 'next_action', 'last_updated_at']) {
    assert.match(functionSql, new RegExp(`\\b${field}\\b`));
  }
  for (const privateField of ['customer_phone', 'customer_name', 'service_fee', 'staff_expense', 'notes', 'assigned_to', 'delay_reason']) {
    assert.doesNotMatch(functionSql, new RegExp(`\\b${privateField}\\b`, 'i'));
  }
  assert.match(functionSql, /security definer/i);
  assert.match(functionSql, /grant execute on function public\.get_public_clearance_tracking\(uuid\) to anon, authenticated/i);
});
