-- The 30-day purge (task 8d-2, owner Dec 2; delete-pattern.md "purge after
-- 30 days"; Privacy Notice §6). Soft-deleted transactions and plan items are
-- removed for good once deleted_at is over 30 days old, every day at
-- 19:00 UTC (3:00 AM Manila).
--
-- One exception: a plan item you removed by hand (edited) in a period that
-- isn't closed yet is the sync's marker. The plan sync sees it and doesn't add
-- that bill, pot or budget back (5h-1), and a removed spending line means "no
-- budget" rather than the default. Purging it would bring the item back, so
-- it waits until its period is closed, when the sync no longer touches it.
-- Items the sync took out itself (not edited) can go: the sync just adds a
-- fresh row if they belong again.
--
-- What points at these rows empties its link and stays (on delete set null):
-- transactions.plan_item_id and transfers.fee_transaction_id. Every query
-- already ignores deleted rows, so totals and carry-over don't change.

create extension if not exists pg_cron with schema pg_catalog;

-- Runs as the table owner across every user (security definer), so it
-- bypasses RLS. Nobody but the owner and pg_cron may call it.
create function public.purge_deleted_rows()
returns table (transactions_purged integer, plan_items_purged integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  cutoff constant timestamptz := now() - interval '30 days';
begin
  delete from public.plan_items pi
  where pi.deleted_at < cutoff
    and (
      not pi.edited
      or exists (
        select 1 from public.budget_periods p
        where p.id = pi.period_id and p.closed_at is not null
      )
    );
  get diagnostics plan_items_purged = row_count;

  delete from public.transactions t
  where t.deleted_at < cutoff;
  get diagnostics transactions_purged = row_count;

  return next;
end;
$$;

revoke execute on function public.purge_deleted_rows() from public, anon, authenticated;

-- cron.schedule with a name replaces the job if it already exists, so running
-- this again doesn't add a second one.
select cron.schedule('purge-deleted-rows', '0 19 * * *', 'select public.purge_deleted_rows()');
