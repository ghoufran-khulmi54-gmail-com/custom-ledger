\set ON_ERROR_STOP on
-- Synthetic local database ONLY. Never run this fixture on the user's Supabase.
do $$ begin
  if current_database() <> 'gomrok_accounting_test' then
    raise exception 'This fixture is restricted to the disposable local test database';
  end if;
end $$;
create role authenticated nologin;
create role anon nologin;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt()->>'sub','')::uuid
$$;
grant usage on schema public, auth to authenticated;
create table public.remittances (
  id uuid primary key, remittance_number text unique, remittance_date text,
  sender_name text default '', receiver_name text default '', total_amount numeric default 0,
  notes text default '', created_at timestamptz default now(), updated_at timestamptz default now()
);
create table public.truck_commissions (
  id uuid primary key, remittance_id uuid references public.remittances(id) on delete set null,
  truck_commission numeric default 0, license_fee numeric default 0, driver_balance numeric default 0,
  loading_cost numeric default 0, border_expense numeric default 0,
  staff_expense numeric default 0, unloading_expense numeric default 0
);
alter table public.truck_commissions enable row level security;
alter table public.remittances enable row level security;
create policy fixture_authorized on public.truck_commissions for all to authenticated
  using ((auth.jwt()->'app_metadata'->>'authorized')='true') with check ((auth.jwt()->'app_metadata'->>'authorized')='true');
create policy fixture_authorized on public.remittances for all to authenticated
  using ((auth.jwt()->'app_metadata'->>'authorized')='true') with check ((auth.jwt()->'app_metadata'->>'authorized')='true');
grant select, insert, update, delete on public.truck_commissions, public.remittances to authenticated;
\ir ../migrations/partners.sql
\ir ../migrations/saraf.sql
\ir ../migrations/daily-transactions.sql
\ir ../migrations/customer-accounts-access-audit.sql
\ir ../migrations/20261102123000_sync_revision_conflicts.sql
\ir ../migrations/20261104160000_vehicle_settlement_receipts_and_sources.sql
-- Emulate an older live schema where payout-group and vehicle-allocation
-- migrations have not yet been applied.
alter table public.daily_transactions
  drop constraint daily_transactions_payout_group_check;
alter table public.daily_transactions
  drop column payout_group_id;

-- Prepare legacy table fixtures so the role restriction migration is exercised
-- only against this disposable local database.
create table public.border_unit_transactions (id uuid primary key, note text not null default '');
create table public.daily_expenses (id uuid primary key, note text not null default '');
create table public.partner_settlements (id uuid primary key, note text not null default '');
do $$
declare table_name text;
begin
  foreach table_name in array array[
    'border_unit_transactions', 'daily_expenses', 'partner_settlements'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format(
      'create policy fixture_authorized on public.%I for all to authenticated using ((auth.jwt()->''app_metadata''->>''authorized'') = ''true'') with check ((auth.jwt()->''app_metadata''->>''authorized'') = ''true'')',
      table_name
    );
    execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
  end loop;
end $$;
insert into public.border_unit_transactions(id, note)
  values ('10000000-0000-4000-8000-000000000020', 'preserve border row');
insert into public.daily_expenses(id, note)
  values ('10000000-0000-4000-8000-000000000021', 'preserve daily expense');
insert into public.partner_settlements(id, note)
  values ('10000000-0000-4000-8000-000000000022', 'preserve partner settlement');
\ir ../migrations/20261104180000_legacy_table_role_restrictions.sql
do $$
begin
  if (select count(*) from public.border_unit_transactions) <> 1
    or (select count(*) from public.daily_expenses) <> 1
    or (select count(*) from public.partner_settlements) <> 1 then
    raise exception 'Legacy access migration must preserve existing rows';
  end if;
  if (select count(*) from pg_policies
       where schemaname = 'public'
         and tablename in ('border_unit_transactions', 'daily_expenses', 'partner_settlements')
         and policyname like 'gomrok_legacy_role_%'
         and permissive = 'RESTRICTIVE') <> 12 then
    raise exception 'Expected four restrictive role policies per legacy table';
  end if;
end $$;

-- Exercise the currency migration from the pre-currency schema while preserving
-- an existing synthetic transaction. This destructive column drop is test-only.
insert into public.partner_transactions (
  id, partner_id, transaction_type, amount, transaction_date, description
) values (
  '10000000-0000-4000-8000-000000000005',
  '30000000-0000-4000-8000-000000000001',
  'income', 1, current_date, 'pre-currency fixture'
);
alter table public.partner_transactions
  drop constraint if exists partner_transactions_currency_check;
alter table public.partner_transactions
  drop column if exists currency;
\ir ../migrations/20261104170000_partner_transaction_currency.sql
do $$
begin
  if not exists (
    select 1
      from public.partner_transactions
     where id = '10000000-0000-4000-8000-000000000005'
       and currency = 'AFN'
  ) then
    raise exception 'Currency migration must preserve old rows as AFN';
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.partner_transactions'::regclass
       and conname = 'partner_transactions_currency_check'
  ) then
    raise exception 'Currency constraint was not installed';
  end if;
