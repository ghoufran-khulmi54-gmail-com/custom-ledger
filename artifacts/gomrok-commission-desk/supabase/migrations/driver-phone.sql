-- OWNER-RUN migration. Confirm a server backup and preserve each browser's
-- local pending records before applying; connected clients sync automatically.
-- Pause all clients before applying and review queued changes with the owner
-- before allowing clients to reconnect and sync.
-- Run this file by itself; earlier migrations do not need to be repeated.
begin;

-- The vehicle client sends this field even when the number is empty.
-- Nullable text preserves all existing rows without a data backfill.
alter table public.truck_commissions
  add column if not exists driver_phone text;

commit;
