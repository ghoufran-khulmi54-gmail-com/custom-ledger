-- OWNER-RUN migration. Make a complete backup before applying.
-- Run only after customer-accounts-access-audit.sql and ?20261102123000_sync_revision_conflicts.sql.
-- Additive only: existing transactions remain unchanged and no historical receipts are inferred.
begin;

alter table public.daily_transactions
  add column if not exists payment_source text;

alter table public.daily_transactions
  drop constraint if exists daily_transactions_payment_source_check;
alter table public.daily_transactions
  add constraint daily_transactions_payment_source_check
  check (payment_source is null or payment_source in ('company_cash','remittance_cash','saraf_deduction'));

create table if not exists public.remittance_receipts (
  id uuid primary key default gen_random_uuid(),
  remittance_id uuid not null references public.remittances(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  transaction_date date not null,
  description text not null default '',
  sync_revision bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists remittance_receipts_remittance_date_idx
  on public.remittance_receipts (remittance_id, transaction_date, id);

alter table public.remittance_receipts enable row level security;
drop policy if exists "Authorized app users manage remittance receipts" on public.remittance_receipts;
create policy "Authorized app users manage remittance receipts" on public.remittance_receipts
  for all to authenticated
  using ((select public.gomrok_role()) in ('admin','staff'))
  with check ((select public.gomrok_role()) in ('admin','staff'));
drop policy if exists gomrok_role_read on public.remittance_receipts;
create policy gomrok_role_read on public.remittance_receipts as restrictive
  for select to authenticated using ((select public.gomrok_role()) in ('admin','staff'));
drop policy if exists gomrok_role_insert on public.remittance_receipts;
create policy gomrok_role_insert on public.remittance_receipts as restrictive
  for insert to authenticated with check ((select public.gomrok_role()) in ('admin','staff'));
drop policy if exists gomrok_role_update on public.remittance_receipts;
create policy gomrok_role_update on public.remittance_receipts as restrictive
  for update to authenticated
  using ((select public.gomrok_role()) in ('admin','staff'))
  with check ((select public.gomrok_role()) in ('admin','staff'));
drop policy if exists gomrok_role_delete on public.remittance_receipts;
create policy gomrok_role_delete on public.remittance_receipts as restrictive
  for delete to authenticated using ((select public.gomrok_role()) = 'admin');
grant select, insert, update, delete on public.remittance_receipts to authenticated;
revoke all on public.remittance_receipts from public, anon;

drop trigger if exists gomrok_sync_revision_guard on public.remittance_receipts;
create trigger gomrok_sync_revision_guard
  before update on public.remittance_receipts
  for each row execute function public.gomrok_sync_revision_guard();

drop trigger if exists gomrok_audit_changes on public.remittance_receipts;
create trigger gomrok_audit_changes
  after insert or update or delete on public.remittance_receipts
  for each row execute function public.gomrok_audit_change();

-- Serialize receipts and Saraf deductions through the shared remittance row so
-- two devices cannot receive or deduct more than the remittance total.
create or replace function public.gomrok_check_remittance_settlement_total()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  target_remittance_id uuid;
  gross numeric;
  receipts_total numeric;
  saraf_total numeric;
begin
  if tg_op = 'DELETE' then
    return old;
  end if;

  if tg_table_name = 'remittances' then
    target_remittance_id := new.id;
    gross := new.total_amount;
  elsif tg_table_name = 'remittance_receipts' then
    if tg_op = 'UPDATE' and (new.id <> old.id or new.remittance_id <> old.remittance_id) then
      raise exception 'Receipt ID and remittance cannot change';
    end if;
    target_remittance_id := new.remittance_id;
  elsif new.transaction_type = 'repayment' and new.remittance_id is not null then
    target_remittance_id := new.remittance_id;
  else
    return new;
  end if;

  if tg_table_name <> 'remittances' then
    select total_amount into gross
      from public.remittances where id = target_remittance_id for update;
  end if;
  if gross is null then
    raise exception 'Remittance not found';
  end if;

  select coalesce(sum(amount), 0) into receipts_total
    from public.remittance_receipts
    where remittance_id = target_remittance_id
      and (tg_table_name <> 'remittance_receipts' or id <> new.id);

  select coalesce(sum(amount), 0) into saraf_total
    from public.saraf_transactions
    where remittance_id = target_remittance_id
      and transaction_type = 'repayment'
      and (tg_table_name <> 'saraf_transactions' or id <> new.id);

  if tg_table_name = 'remittance_receipts' then
    receipts_total := receipts_total + new.amount;
  elsif tg_table_name = 'saraf_transactions' then
    saraf_total := saraf_total + new.amount;
  end if;

  if receipts_total + saraf_total > gross + 0.005 then
    raise exception 'Saraf deductions plus recorded receipts exceed remittance amount';
  end if;
  return new;
end
$$;

revoke all on function public.gomrok_check_remittance_settlement_total() from public, anon, authenticated;
drop trigger if exists gomrok_remittance_receipt_limit on public.remittance_receipts;
create trigger gomrok_remittance_receipt_limit
  before insert or update on public.remittance_receipts
  for each row execute function public.gomrok_check_remittance_settlement_total();
drop trigger if exists gomrok_saraf_remittance_receipt_limit on public.saraf_transactions;
create trigger gomrok_saraf_remittance_receipt_limit
  before insert or update on public.saraf_transactions
  for each row execute function public.gomrok_check_remittance_settlement_total();
drop trigger if exists gomrok_remittance_total_settlement_limit on public.remittances;
create trigger gomrok_remittance_total_settlement_limit
  before update of total_amount on public.remittances
  for each row execute function public.gomrok_check_remittance_settlement_total();

commit;
