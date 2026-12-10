-- OWNER-RUN migration. Create and verify a complete backup before applying.
-- Additive only: existing partner transactions remain in place and receive AFN.
begin;

alter table public.partner_transactions
  add column if not exists currency text not null default 'AFN';

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conrelid = 'public.partner_transactions'::regclass
       and conname = 'partner_transactions_currency_check'
  ) then
    alter table public.partner_transactions
      add constraint partner_transactions_currency_check
      check (currency in ('AFN', 'USD'));
  end if;
end $$;

commit;