end $$;

do $$
declare
  v_table_name text;
  v_column_default text;
begin
  foreach v_table_name in array array[
    'truck_commissions', 'remittances', 'customer_invoices',
    'daily_transactions', 'partner_transactions', 'saraf_transactions'
  ] loop
    select c.column_default
      into v_column_default
      from information_schema.columns c
     where c.table_schema = 'public'
       and c.table_name = v_table_name
       and c.column_name = 'sync_revision';
    if v_column_default is null or v_column_default not like '%1%' then
      raise exception 'Missing sync_revision default on %', v_table_name;
    end if;
  end loop;
end $$;

insert into public.remittances(id,remittance_number) values ('10000000-0000-4000-8000-000000000001','TEST-R');
insert into public.truck_commissions(id,remittance_id,truck_commission)
  values ('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001',1000);
insert into public.daily_transactions(
  id, transaction_type, category, partner_id, amount, sync_revision
) values (
  '10000000-0000-4000-8000-000000000040',
  'partner_settlement',
  'partner_settlement',
  '30000000-0000-4000-8000-000000000001',
  100,
  1
);
\ir ../migrations/20261115090000_partner-settlement-vehicle-allocations.sql
\ir ../migrations/20261115120000_partner-payout-groups.sql
do $$
begin
  if not exists (
    select 1 from public.daily_transactions
     where id = '10000000-0000-4000-8000-000000000040'
       and transaction_type = 'partner_settlement'
       and amount = 100
       and payout_group_id = id
       and sync_revision = 2
  ) then
    raise exception 'Payout-group migration must preserve the payout and advance its revision';
  end if;
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'daily_transactions'
       and column_name = 'vehicle_allocations'
  ) then
    raise exception 'Vehicle-allocation migration did not add its column';
  end if;
end $$;
do $$
declare
  affected integer;
begin
  update public.truck_commissions
     set sync_revision = sync_revision + 1
   where id = '10000000-0000-4000-8000-000000000002'
     and sync_revision = 1;
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'Expected compare-and-set update to change one row'; end if;

  update public.truck_commissions
     set sync_revision = sync_revision + 1
   where id = '10000000-0000-4000-8000-000000000002'
     and sync_revision = 1;
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Stale compare-and-set must not update a row'; end if;

  begin
    update public.truck_commissions
       set truck_commission = 9000
     where id = '10000000-0000-4000-8000-000000000002';
    raise exception 'Expected unversioned update rejection';
  exception when serialization_failure then null;
  end;
end $$;

set role authenticated;
set request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000099","app_metadata":{"authorized":true,"role":"admin"}}';
insert into public.customer_invoices(id,invoice_number,customer_name,amount,invoice_date)
  values ('10000000-0000-4000-8000-000000000003','TEST-INV','Fixture customer',500,current_date);
insert into public.daily_transactions(id,transaction_type,category,customer_invoice_id,amount)
  values ('10000000-0000-4000-8000-000000000004','customer_payment','customer_payment','10000000-0000-4000-8000-000000000003',200);
insert into public.daily_transactions(id,transaction_type,category,partner_id,amount)
  values ('10000000-0000-4000-8000-000000000005','partner_settlement','partner_settlement','30000000-0000-4000-8000-000000000001',100);
do $$ begin
  begin
    insert into public.daily_transactions(transaction_type,category,customer_invoice_id,amount)
      values ('customer_payment','customer_payment','10000000-0000-4000-8000-000000000003',301);
    raise exception 'Expected overpayment rejection';
  exception when raise_exception then
    if sqlerrm not like 'Customer payment exceeds%' then raise; end if;
  end;
  begin
    update public.customer_invoices set amount=199 where invoice_number='TEST-INV';
    raise exception 'Expected invoice reduction rejection';
  exception when raise_exception then
    if sqlerrm not like 'Invoice amount is below%' then raise; end if;
  end;
  begin
    insert into public.daily_transactions(transaction_type,category,partner_id,amount)
      values ('partner_settlement','partner_settlement','30000000-0000-4000-8000-000000000001',421);
    raise exception 'Expected partner overpayment rejection';
  exception when raise_exception then
    if sqlerrm not like 'Partner payout exceeds%' then raise; end if;
  end;
  begin
    delete from public.customer_invoices where invoice_number='TEST-INV';
    raise exception 'Expected paid invoice deletion rejection';
  exception when foreign_key_violation then null;
  end;
end $$;

