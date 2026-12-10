-- OWNER-RUN migration. Take and verify a fresh Supabase backup before applying.
-- Adds a restricted, shared clearance-tracking table linked to existing vehicles.
-- Existing accounting rows and Replit tracking data are not rewritten or deleted.
begin;

create table if not exists public.clearance_tracking_cases (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid references public.truck_commissions(id) on delete set null,
  vehicle_plate text not null,
  container_number text,
  status text not null default 'at_customs'
    check (status in ('waiting_documents', 'in_progress', 'at_customs', 'action_required', 'cleared')),
  delay_reason text,
  missing_documents text not null default '',
  next_action text,
  assigned_to text,
  target_date text,
  tracking_code uuid not null unique default gen_random_uuid(),
  archived boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sync_revision bigint not null default 1
);

create unique index if not exists clearance_tracking_cases_vehicle_id_uidx
  on public.clearance_tracking_cases (vehicle_id)
  where vehicle_id is not null;

create index if not exists clearance_tracking_cases_updated_at_idx
  on public.clearance_tracking_cases (updated_at desc);

create table if not exists public.clearance_tracking_activity (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.clearance_tracking_cases(id) on delete restrict,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('created', 'status_changed', 'details_updated')),
  status_before text,
  status_after text,
  changed_fields text[] not null default '{}',
  occurred_at timestamptz not null default now()
);

create index if not exists clearance_tracking_activity_case_time_idx
  on public.clearance_tracking_activity (case_id, occurred_at desc);

alter table public.clearance_tracking_cases enable row level security;
alter table public.clearance_tracking_activity enable row level security;

revoke all on table public.clearance_tracking_cases from anon, public;
revoke all on table public.clearance_tracking_activity from anon, public;
grant select, insert, update on table public.clearance_tracking_cases to authenticated;
grant select on table public.clearance_tracking_activity to authenticated;

drop policy if exists clearance_tracking_cases_read_authorized on public.clearance_tracking_cases;
create policy clearance_tracking_cases_read_authorized
  on public.clearance_tracking_cases
  for select to authenticated
  using ((select ((auth.jwt() -> 'app_metadata') ->> 'authorized')) = 'true');

drop policy if exists clearance_tracking_cases_insert_authorized on public.clearance_tracking_cases;
create policy clearance_tracking_cases_insert_authorized
  on public.clearance_tracking_cases
  for insert to authenticated
  with check ((select ((auth.jwt() -> 'app_metadata') ->> 'authorized')) = 'true');

drop policy if exists clearance_tracking_cases_update_authorized on public.clearance_tracking_cases;
create policy clearance_tracking_cases_update_authorized
  on public.clearance_tracking_cases
  for update to authenticated
  using ((select ((auth.jwt() -> 'app_metadata') ->> 'authorized')) = 'true')
  with check ((select ((auth.jwt() -> 'app_metadata') ->> 'authorized')) = 'true');

drop policy if exists clearance_tracking_activity_read_authorized on public.clearance_tracking_activity;
create policy clearance_tracking_activity_read_authorized
  on public.clearance_tracking_activity
  for select to authenticated
  using ((select ((auth.jwt() -> 'app_metadata') ->> 'authorized')) = 'true');

create or replace function public.archive_detached_clearance_case()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.vehicle_id is not null and new.vehicle_id is null then
    new.archived := true;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists clearance_tracking_archive_detached on public.clearance_tracking_cases;
create trigger clearance_tracking_archive_detached
  before update on public.clearance_tracking_cases
  for each row execute function public.archive_detached_clearance_case();

drop trigger if exists gomrok_sync_revision_guard on public.clearance_tracking_cases;
create trigger gomrok_sync_revision_guard
  before update on public.clearance_tracking_cases
  for each row execute function public.gomrok_sync_revision_guard();

create or replace function public.log_clearance_tracking_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed text[] := '{}';
  event_action text;
begin
  if tg_op = 'INSERT' then
    insert into public.clearance_tracking_activity (
      case_id, actor_id, action, status_after, changed_fields
    ) values (
      new.id, auth.uid(), 'created', new.status,
      array['status', 'missing_documents', 'next_action', 'target_date']
    );
    return new;
  end if;

  if new.status is distinct from old.status then changed := array_append(changed, 'status'); end if;
  if new.delay_reason is distinct from old.delay_reason then changed := array_append(changed, 'delay_reason'); end if;
  if new.missing_documents is distinct from old.missing_documents then changed := array_append(changed, 'missing_documents'); end if;
  if new.next_action is distinct from old.next_action then changed := array_append(changed, 'next_action'); end if;
  if new.assigned_to is distinct from old.assigned_to then changed := array_append(changed, 'assigned_to'); end if;
  if new.target_date is distinct from old.target_date then changed := array_append(changed, 'target_date'); end if;
  if new.vehicle_plate is distinct from old.vehicle_plate then changed := array_append(changed, 'vehicle_plate'); end if;
  if new.container_number is distinct from old.container_number then changed := array_append(changed, 'container_number'); end if;
  if new.archived is distinct from old.archived then changed := array_append(changed, 'archived'); end if;

  if cardinality(changed) > 0 then
    event_action := case when new.status is distinct from old.status then 'status_changed' else 'details_updated' end;
    insert into public.clearance_tracking_activity (
      case_id, actor_id, action, status_before, status_after, changed_fields
    ) values (
      new.id, auth.uid(), event_action, old.status, new.status, changed
    );
  end if;
  return new;
end;
$$;

drop trigger if exists clearance_tracking_activity_log on public.clearance_tracking_cases;
create trigger clearance_tracking_activity_log
  after insert or update on public.clearance_tracking_cases
  for each row execute function public.log_clearance_tracking_activity();

create or replace function public.get_public_clearance_tracking(p_tracking_code uuid)
returns table (
  vehicle_plate text,
  container_number text,
  status text,
  missing_documents text,
  next_action text,
  last_updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.vehicle_plate,
    c.container_number,
    c.status,
    c.missing_documents,
    c.next_action,
    c.updated_at
  from public.clearance_tracking_cases as c
  where c.tracking_code = p_tracking_code
    and c.archived = false
  limit 1
$$;

revoke all on function public.get_public_clearance_tracking(uuid) from public;
grant execute on function public.get_public_clearance_tracking(uuid) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
