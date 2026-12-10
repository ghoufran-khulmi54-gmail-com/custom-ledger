-- OWNER-RUN migration. Back up the database and review before applying.
-- Adds personal partner draws without treating them as company expenses.
-- Run after 20261124150000_border-expense-advances.sql and the audit/RLS migration.
begin;

alter table public.daily_transactions
  drop constraint if exists daily_transactions_transaction_type_check,
  drop constraint if exists daily_transactions_category_check,
  drop constraint if exists daily_transactions_type_category_check;

alter table public.daily_transactions
  add constraint daily_transactions_transaction_type_check
    check (transaction_type in (
      'income', 'expense', 'partner_settlement', 'partner_draw',
      'customer_payment', 'border_advance', 'border_advance_return'
    )),
  add constraint daily_transactions_category_check
    check (category in (
      'daily_income', 'border_consumption', 'other_expense',
      'partner_settlement', 'partner_draw', 'customer_payment',
      'border_advance', 'border_advance_return'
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
    or (transaction_type = 'partner_draw' and category = 'partner_draw'
      and partner_id is not null and customer_invoice_id is null
      and vehicle_id is null and vehicle_allocations is null
      and advance_transaction_id is null and advance_recipient is null
      and ((payment_source = 'company_cash' and funding_remittance_id is null)
        or (payment_source = 'remittance_cash' and funding_remittance_id is not null)))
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
      and advance_transaction_id is not null and payment_source is null
      and funding_remittance_id is null and advance_recipient is null)
  );

create index if not exists daily_transactions_partner_draw_idx
  on public.daily_transactions (partner_id, transaction_date desc)
  where transaction_type = 'partner_draw';

-- Only admins may create or edit partner draws; staff keeps ordinary ledger access.
drop policy if exists gomrok_role_insert on public.daily_transactions;
create policy gomrok_role_insert on public.daily_transactions
  as restrictive for insert to authenticated
  with check (
    (select public.gomrok_role()) = 'admin'
    or ((select public.gomrok_role()) = 'staff'
      and transaction_type not in ('partner_settlement', 'partner_draw'))
  );

drop policy if exists gomrok_role_update on public.daily_transactions;
create policy gomrok_role_update on public.daily_transactions
  as restrictive for update to authenticated
  using (
    (select public.gomrok_role()) = 'admin'
    or ((select public.gomrok_role()) = 'staff'
      and transaction_type not in ('partner_settlement', 'partner_draw'))
  )
  with check (
    (select public.gomrok_role()) = 'admin'
    or ((select public.gomrok_role()) = 'staff'
      and transaction_type not in ('partner_settlement', 'partner_draw'))
  );

-- Serialize partner draws and settlements. A draw is uncapped as an advance,
-- but a later settlement cannot exceed earned share minus all prior draws.
create or replace function public.gomrok_check_daily_balance()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  invoice_amount numeric;
  already_paid numeric;
  profit numeric;
  share numeric;
  receipt_total numeric;
  remittance_cash_spent numeric;
begin
  if tg_op = 'UPDATE' and new.id <> old.id then
    raise exception 'Transaction IDs cannot change';
  end if;

  if new.transaction_type = 'customer_payment' then
    select amount into invoice_amount
      from public.customer_invoices
      where id = new.customer_invoice_id
      for update;
    if invoice_amount is null then
      raise exception 'Customer invoice not found';
    end if;
    select coalesce(sum(amount), 0) into already_paid
      from public.daily_transactions
      where transaction_type = 'customer_payment'
        and customer_invoice_id = new.customer_invoice_id
        and id <> new.id;
    if already_paid + new.amount > invoice_amount + 0.005 then
      raise exception 'Customer payment exceeds invoice outstanding balance';
    end if;
  elsif new.transaction_type in ('partner_settlement', 'partner_draw') then
    select share_percent into share
      from public.partners
      where id = new.partner_id
      for update;
    if share is null then
      raise exception 'Partner not found';
    end if;

    if new.transaction_type = 'partner_draw' and new.payment_source = 'remittance_cash' then
      perform 1
        from public.remittances
        where id = new.funding_remittance_id
        for update;
      if not found then
        raise exception 'Partner draw funding remittance not found';
      end if;

      select coalesce(sum(amount), 0) into receipt_total
        from public.remittance_receipts
        where remittance_id = new.funding_remittance_id;
      select coalesce(sum(amount), 0) into remittance_cash_spent
        from public.daily_transactions
        where funding_remittance_id = new.funding_remittance_id
          and id <> new.id
          and (
            (transaction_type = 'partner_draw' and payment_source = 'remittance_cash')
            or (transaction_type = 'border_advance' and payment_source = 'remittance_cash')
            or (transaction_type = 'expense' and
              (payment_source = 'remittance_cash' or payment_source is null))
          );
      if new.amount > receipt_total - remittance_cash_spent + 0.005 then
        raise exception 'Partner draw exceeds available remittance cash';
      end if;
    end if;

    if new.transaction_type = 'partner_settlement' then
      select coalesce(sum(
        coalesce(truck_commission, 0) + coalesce(license_fee, 0) +
        coalesce(driver_balance, 0) + coalesce(loading_cost, 0) -
        coalesce(border_expense, 0) - coalesce(staff_expense, 0) -
        coalesce(unloading_expense, 0)
      ), 0) into profit
        from public.truck_commissions
        where remittance_id is not null;
      select coalesce(sum(amount), 0) into already_paid
        from public.daily_transactions
        where transaction_type in ('partner_settlement', 'partner_draw')
          and partner_id = new.partner_id
          and id <> new.id;
      if already_paid + new.amount > greatest(0, profit * share / 100) + 0.005 then
        raise exception 'Partner payout exceeds unpaid profit share';
      end if;
    end if;
  end if;
  return new;
end
$$;

revoke all on function public.gomrok_check_daily_balance() from public, anon, authenticated;

commit;
