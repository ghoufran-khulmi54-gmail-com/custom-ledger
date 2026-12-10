-- Partner profit sharing and Ghoufran's personal income/expense ledger.
create table if not exists public.partners (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  share_percent numeric(5, 2) not null,
  constraint partners_fixed_share_check check (
    (name = 'غفران' and share_percent = 52) or
    (name = 'شریک دوم' and share_percent = 42) or
    (name = 'شریک سوم' and share_percent = 6)
  )
);

insert into public.partners (id, name, share_percent)
values
  ('30000000-0000-4000-8000-000000000001', 'غفران', 52),
  ('30000000-0000-4000-8000-000000000002', 'شریک دوم', 42),
  ('30000000-0000-4000-8000-000000000003', 'شریک سوم', 6)
on conflict (name) do update
set share_percent = excluded.share_percent;

create table if not exists public.partner_transactions (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners(id) on delete cascade,
  transaction_type text not null check (transaction_type in ('income', 'expense')),
  amount numeric(14, 2) not null check (amount > 0),
  transaction_date date not null default current_date,
  description text not null default '',
  currency text not null default 'AFN',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint partner_transactions_currency_check check (currency in ('AFN', 'USD'))
);

create index if not exists partner_transactions_partner_date_idx
  on public.partner_transactions (partner_id, transaction_date desc);

alter table public.partners enable row level security;
alter table public.partner_transactions enable row level security;

drop policy if exists "Authorized app users manage partners" on public.partners;
create policy "Authorized app users manage partners"
  on public.partners
  for all
  to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true');

drop policy if exists "Require authorized app metadata" on public.partners;
create policy "Require authorized app metadata"
  on public.partners
  as restrictive
  for all
  to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true');

drop policy if exists "Authorized app users manage partner transactions" on public.partner_transactions;
create policy "Authorized app users manage partner transactions"
  on public.partner_transactions
  for all
  to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true');

drop policy if exists "Require authorized app metadata" on public.partner_transactions;
create policy "Require authorized app metadata"
  on public.partner_transactions
  as restrictive
  for all
  to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true');

grant select, insert, update, delete on public.partners to authenticated;
grant select, insert, update, delete on public.partner_transactions to authenticated;
revoke all on public.partners from anon, public;
revoke all on public.partner_transactions from anon, public;
