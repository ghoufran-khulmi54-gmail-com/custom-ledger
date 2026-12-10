-- Saraf advances and remittance repayments. This ledger is separate from
-- vehicle expenses and from Ghoufran's personal account.
create table if not exists public.saraf_transactions (
  id uuid primary key default gen_random_uuid(),
  transaction_type text not null check (transaction_type in ('advance', 'repayment')),
  amount numeric(14, 2) not null check (amount > 0),
  transaction_date date not null default current_date,
  vehicle_id uuid references public.truck_commissions(id) on delete set null,
  remittance_id uuid references public.remittances(id) on delete set null,
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists saraf_transactions_date_idx
  on public.saraf_transactions (transaction_date desc);
create index if not exists saraf_transactions_vehicle_idx
  on public.saraf_transactions (vehicle_id);
create index if not exists saraf_transactions_remittance_idx
  on public.saraf_transactions (remittance_id);

alter table public.saraf_transactions enable row level security;

drop policy if exists "Authorized app users manage saraf transactions" on public.saraf_transactions;
create policy "Authorized app users manage saraf transactions"
  on public.saraf_transactions
  for all
  to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'authorized') = 'true')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'authorized') = 'true');

drop policy if exists "Require authorized app metadata" on public.saraf_transactions;
create policy "Require authorized app metadata"
  on public.saraf_transactions
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'authorized') = 'true')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'authorized') = 'true');

grant select, insert, update, delete on public.saraf_transactions to authenticated;
revoke all on public.saraf_transactions from anon, public;
