-- Optional vehicle links for daily ledger entries.
-- Existing rows are preserved with vehicle_id = NULL; no backfill or deletion.
alter table public.daily_transactions
  add column if not exists vehicle_id uuid
  references public.truck_commissions(id)
  on delete set null;

create index if not exists daily_transactions_vehicle_idx
  on public.daily_transactions (vehicle_id)
  where vehicle_id is not null;