set request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000098","app_metadata":{"authorized":true,"role":"staff"}}';
insert into public.daily_transactions(transaction_type,category,amount) values ('expense','border_consumption',30);
do $$
declare affected integer;
begin
  delete from public.daily_transactions where id='10000000-0000-4000-8000-000000000004';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Staff delete must affect no rows'; end if;
  update public.daily_transactions set transaction_type='income', category='daily_income', partner_id=null
    where id='10000000-0000-4000-8000-000000000005';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Staff cannot reclassify a settlement'; end if;
  begin
    insert into public.daily_transactions(transaction_type,category,partner_id,amount)
      values ('partner_settlement','partner_settlement','30000000-0000-4000-8000-000000000001',1);
    raise exception 'Staff payout must fail';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.audit_events(action,table_name,record_id) values ('INSERT','fake','fake');
    raise exception 'Client audit insertion must fail';
  exception when insufficient_privilege then null;
  end;
  if not exists(select 1 from public.audit_events where actor_id='10000000-0000-4000-8000-000000000098'
    and table_name='daily_transactions' and action='INSERT') then
    raise exception 'Server audit must contain the verified staff actor';
  end if;
end $$;
set request.jwt.claims = '{"app_metadata":{"authorized":true,"role":"unknown"}}';
do $$ begin
  if exists(select 1 from public.customer_invoices) then raise exception 'Unknown roles must not read data'; end if;
end $$;
set request.jwt.claims = '{"app_metadata":{"authorized":false,"role":"admin"}}';
do $$ begin
  if exists(select 1 from public.customer_invoices) then raise exception 'Unauthorized account must not read data'; end if;
end $$;
set request.jwt.claims = '{"app_metadata":{"authorized":true}}';
do $$ begin
  if public.gomrok_role() <> 'admin' then raise exception 'Legacy owner compatibility failed'; end if;
end $$;
reset role;
set role authenticated;
set request.jwt.claims = '{"app_metadata":{"authorized":true,"role":"staff"}}';
do $$
declare affected integer;
begin
  if (select count(*) from public.daily_expenses) <> 1 then
    raise exception 'Staff should read legacy daily expenses';
  end if;
  insert into public.daily_expenses(id, note)
    values ('10000000-0000-4000-8000-000000000023', 'staff addition');
  delete from public.daily_expenses where id = '10000000-0000-4000-8000-000000000021';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Staff must not delete legacy expenses'; end if;
  begin
    insert into public.partner_settlements(id, note)
      values ('10000000-0000-4000-8000-000000000024', 'staff payout');
    raise exception 'Staff must not create partner settlements';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
set role authenticated;
set request.jwt.claims = '{"app_metadata":{"authorized":true,"role":"admin"}}';
insert into public.partner_settlements(id, note)
  values ('10000000-0000-4000-8000-000000000025', 'admin payout');
reset role;
insert into public.remittances(id,remittance_number,total_amount)
  values ('10000000-0000-4000-8000-000000000006','TEST-SETTLEMENT-R',1000);
insert into public.saraf_transactions(id,transaction_type,amount,transaction_date,remittance_id,description)
  values ('10000000-0000-4000-8000-000000000007','advance',300,current_date,null,'Fixture advance');
insert into public.saraf_transactions(id,transaction_type,amount,transaction_date,remittance_id,description)
  values ('10000000-0000-4000-8000-000000000008','repayment',300,current_date,
    '10000000-0000-4000-8000-000000000006','Fixture remittance deduction');
insert into public.remittance_receipts(id,remittance_id,amount,transaction_date,description)
  values ('10000000-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000000006',
    700,current_date,'Fixture actual receipt');
do $$
begin
  if not (select rowsecurity from pg_tables where schemaname='public' and tablename='remittance_receipts') then
    raise exception 'Remittance receipts must have RLS enabled';
  end if;
  if (select count(*) from pg_policies where schemaname='public' and tablename='remittance_receipts') < 5 then
    raise exception 'Remittance receipts must have role-scoped policies';
  end if;
  begin
    insert into public.remittance_receipts(remittance_id,amount,transaction_date)
      values ('10000000-0000-4000-8000-000000000006',1,current_date);
    raise exception 'Expected over-settlement rejection';
  exception when raise_exception then
    if sqlerrm not like 'Saraf deductions plus recorded receipts exceed%' then raise; end if;
  end;
  begin
    update public.remittances set total_amount=999
      where id='10000000-0000-4000-8000-000000000006';
    raise exception 'Expected remittance reduction rejection';
  exception when raise_exception then
    if sqlerrm not like 'Saraf deductions plus recorded receipts exceed%' then raise; end if;
  end;
end $$;
-- Confirm the owner-run migration is safe to run again on existing rows.
\ir ../migrations/customer-accounts-access-audit.sql
\ir ../migrations/20261102123000_sync_revision_conflicts.sql
\ir ../migrations/20261104160000_vehicle_settlement_receipts_and_sources.sql
delete from public.remittances where id = '10000000-0000-4000-8000-000000000001';
do $$ begin
  if not exists (
    select 1 from public.truck_commissions
     where id = '10000000-0000-4000-8000-000000000002'
       and remittance_id is null
       and sync_revision = 3
  ) then
    raise exception 'Referential unlink must preserve and advance the child revision';
  end if;
end $$;
\echo 'Local SQL checks passed: balances, roles, audit immutability, and vehicle settlement safeguards.'
