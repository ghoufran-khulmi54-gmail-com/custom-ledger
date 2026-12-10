-- OWNER-RUN migration. Take and verify a complete backup before applying.
-- PREPARED ONLY: this file has not been run on the Supabase project.
-- Additive access-control change only; it does not alter or delete table rows.
-- Run after customer-accounts-access-audit.sql, which defines gomrok_role().
begin;

do $$
declare
  table_name text;
  write_rule text;
begin
  if to_regprocedure('public.gomrok_role()') is null then
    raise exception 'public.gomrok_role() is required before legacy table restrictions can be applied';
  end if;

  foreach table_name in array array[
    'border_unit_transactions',
    'daily_expenses',
    'partner_settlements'
  ] loop
    if to_regclass(format('public.%I', table_name)) is null then
      raise exception 'Required legacy table public.% is missing', table_name;
    end if;

    execute format('alter table public.%I enable row level security', table_name);

    execute format('drop policy if exists gomrok_legacy_role_read on public.%I', table_name);
    execute format(
      'create policy gomrok_legacy_role_read on public.%I as restrictive for select to authenticated using ((select public.gomrok_role()) in (''admin'',''staff''))',
      table_name
    );

    write_rule := '(select public.gomrok_role()) in (''admin'',''staff'')';
    if table_name = 'partner_settlements' then
      write_rule := '(select public.gomrok_role()) = ''admin''';
    end if;

    execute format('drop policy if exists gomrok_legacy_role_insert on public.%I', table_name);
    execute format(
      'create policy gomrok_legacy_role_insert on public.%I as restrictive for insert to authenticated with check (%s)',
      table_name, write_rule
    );

    execute format('drop policy if exists gomrok_legacy_role_update on public.%I', table_name);
    execute format(
      'create policy gomrok_legacy_role_update on public.%I as restrictive for update to authenticated using (%s) with check (%s)',
      table_name, write_rule, write_rule
    );

    execute format('drop policy if exists gomrok_legacy_role_delete on public.%I', table_name);
    execute format(
      'create policy gomrok_legacy_role_delete on public.%I as restrictive for delete to authenticated using ((select public.gomrok_role()) = ''admin'')',
      table_name
    );
  end loop;
end $$;

commit;
