-- One-off targets (owner, Dec 1). A one-off like "Gift ₱5,000" is a target,
-- not a payment: it's never ticked. Expenses count toward it with "Counts
-- toward" on the expense (transactions.plan_item_id), as many as needed, in
-- any category. Safe to spend holds back what's left of it (app math).
-- Bills, debt payments and savings are still ticked with Mark paid.
--
-- A one-off target is a plan item with no income source, bill, pot or debt
-- whose origin isn't recurring or starter (lib/plan.ts planSection()).
--
-- 1. mark_plan_item_paid() only pays bills, debt payments and savings.
-- 2. paid_at follows payments for those only, so restoring an expense that
--    counts toward a one-off doesn't tick it.
-- 3. Users can change plan_item_id when editing an expense, checked by a
--    new trigger: a one-off in the same period, on an expense.
-- 4. One-offs ticked before today become targets: paid_at is emptied, and
--    their payment stays linked, so it counts as spent toward them.

-- ---------------------------------------------------------------------------
-- 1. mark_plan_item_paid(): as in 20261128130000_plan_payment_note.sql, with
--    one change: only an item with a bill, pot or debt can be ticked.
-- ---------------------------------------------------------------------------
create or replace function public.mark_plan_item_paid(target_item uuid, paid_on date, paid_amount bigint)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  item public.plan_items;
  period_closed timestamptz;
  new_type text;
  new_card uuid;
  new_id uuid;
begin
  -- Locked until this transaction ends, so two taps can't pay it twice.
  select * into item
  from public.plan_items
  where id = target_item and deleted_at is null
  for update;
  if not found then
    raise exception 'That plan item isn''t there.' using errcode = 'P0002';
  end if;

  -- Changed: income, spending budgets, starter lines and one-off targets
  -- all have no bill, pot or debt, so this one rule refuses them all.
  if item.income_source_id is not null
    or item.category_id is null
    or num_nonnulls(item.bill_id, item.pot_id, item.debt_id) = 0
  then
    raise exception 'This plan item isn''t ticked off.' using errcode = '22023';
  end if;
  if paid_amount is null or paid_amount <= 0 then
    raise exception 'The amount must be above 0.' using errcode = '22023';
  end if;

  if item.paid_at is not null then
    raise exception 'This plan item is already paid.' using errcode = '55000';
  end if;
  select closed_at into period_closed from public.budget_periods where id = item.period_id;
  if period_closed is not null then
    raise exception 'This period is closed.' using errcode = '55000';
  end if;

  new_type := case
    when item.pot_id is not null then 'savings'
    when item.debt_id is not null then 'debt_payment'
    else 'expense'
  end;

  -- The bill's card, if it has one (closing a card empties it).
  if item.bill_id is not null then
    select card_id into new_card from public.recurring_bills where id = item.bill_id and user_id = item.user_id;
  end if;

  insert into public.transactions (period_id, category_id, type, amount, date, note, pot_id, debt_id, card_id, plan_item_id)
  values (item.period_id, item.category_id, new_type, paid_amount, paid_on, btrim(item.name), item.pot_id, item.debt_id, new_card, item.id)
  returning id into new_id;

  update public.plan_items set paid_at = now() where id = item.id;
  return new_id;
end;
$$;

-- create or replace keeps the grants, but say them again to be sure.
revoke execute on function public.mark_plan_item_paid(uuid, date, bigint) from public, anon;
grant execute on function public.mark_plan_item_paid(uuid, date, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. sync_plan_item_paid(): as in 20261126120000_mark_plan_item_paid.sql,
--    but only for items that are ticked (a bill, pot or debt).
-- ---------------------------------------------------------------------------
create or replace function public.sync_plan_item_paid()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.plan_item_id is null then
    return new;
  end if;

  if old.deleted_at is null and new.deleted_at is not null then
    update public.plan_items
    set paid_at = null
    where id = new.plan_item_id
      and user_id = new.user_id
      and num_nonnulls(bill_id, pot_id, debt_id) > 0
      and not exists (
        select 1 from public.transactions t
        where t.plan_item_id = new.plan_item_id and t.deleted_at is null and t.id <> new.id
      );
  elsif old.deleted_at is not null and new.deleted_at is null then
    update public.plan_items
    set paid_at = coalesce(paid_at, now())
    where id = new.plan_item_id
      and user_id = new.user_id
      and num_nonnulls(bill_id, pot_id, debt_id) > 0;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. "Counts toward": plan_item_id on an expense, checked
-- ---------------------------------------------------------------------------
-- Runs as the caller: RLS shows only their own plan items, and someone
-- else's id finds nothing here and is refused by the foreign key.
create function public.check_counts_toward()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  item public.plan_items;
  is_target boolean;
  -- A new link, rather than a row that already had it (moved or retyped).
  linking boolean := tg_op = 'INSERT' or new.plan_item_id is distinct from old.plan_item_id;
begin
  if new.plan_item_id is null then
    return new;
  end if;
  select * into item from public.plan_items where id = new.plan_item_id and user_id = new.user_id;
  if not found then
    return new;
  end if;

  is_target := num_nonnulls(item.income_source_id, item.bill_id, item.pot_id, item.debt_id) = 0
    and item.origin not in ('recurring', 'starter');

  if not is_target then
    -- Bill, pot and debt payments are linked by mark_plan_item_paid(), which
    -- inserts; editing a row to point at one isn't allowed.
    if tg_op = 'UPDATE' and linking then
      raise exception 'Only a one-off item can be picked in Counts toward.' using errcode = '23514';
    end if;
    return new;
  end if;

  if new.type <> 'expense' then
    raise exception 'Only an expense can count toward a one-off item.' using errcode = '23514';
  end if;
  if linking and item.deleted_at is not null then
    raise exception 'That one-off item was removed.' using errcode = '23514';
  end if;
  -- Moving the expense to another period needs the link emptied first (the
  -- app does it in the same update).
  if item.period_id <> new.period_id then
    raise exception 'That one-off item is planned for another payday.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger transactions_check_counts_toward
before insert or update of plan_item_id, period_id, type on public.transactions
for each row execute function public.check_counts_toward();

-- Insert was granted with Mark paid (6a); editing an expense can now change it.
grant update (plan_item_id) on public.transactions to authenticated;

-- ---------------------------------------------------------------------------
-- 4. One-offs ticked before today become targets
-- ---------------------------------------------------------------------------
-- Their payment keeps plan_item_id, so it counts as spent toward them.
update public.plan_items
set paid_at = null
where paid_at is not null
  and num_nonnulls(income_source_id, bill_id, pot_id, debt_id) = 0
  and origin not in ('recurring', 'starter');
