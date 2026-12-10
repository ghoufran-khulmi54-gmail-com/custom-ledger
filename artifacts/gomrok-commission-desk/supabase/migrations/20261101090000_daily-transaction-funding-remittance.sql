-- Records which remittance's remaining cash paid a border expense.
-- Existing rows remain unassigned (NULL); no records or relationships are deleted.
alter table public.daily_transactions
  add column if not exists funding_remittance_id uuid
  references public.remittances(id) on delete set null;

create index if not exists daily_transactions_funding_remittance_idx
  on public.daily_transactions (funding_remittance_id)
  where funding_remittance_id is not null;
