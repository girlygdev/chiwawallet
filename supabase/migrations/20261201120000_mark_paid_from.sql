-- Paid from on Mark paid (owner, Dec 1; task 2d-2). Ticking a pot deposit
-- or a debt payment can take the money from an account; a bill uses the
-- account set on the bill (20261201110000_accounts.sql), as before.
--
-- mark_plan_item_paid() gains a fourth argument, `paid_from` (empty = Cash,
-- the default), so every existing three-argument call keeps working. A new
-- signature is a new function in Postgres, so the old one is dropped first.
-- - Pot and debt items: the payment's account is `paid_from`.
-- - Bill items: the bill's card or account, as before; a bill charged to a
--   card never takes an account, and `paid_from` (if any) picks the account
--   for a bill paid in cash or from an account.
-- A removed or someone else's account is refused by the transactions
-- triggers and foreign key, and nothing is half-done.

drop function public.mark_plan_item_paid(uuid, date, bigint);

create function public.mark_plan_item_paid(target_item uuid, paid_on date, paid_amount bigint, paid_from uuid default null)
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
  new_account uuid;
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

  -- Income, spending budgets, starter lines and one-off targets have no
  -- bill, pot or debt, so this one rule refuses them all.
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

  new_account := paid_from;
  -- A bill: its card, or else the account picked or the bill's own.
  if item.bill_id is not null then
    select card_id, coalesce(paid_from, account_id) into new_card, new_account
    from public.recurring_bills where id = item.bill_id and user_id = item.user_id;
    if new_card is not null then
      new_account := null;
    end if;
  end if;

  insert into public.transactions (period_id, category_id, type, amount, date, note, pot_id, debt_id, card_id, account_id, plan_item_id)
  values (item.period_id, item.category_id, new_type, paid_amount, paid_on, btrim(item.name), item.pot_id, item.debt_id, new_card, new_account, item.id)
  returning id into new_id;

  update public.plan_items set paid_at = now() where id = item.id;
  return new_id;
end;
$$;

revoke execute on function public.mark_plan_item_paid(uuid, date, bigint, uuid) from public, anon;
grant execute on function public.mark_plan_item_paid(uuid, date, bigint, uuid) to authenticated;
