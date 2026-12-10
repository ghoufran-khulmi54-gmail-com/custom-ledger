-- OWNER-RUN migration. Back up the Supabase project before applying.
-- Adds monotonic versions used by atomic client compare-and-set updates.
-- This migration is additive: it does not remove or rewrite application data.
begin;

alter table public.truck_commissions
  add column if not exists sync_revision bigint not null default 1;

alter table public.remittances
  add column if not exists sync_revision bigint not null default 1;

alter table public.customer_invoices
  add column if not exists sync_revision bigint not null default 1;

alter table public.daily_transactions
  add column if not exists sync_revision bigint not null default 1;

alter table public.partner_transactions
  add column if not exists sync_revision bigint not null default 1;

alter table public.saraf_transactions
  add column if not exists sync_revision bigint not null default 1;

create or replace function public.gomrok_sync_revision_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Referential actions such as ON DELETE SET NULL update linked rows inside
  -- another trigger. Version those updates automatically without blocking the
  -- parent deletion.
  if pg_trigger_depth() > 1 and new.sync_revision = old.sync_revision then
    new.sync_revision := old.sync_revision + 1;
  elsif new.sync_revision is distinct from old.sync_revision + 1 then
    raise exception 'Concurrent edit detected; reload and resolve the conflict'
      using errcode = '40001';
  end if;
  return new;
end;
$$;

drop trigger if exists gomrok_sync_revision_guard on public.truck_commissions;
create trigger gomrok_sync_revision_guard
  before update on public.truck_commissions
  for each row execute function public.gomrok_sync_revision_guard();

drop trigger if exists gomrok_sync_revision_guard on public.remittances;
create trigger gomrok_sync_revision_guard
  before update on public.remittances
  for each row execute function public.gomrok_sync_revision_guard();

drop trigger if exists gomrok_sync_revision_guard on public.customer_invoices;
create trigger gomrok_sync_revision_guard
  before update on public.customer_invoices
  for each row execute function public.gomrok_sync_revision_guard();

drop trigger if exists gomrok_sync_revision_guard on public.daily_transactions;
create trigger gomrok_sync_revision_guard
  before update on public.daily_transactions
  for each row execute function public.gomrok_sync_revision_guard();

drop trigger if exists gomrok_sync_revision_guard on public.partner_transactions;
create trigger gomrok_sync_revision_guard
  before update on public.partner_transactions
  for each row execute function public.gomrok_sync_revision_guard();

drop trigger if exists gomrok_sync_revision_guard on public.saraf_transactions;
create trigger gomrok_sync_revision_guard
  before update on public.saraf_transactions
  for each row execute function public.gomrok_sync_revision_guard();

commit;
