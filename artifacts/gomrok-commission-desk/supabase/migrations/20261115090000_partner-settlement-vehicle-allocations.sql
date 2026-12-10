-- OWNER-RUN migration. Back up Supabase before applying.
-- Allows one existing partner payout row to be attributed to multiple vehicles
-- without splitting it into additional financial transactions.
begin;

alter table public.daily_transactions
  add column if not exists vehicle_allocations jsonb;

comment on column public.daily_transactions.vehicle_allocations is
  'Optional per-vehicle amounts for a single partner settlement row; allocation amounts must sum to amount.';

create or replace function public.gomrok_validate_partner_settlement_allocations()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  allocation_count bigint;
  distinct_vehicle_count bigint;
  allocated_total numeric;
begin
  if new.vehicle_allocations is null then return new; end if;
  if new.transaction_type <> 'partner_settlement'
    or new.vehicle_id is not null
    or jsonb_typeof(new.vehicle_allocations) <> 'array'
    or jsonb_array_length(new.vehicle_allocations) < 2 then
    raise exception 'Vehicle allocations require a multi-vehicle partner settlement';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(new.vehicle_allocations) as item(allocation)
    where jsonb_typeof(item.allocation) <> 'object'
      or jsonb_typeof(item.allocation->'vehicle_id') <> 'string'
      or jsonb_typeof(item.allocation->'amount') <> 'number'
      or (item.allocation->>'amount')::numeric <= 0
      or (item.allocation->>'vehicle_id') !~
        '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$'
  ) then
    raise exception 'Vehicle allocation entries are invalid';
  end if;

  select count(*), count(distinct item.allocation->>'vehicle_id'),
    coalesce(sum((item.allocation->>'amount')::numeric), 0)
  into allocation_count, distinct_vehicle_count, allocated_total
  from jsonb_array_elements(new.vehicle_allocations) as item(allocation);

  if allocation_count <> distinct_vehicle_count or allocated_total <> new.amount then
    raise exception 'Vehicle allocation amounts must be unique and equal the payout total';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(new.vehicle_allocations) as item(allocation)
    where not exists (
      select 1 from public.truck_commissions vehicle
      where vehicle.id::text = item.allocation->>'vehicle_id'
    )
  ) then
    raise exception 'Vehicle allocation references a missing vehicle';
  end if;
  return new;
end;
$$;

drop trigger if exists gomrok_validate_partner_settlement_allocations on public.daily_transactions;
create trigger gomrok_validate_partner_settlement_allocations
  before insert or update on public.daily_transactions
  for each row execute function public.gomrok_validate_partner_settlement_allocations();

revoke all on function public.gomrok_validate_partner_settlement_allocations() from public, anon, authenticated;

commit;
