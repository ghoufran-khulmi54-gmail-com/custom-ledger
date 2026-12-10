-- OWNER-RUN migration. Back up Supabase before applying.
-- A partner payout is stored as one ledger row with its per-vehicle allocations.
-- Its stable payout ID keeps the whole real-world payment identifiable as one unit.
begin;

alter table public.daily_transactions
  add column if not exists payout_group_id uuid;

update public.daily_transactions
set payout_group_id = id,
    sync_revision = sync_revision + 1
where transaction_type = 'partner_settlement'
  and payout_group_id is null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'daily_transactions_payout_group_check'
      and conrelid = 'public.daily_transactions'::regclass
  ) then
    alter table public.daily_transactions
      add constraint daily_transactions_payout_group_check check (
        (transaction_type = 'partner_settlement' and payout_group_id is not null)
        or (transaction_type <> 'partner_settlement' and payout_group_id is null)
      );
  end if;
end;
$$;

create unique index if not exists daily_transactions_payout_group_idx
  on public.daily_transactions (payout_group_id)
  where payout_group_id is not null;

create or replace function public.gomrok_set_daily_transaction_payout_group()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.transaction_type = 'partner_settlement' then
    new.payout_group_id := coalesce(new.payout_group_id, new.id);
  else
    new.payout_group_id := null;
  end if;
  return new;
end;
$$;

drop trigger if exists gomrok_set_daily_transaction_payout_group on public.daily_transactions;
create trigger gomrok_set_daily_transaction_payout_group
  before insert or update on public.daily_transactions
  for each row execute function public.gomrok_set_daily_transaction_payout_group();

revoke all on function public.gomrok_set_daily_transaction_payout_group() from public, anon, authenticated;

commit;
