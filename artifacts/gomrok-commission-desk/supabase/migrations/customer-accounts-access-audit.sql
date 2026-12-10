-- OWNER-RUN migration. Back up Supabase before applying in its SQL Editor.
-- Order: remittances -> partners -> saraf -> daily-transactions -> this file.
-- This migration is NOT applied automatically by the browser or by deployment.
begin;

create table if not exists public.customer_invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null check (length(trim(invoice_number)) between 1 and 80),
  customer_name text not null check (length(trim(customer_name)) between 1 and 160),
  vehicle_id uuid references public.truck_commissions(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  invoice_date date not null,
  due_date date check (due_date is null or due_date >= invoice_date),
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists customer_invoices_number_unique
  on public.customer_invoices (lower(trim(invoice_number)));
create index if not exists customer_invoices_vehicle_idx on public.customer_invoices (vehicle_id);

alter table public.daily_transactions
  add column if not exists customer_invoice_id uuid references public.customer_invoices(id) on delete restrict;
alter table public.daily_transactions drop constraint if exists daily_transactions_transaction_type_check;
alter table public.daily_transactions drop constraint if exists daily_transactions_category_check;
alter table public.daily_transactions drop constraint if exists daily_transactions_type_category_check;
alter table public.daily_transactions add constraint daily_transactions_transaction_type_check
  check (transaction_type in ('income','expense','partner_settlement','customer_payment'));
alter table public.daily_transactions add constraint daily_transactions_category_check
  check (category in ('daily_income','border_consumption','other_expense','partner_settlement','customer_payment'));
alter table public.daily_transactions add constraint daily_transactions_type_category_check check (
  (transaction_type='income' and category='daily_income' and partner_id is null and customer_invoice_id is null)
  or (transaction_type='expense' and category in ('border_consumption','other_expense') and partner_id is null and customer_invoice_id is null)
  or (transaction_type='partner_settlement' and category='partner_settlement' and partner_id is not null and customer_invoice_id is null)
  or (transaction_type='customer_payment' and category='customer_payment' and partner_id is null and customer_invoice_id is not null)
);
create index if not exists daily_transactions_invoice_idx on public.daily_transactions (customer_invoice_id);

-- Backward-compatible transition: an existing authorized account with NO role
-- remains admin. Set explicit app_metadata.role on ALL accounts before handing
-- access to staff. Unknown nonempty roles have no access. Never use user_metadata.
create or replace function public.gomrok_role()
returns text language sql stable set search_path = pg_catalog, public
as $$
  select case when (auth.jwt()->'app_metadata'->>'authorized') = 'true'
    then coalesce(nullif(auth.jwt()->'app_metadata'->>'role',''), 'admin')
    else null end
$$;
revoke all on function public.gomrok_role() from public, anon;
grant execute on function public.gomrok_role() to authenticated;

alter table public.customer_invoices enable row level security;
drop policy if exists "Authorized app users manage invoices" on public.customer_invoices;
create policy "Authorized app users manage invoices" on public.customer_invoices
  for all to authenticated
  using ((select public.gomrok_role()) in ('admin','staff'))
  with check ((select public.gomrok_role()) in ('admin','staff'));
grant select, insert, update, delete on public.customer_invoices to authenticated;
revoke all on public.customer_invoices from public, anon;

-- Restrictive policies cannot be widened by older permissive policies.
do $$
declare
  table_name text;
  write_rule text;
begin
  foreach table_name in array array['truck_commissions','remittances','partners','partner_transactions','saraf_transactions','daily_transactions','customer_invoices'] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('drop policy if exists gomrok_role_read on public.%I', table_name);
    execute format('create policy gomrok_role_read on public.%I as restrictive for select to authenticated using ((select public.gomrok_role()) in (''admin'',''staff''))', table_name);
    write_rule := '(select public.gomrok_role()) in (''admin'',''staff'')';
    if table_name = 'partners' then write_rule := 'false'; end if;
    if table_name = 'daily_transactions' then
      write_rule := '((select public.gomrok_role()) = ''admin'' or ((select public.gomrok_role()) = ''staff'' and transaction_type <> ''partner_settlement''))';
    end if;
    execute format('drop policy if exists gomrok_role_insert on public.%I', table_name);
    execute format('create policy gomrok_role_insert on public.%I as restrictive for insert to authenticated with check (%s)', table_name, write_rule);
    execute format('drop policy if exists gomrok_role_update on public.%I', table_name);
    execute format('create policy gomrok_role_update on public.%I as restrictive for update to authenticated using (%s) with check (%s)', table_name, write_rule, write_rule);
    execute format('drop policy if exists gomrok_role_delete on public.%I', table_name);
    execute format('create policy gomrok_role_delete on public.%I as restrictive for delete to authenticated using (%s)', table_name,
      case when table_name = 'partners' then 'false' else '(select public.gomrok_role()) = ''admin''' end);
  end loop;
end $$;

-- Parent row locks serialize concurrent payments/payouts from different devices.
create or replace function public.gomrok_check_daily_balance()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  invoice_amount numeric;
  already_paid numeric;
  profit numeric;
  share numeric;
begin
  if tg_op = 'UPDATE' and new.id <> old.id then raise exception 'Transaction IDs cannot change'; end if;
  if new.transaction_type = 'customer_payment' then
    select amount into invoice_amount from public.customer_invoices
      where id = new.customer_invoice_id for update;
    if invoice_amount is null then raise exception 'Customer invoice not found'; end if;
    select coalesce(sum(amount),0) into already_paid from public.daily_transactions
      where transaction_type='customer_payment' and customer_invoice_id=new.customer_invoice_id and id<>new.id;
    if already_paid + new.amount > invoice_amount + 0.005 then
      raise exception 'Customer payment exceeds invoice outstanding balance';
    end if;
  elsif new.transaction_type = 'partner_settlement' then
    select share_percent into share from public.partners where id=new.partner_id for update;
    if share is null then raise exception 'Partner not found'; end if;
    select coalesce(sum(
      coalesce(truck_commission,0)+coalesce(license_fee,0)+coalesce(driver_balance,0)+coalesce(loading_cost,0)
      -coalesce(border_expense,0)-coalesce(staff_expense,0)-coalesce(unloading_expense,0)
    ),0) into profit from public.truck_commissions where remittance_id is not null;
    select coalesce(sum(amount),0) into already_paid from public.daily_transactions
      where transaction_type='partner_settlement' and partner_id=new.partner_id and id<>new.id;
    if already_paid + new.amount > greatest(0,profit*share/100) + 0.005 then
      raise exception 'Partner payout exceeds unpaid profit share';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists gomrok_daily_balance on public.daily_transactions;
create trigger gomrok_daily_balance before insert or update on public.daily_transactions
  for each row execute function public.gomrok_check_daily_balance();
revoke all on function public.gomrok_check_daily_balance() from public, anon, authenticated;

create or replace function public.gomrok_check_invoice_amount()
returns trigger language plpgsql set search_path = pg_catalog, public
as $$
declare paid numeric;
begin
  if new.id <> old.id then raise exception 'Invoice IDs cannot change'; end if;
  select coalesce(sum(amount),0) into paid from public.daily_transactions
    where customer_invoice_id=old.id and transaction_type='customer_payment';
  if new.amount + 0.005 < paid then raise exception 'Invoice amount is below recorded payments'; end if;
  return new;
end $$;
drop trigger if exists gomrok_invoice_balance on public.customer_invoices;
create trigger gomrok_invoice_balance before update on public.customer_invoices
  for each row execute function public.gomrok_check_invoice_amount();

-- Browser clients cannot forge, update or delete trusted server audit events.
create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  action text not null check (action in ('INSERT','UPDATE','DELETE')),
  table_name text not null,
  record_id text not null,
  before_data jsonb,
  after_data jsonb,
  occurred_at timestamptz not null default clock_timestamp()
);
create index if not exists audit_events_time_idx on public.audit_events (occurred_at desc);
alter table public.audit_events enable row level security;
drop policy if exists gomrok_audit_read on public.audit_events;
create policy gomrok_audit_read on public.audit_events for select to authenticated
  using ((select public.gomrok_role()) in ('admin','staff'));
revoke all on public.audit_events from public, anon, authenticated;
grant select on public.audit_events to authenticated;

create or replace function public.gomrok_audit_change()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_events (actor_id, action, table_name, record_id, before_data, after_data)
  values (auth.uid(), tg_op, tg_table_name,
    case when tg_op='DELETE' then old.id::text else new.id::text end,
    case when tg_op='INSERT' then null else to_jsonb(old) end,
    case when tg_op='DELETE' then null else to_jsonb(new) end);
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.gomrok_audit_change() from public, anon, authenticated;
do $$
declare table_name text;
begin
  foreach table_name in array array['truck_commissions','remittances','partners','partner_transactions','saraf_transactions','daily_transactions','customer_invoices'] loop
    execute format('drop trigger if exists gomrok_audit_changes on public.%I', table_name);
    execute format('create trigger gomrok_audit_changes after insert or update or delete on public.%I for each row execute function public.gomrok_audit_change()', table_name);
  end loop;
end $$;

commit;
