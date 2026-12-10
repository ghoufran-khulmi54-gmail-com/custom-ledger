-- Run once in the Supabase SQL Editor after backing up the project.
-- Existing truck_commissions.remittance_number values are preserved and linked
-- to newly created remittance rows. The legacy column is intentionally retained
-- so older exports/clients are not broken during rollout.

create table if not exists public.remittances (
  id uuid primary key default gen_random_uuid(),
  remittance_number text not null unique,
  remittance_date text not null default '',
  sender_name text not null default '',
  receiver_name text not null default '',
  total_amount numeric not null default 0,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.truck_commissions
  add column if not exists remittance_id uuid;

alter table public.truck_commissions
  alter column remittance_number drop not null;

-- Add the current vehicle model while retaining legacy columns for rollback.
-- Backfill once so existing rows preserve their previous financial totals.
alter table public.truck_commissions
  add column if not exists container_number text,
  add column if not exists license_fee numeric,
  add column if not exists driver_balance numeric,
  add column if not exists unloading_expense numeric;

update public.truck_commissions
set container_number = coalesce(container_number, ''),
    license_fee = coalesce(license_fee, permit_fee, 0),
    driver_balance = coalesce(
      driver_balance,
      coalesce(clearance_cost, 0) +
        case when coalesce(driver_hold_included, false) then coalesce(driver_hold, 0) else 0 end
    ),
    unloading_expense = coalesce(unloading_expense, driver_hold, 0);

alter table public.truck_commissions
  alter column container_number set default '',
  alter column container_number set not null,
  alter column license_fee set default 0,
  alter column license_fee set not null,
  alter column driver_balance set default 0,
  alter column driver_balance set not null,
  alter column unloading_expense set default 0,
  alter column unloading_expense set not null;

create index if not exists truck_commissions_remittance_id_idx
  on public.truck_commissions (remittance_id);

insert into public.remittances (
  remittance_number,
  remittance_date,
  total_amount,
  created_at,
  updated_at
)
select
  trim(remittance_number),
  coalesce(max(remittance_date), ''),
  sum(
    coalesce(truck_commission, 0) +
    coalesce(permit_fee, 0) +
    coalesce(clearance_cost, 0) +
    coalesce(loading_cost, 0) +
    case when coalesce(driver_hold_included, false) then coalesce(driver_hold, 0) else 0 end
  ),
  now(),
  now()
from public.truck_commissions
where nullif(trim(remittance_number), '') is not null
group by trim(remittance_number)
on conflict (remittance_number) do nothing;

update public.truck_commissions as truck
set remittance_id = remittance.id
from public.remittances as remittance
where truck.remittance_id is null
  and nullif(trim(truck.remittance_number), '') = remittance.remittance_number;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'truck_commissions_remittance_id_fkey'
      and conrelid = 'public.truck_commissions'::regclass
  ) then
    alter table public.truck_commissions
      add constraint truck_commissions_remittance_id_fkey
      foreign key (remittance_id)
      references public.remittances(id)
      on delete set null;
  end if;
end
$$;

alter table public.remittances enable row level security;
alter table public.truck_commissions enable row level security;

drop policy if exists "Authenticated users can manage remittances" on public.remittances;
drop policy if exists "Authorized staff can delete remittances" on public.remittances;
drop policy if exists "Authorized staff can insert remittances" on public.remittances;
drop policy if exists "Authorized staff can read remittances" on public.remittances;
drop policy if exists "Authorized staff can update remittances" on public.remittances;
drop policy if exists "Authorized app users manage remittances" on public.remittances;
create policy "Authorized app users manage remittances"
  on public.remittances
  for all
  to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true');

-- This restrictive check also blocks any older permissive policy from granting
-- access to a signed-in user who is not approved for this application.
drop policy if exists "Require authorized app metadata" on public.remittances;
create policy "Require authorized app metadata"
  on public.remittances
  as restrictive
  for all
  to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true');

drop policy if exists "Require authorized app metadata" on public.truck_commissions;
create policy "Require authorized app metadata"
  on public.truck_commissions
  as restrictive
  for all
  to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true');

drop policy if exists "Authorized app users manage truck commissions" on public.truck_commissions;
drop policy if exists "Authorized staff can delete commissions" on public.truck_commissions;
drop policy if exists "Authorized staff can insert commissions" on public.truck_commissions;
drop policy if exists "Authorized staff can read commissions" on public.truck_commissions;
drop policy if exists "Authorized staff can update commissions" on public.truck_commissions;
create policy "Authorized app users manage truck commissions"
  on public.truck_commissions
  for all
  to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'authorized') = 'true');

grant select, insert, update, delete on public.remittances to authenticated;
grant select, insert, update, delete on public.truck_commissions to authenticated;
revoke all on public.remittances from anon, public;
revoke all on public.truck_commissions from anon, public;
