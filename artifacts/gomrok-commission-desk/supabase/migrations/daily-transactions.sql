-- Daily cashbook for income, operating expenses, border spending, and settlements.
-- Only actual expenses linked to a vehicle reduce that vehicle's profit.
create table if not exists public.daily_transactions (
  id uuid primary key default gen_random_uuid(),
  transaction_type text not null check (
    transaction_type in ('income', 'expense', 'partner_settlement')
  ),
  category text not null check (
    category in ('daily_income', 'border_consumption', 'other_expense', 'partner_settlement')
  ),
  partner_id uuid references public.partners(id) on delete restrict,
  payout_group_id uuid,
  funding_remittance_id uuid references public.remittances(id) on delete set null,
  amount numeric(14, 2) not null check (amount > 0),
  transaction_date date not null default current_date,
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint daily_transactions_type_category_check check (
    (transaction_type = 'income' and category = 'daily_income' and partner_id is null)
    or (transaction_type = 'expense' and category in ('border_consumption', 'other_expense') and partner_id is null)
    or (transaction_type = 'partner_settlement' and category = 'partner_settlement' and partner_id is not null)
  ),
  constraint daily_transactions_payout_group_check check (
    (transaction_type = 'partner_settlement' and payout_group_id is not null)
    or (transaction_type <> 'partner_settlement' and payout_group_id is null)
  )
);

create index if not exists daily_transactions_date_idx
  on public.daily_transactions (transaction_date desc);
create index if not exists daily_transactions_partner_idx
  on public.daily_transactions (partner_id)
  where partner_id is not null;
create index if not exists daily_transactions_funding_remittance_idx
  on public.daily_transactions (funding_remittance_id)
  where funding_remittance_id is not null;

alter table public.daily_transactions enable row level security;

drop policy if exists "Authorized app users manage daily transactions" on public.daily_transactions;
create policy "Authorized app users manage daily transactions"
  on public.daily_transactions
  for all
  to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'authorized') = 'true')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'authorized') = 'true');

drop policy if exists "Require authorized app metadata" on public.daily_transactions;
create policy "Require authorized app metadata"
  on public.daily_transactions
  as restrictive
  for all
  to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'authorized') = 'true')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'authorized') = 'true');

grant select, insert, update, delete on public.daily_transactions to authenticated;
revoke all on public.daily_transactions from anon, public;
