-- OWNER-RUN migration. Make a complete backup and review before applying.
-- Keeps advances separate from receipts and actual expenses.
-- Run only after the daily-transactions, customer-account, vehicle-link,
-- remittance-funding, payment-source, payout-group, and sync-revision migrations.
begin;

alter table public.daily_transactions
  add column if not exists advance_transaction_id uuid
    references public.daily_transactions(id) on delete restrict,
  add column if not exists advance_recipient text;

alter table public.daily_transactions
  drop constraint if exists daily_transactions_transaction_type_check,
  drop constraint if exists daily_transactions_category_check,
  drop constraint if exists daily_transactions_type_category_check,
  drop constraint if exists daily_transactions_payment_source_check,
  drop constraint if exists daily_transactions_advance_link_check;

alter table public.daily_transactions
  add constraint daily_transactions_transaction_type_check
    check (transaction_type in (
      'income', 'expense', 'partner_settlement', 'customer_payment',
      'border_advance', 'border_advance_return'
    )),
  add constraint daily_transactions_category_check
    check (category in (
      'daily_income', 'border_consumption', 'other_expense',
      'partner_settlement', 'customer_payment',
      'border_advance', 'border_advance_return'
    )),
  add constraint daily_transactions_payment_source_check
    check (payment_source is null or payment_source in (
      'company_cash', 'remittance_cash', 'saraf_deduction', 'border_advance'
    )),
  add constraint daily_transactions_type_category_check check (
    (transaction_type = 'income' and category = 'daily_income'
      and partner_id is null and customer_invoice_id is null
      and advance_transaction_id is null and advance_recipient is null)
    or (transaction_type = 'expense' and category in ('border_consumption', 'other_expense')
      and partner_id is null and customer_invoice_id is null
      and (payment_source <> 'border_advance' or
        (category = 'border_consumption' and advance_transaction_id is not null))
      and advance_recipient is null)
    or (transaction_type = 'partner_settlement' and category = 'partner_settlement'
      and partner_id is not null and customer_invoice_id is null
      and advance_transaction_id is null and advance_recipient is null)
    or (transaction_type = 'customer_payment' and category = 'customer_payment'
      and customer_invoice_id is not null and partner_id is null
      and advance_transaction_id is null and advance_recipient is null)
    or (transaction_type = 'border_advance' and category = 'border_advance'
      and partner_id is null and customer_invoice_id is null
      and advance_transaction_id is null
      and length(btrim(coalesce(advance_recipient, ''))) between 1 and 160
      and ((payment_source = 'company_cash' and funding_remittance_id is null)
        or (payment_source = 'remittance_cash' and funding_remittance_id is not null)))
    or (transaction_type = 'border_advance_return' and category = 'border_advance_return'
      and partner_id is null and customer_invoice_id is null
      and advance_transaction_id is not null and payment_source is null and funding_remittance_id is null
      and advance_recipient is null)
  ),
  add constraint daily_transactions_advance_link_check check (
    (transaction_type = 'expense' and payment_source = 'border_advance'
      and advance_transaction_id is not null and funding_remittance_id is null)
    or (transaction_type = 'expense' and payment_source is distinct from 'border_advance'
      and advance_transaction_id is null)
    or (transaction_type = 'border_advance_return' and advance_transaction_id is not null)
    or (transaction_type not in ('expense', 'border_advance_return')
      and advance_transaction_id is null)
  );

create index if not exists daily_transactions_advance_link_idx
  on public.daily_transactions (advance_transaction_id)
  where advance_transaction_id is not null;

create or replace function public.gomrok_check_border_advance_usage()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  target_advance_id uuid;
  advance_row public.daily_transactions%rowtype;
  vehicle_remittance_id uuid;
  committed numeric;
  proposed numeric;
begin
  if tg_op = 'UPDATE' and old.transaction_type = 'border_advance'
     and new.transaction_type <> 'border_advance' then
    raise exception 'Border expense advance type cannot be changed';
  end if;

  if tg_op = 'DELETE' then
    target_advance_id := old.advance_transaction_id;
  else
    target_advance_id := new.advance_transaction_id;
    if new.transaction_type = 'border_advance' then
      target_advance_id := new.id;
    end if;
  end if;

  if target_advance_id is null then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  select * into advance_row
    from public.daily_transactions
    where id = target_advance_id
    for update;

  if tg_op <> 'DELETE' and new.transaction_type = 'border_advance' then
    advance_row := new;
    if new.payment_source = 'remittance_cash' then
      if new.vehicle_id is null or new.funding_remittance_id is null then
        raise exception 'Remittance-funded border advance requires its vehicle and remittance';
      end if;
      select remittance_id into vehicle_remittance_id
        from public.truck_commissions where id = new.vehicle_id;
      if vehicle_remittance_id is distinct from new.funding_remittance_id then
        raise exception 'Border advance vehicle must belong to its funding remittance';
      end if;
    end if;
  end if;

  if advance_row.id is null or advance_row.transaction_type <> 'border_advance' then
    raise exception 'Border expense advance not found';
  end if;

  if tg_op <> 'DELETE' and new.transaction_type <> 'border_advance' then
    if new.transaction_type = 'expense' and new.vehicle_id is not null
       and advance_row.vehicle_id is not null
       and new.vehicle_id <> advance_row.vehicle_id then
      raise exception 'Border advance vehicle does not match';
    end if;
  end if;

  select coalesce(sum(amount), 0) into committed
    from public.daily_transactions
    where advance_transaction_id = target_advance_id
      and (tg_op = 'DELETE' or id <> new.id);

  if tg_op = 'DELETE' then
    return old;
  elsif new.transaction_type = 'border_advance' then
    proposed := committed;
  else
    proposed := committed + new.amount;
  end if;

  if proposed > advance_row.amount + 0.005 then
    raise exception 'Border advance settlements exceed the advance amount';
  end if;
  return new;
end;
$$;

revoke all on function public.gomrok_check_border_advance_usage() from public, anon, authenticated;
drop trigger if exists gomrok_border_advance_usage_guard on public.daily_transactions;
create trigger gomrok_border_advance_usage_guard
  before insert or update or delete on public.daily_transactions
  for each row execute function public.gomrok_check_border_advance_usage();

commit;
