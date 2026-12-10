\set ON_ERROR_STOP on
-- Synthetic local database ONLY. Never run this fixture on the user's Supabase.
do $$ begin
  if current_database() <> 'gomrok_driver_phone_test' then
    raise exception 'This fixture is restricted to the disposable local test database';
  end if;
end $$;

create table public.truck_commissions (
  id integer primary key,
  plate text not null,
  truck_commission numeric not null
);
alter table public.truck_commissions enable row level security;
create policy fixture_vehicle_policy on public.truck_commissions for select using (true);
insert into public.truck_commissions (id, plate, truck_commission)
  values (1, 'fixture-plate', 1250);

\ir ../migrations/driver-phone.sql

do $$ begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'truck_commissions'
      and column_name = 'driver_phone' and data_type = 'text' and is_nullable = 'YES'
  ) then
    raise exception 'The new phone column must be nullable text';
  end if;
  if not exists (
    select 1 from public.truck_commissions
    where id = 1 and plate = 'fixture-plate' and truck_commission = 1250
      and driver_phone is null
  ) then
    raise exception 'Migration must preserve existing vehicle data';
  end if;
  if not (select relrowsecurity from pg_catalog.pg_class
          where oid = 'public.truck_commissions'::regclass)
    or not exists (select 1 from pg_catalog.pg_policies
                   where schemaname = 'public' and tablename = 'truck_commissions'
                     and policyname = 'fixture_vehicle_policy') then
    raise exception 'Migration must preserve row-level security and policies';
  end if;
end $$;

update public.truck_commissions set driver_phone = '0700000000' where id = 1;
\ir ../migrations/driver-phone.sql

do $$ begin
  if (select count(*) from public.truck_commissions) <> 1
    or not exists (select 1 from public.truck_commissions
                   where id = 1 and driver_phone = '0700000000') then
    raise exception 'Running the migration again must preserve existing phone data';
  end if;
end $$;
\echo 'Driver phone migration passed: existing rows, security, and safe rerun.'
