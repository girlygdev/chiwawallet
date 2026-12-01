-- Accounts and transfers (owner, Dec 1; task 2a). Debit cards and e-wallets
-- hold their own money, separate from Cash: "in reality I may have cash on
-- hand, and my ATMs hold my other balance." Owner decisions:
-- - Cash isn't a row: an empty account_id means Cash, as an empty card_id
--   does (8b-3). The budget's opening balance stays Cash's starting balance.
-- - An account has a name and a kind (debit or e-wallet), never a number
--   (Data Privacy Act; mvp-brief.md "Collect less").
-- - Its starting balance is new money from the day it's added (`started_on`,
--   always today in Manila), not part of the opening balance. Every account
--   counts in Safe to spend and carry-over (the app's money math, task 2b).
-- - Removing an account keeps its history (`removed_at`); it can't be picked
--   again. Only an account nothing has used can be deleted.
-- - Expenses, income, savings and debt payments can each use an account;
--   bills can be paid from one. A credit card purchase uses none, but paying
--   the card can come from one.
-- - Transfers move money between any two of Cash and the accounts. They
--   change no totals, only which account holds the money, so they have no
--   period and aren't transactions. (Optional fee: task 2e.)
-- Balances are worked out from rows, never stored.

-- ---------------------------------------------------------------------------
-- 1. accounts
-- ---------------------------------------------------------------------------
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40 and lower(btrim(name)) <> 'cash'),
  kind text not null check (kind in ('debit', 'ewallet')),
  -- "Balance (if any)", in centavos, when it was added.
  starting_balance bigint not null default 0 check (starting_balance >= 0),
  -- The day the starting balance counts from: the day it was added, Manila
  -- time. Not settable, so an account can't change a past period's money.
  started_on date not null default (now() at time zone 'Asia/Manila')::date,
  -- Removed: kept for its history, not offered any more.
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Lets transactions, bills and transfers require the same owner.
  constraint accounts_id_user_id_key unique (id, user_id)
);

-- Names are unique per user among accounts still in use, ignoring case and
-- outer spaces, so a removed "BPI" doesn't block a new one.
create unique index accounts_user_name_key on public.accounts (user_id, lower(btrim(name))) where removed_at is null;

create trigger accounts_set_updated_at
before update on public.accounts
for each row execute function public.set_updated_at();

alter table public.accounts enable row level security;

create policy "Users can read their own accounts" on public.accounts
for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can add their own accounts" on public.accounts
for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users can update their own accounts" on public.accounts
for update to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users can delete their own accounts" on public.accounts
for delete to authenticated using ((select auth.uid()) = user_id);

-- The form's fields only; never the ids, owner, start day or timestamps.
revoke all on public.accounts from anon, authenticated;
grant select, delete on public.accounts to authenticated;
grant insert (name, kind, starting_balance) on public.accounts to authenticated;
grant update (name, kind, starting_balance, removed_at) on public.accounts to authenticated;

-- An account in use can't be picked once removed. Shared by transactions,
-- bills and transfers; only checked when a link is added or changed, so
-- rows already on a removed account can still be edited. Runs as the
-- caller: someone else's id finds nothing and is left to the foreign key.
create function public.check_account_open(account uuid, user_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if account is not null and exists (
    select 1 from public.accounts a where a.id = account and a.user_id = check_account_open.user_id and a.removed_at is not null
  ) then
    raise exception 'That account was removed. Pick Cash or another account.' using errcode = '23514';
  end if;
end;
$$;

revoke execute on function public.check_account_open(uuid, uuid) from public, anon;
grant execute on function public.check_account_open(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. transactions.account_id
-- ---------------------------------------------------------------------------
-- "no action": an account with transactions can't be deleted, only removed.
alter table public.transactions
  add column account_id uuid,
  add constraint transactions_account_fkey
    foreign key (account_id, user_id) references public.accounts (id, user_id),
  -- A credit card purchase takes no money from an account (8b-1); a payment
  -- to the card (a debt payment, card_id filled in) can come from one.
  add constraint transactions_account_or_card
    check (account_id is null or card_id is null or type = 'debt_payment');

create index transactions_account_idx on public.transactions (account_id, user_id) where account_id is not null;

create function public.check_transaction_account()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.account_id is distinct from old.account_id then
    perform public.check_account_open(new.account_id, new.user_id);
  end if;
  return new;
end;
$$;

create trigger transactions_check_account
before insert or update of account_id on public.transactions
for each row execute function public.check_transaction_account();

grant insert (account_id) on public.transactions to authenticated;
grant update (account_id) on public.transactions to authenticated;

-- ---------------------------------------------------------------------------
-- 3. recurring_bills.account_id ("Paid from")
-- ---------------------------------------------------------------------------
-- Deleting the account empties only this column: the bill is paid in cash.
alter table public.recurring_bills
  add column account_id uuid,
  add constraint recurring_bills_account_fkey
    foreign key (account_id, user_id) references public.accounts (id, user_id) on delete set null (account_id),
  add constraint recurring_bills_account_or_card check (account_id is null or card_id is null);

create index recurring_bills_account_idx on public.recurring_bills (account_id, user_id) where account_id is not null;

create function public.check_bill_account()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.account_id is distinct from old.account_id then
    perform public.check_account_open(new.account_id, new.user_id);
  end if;
  return new;
end;
$$;

create trigger recurring_bills_check_account
before insert or update of account_id on public.recurring_bills
for each row execute function public.check_bill_account();

grant insert (account_id) on public.recurring_bills to authenticated;
grant update (account_id) on public.recurring_bills to authenticated;

-- Removing an account moves its bills back to Cash, as closing a card does
-- (20261128100000_bill_cards.sql). Runs as the caller, so RLS limits it to
-- their own bills.
create function public.release_removed_account_bills()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.removed_at is null and new.removed_at is not null then
    update public.recurring_bills set account_id = null where account_id = new.id and user_id = new.user_id;
  end if;
  return new;
end;
$$;

create trigger accounts_release_removed_bills
after update of removed_at on public.accounts
for each row execute function public.release_removed_account_bills();

-- ---------------------------------------------------------------------------
-- 4. transfers
-- ---------------------------------------------------------------------------
create table public.transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Empty = Cash. "no action": an account with transfers can't be deleted.
  from_account_id uuid,
  to_account_id uuid,
  amount bigint not null check (amount > 0),
  -- A Manila date, like a transaction's; not in the future (trigger below).
  date date not null,
  note text check (note is null or char_length(note) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transfers_id_user_id_key unique (id, user_id),
  constraint transfers_from_fkey foreign key (from_account_id, user_id) references public.accounts (id, user_id),
  constraint transfers_to_fkey foreign key (to_account_id, user_id) references public.accounts (id, user_id),
  -- Two different places: not the same account, and not Cash to Cash.
  constraint transfers_two_places check (from_account_id is distinct from to_account_id)
);

create index transfers_user_date_idx on public.transfers (user_id, date);
create index transfers_from_idx on public.transfers (from_account_id, user_id) where from_account_id is not null;
create index transfers_to_idx on public.transfers (to_account_id, user_id) where to_account_id is not null;

create trigger transfers_set_updated_at
before update on public.transfers
for each row execute function public.set_updated_at();

create function public.check_transfer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.date > (now() at time zone 'Asia/Manila')::date then
    raise exception 'Pick today or an earlier day.' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' or new.from_account_id is distinct from old.from_account_id then
    perform public.check_account_open(new.from_account_id, new.user_id);
  end if;
  if tg_op = 'INSERT' or new.to_account_id is distinct from old.to_account_id then
    perform public.check_account_open(new.to_account_id, new.user_id);
  end if;
  return new;
end;
$$;

create trigger transfers_check
before insert or update of from_account_id, to_account_id, date on public.transfers
for each row execute function public.check_transfer();

alter table public.transfers enable row level security;

create policy "Users can read their own transfers" on public.transfers
for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can add their own transfers" on public.transfers
for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users can update their own transfers" on public.transfers
for update to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
-- Hard delete with a confirm dialog: only transactions and plan items are
-- soft-deleted (CLAUDE.md).
create policy "Users can delete their own transfers" on public.transfers
for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.transfers from anon, authenticated;
grant select, delete on public.transfers to authenticated;
grant insert (from_account_id, to_account_id, amount, date, note) on public.transfers to authenticated;
grant update (from_account_id, to_account_id, amount, date, note) on public.transfers to authenticated;

-- ---------------------------------------------------------------------------
-- 5. mark_plan_item_paid(): as in 20261201100000_one_off_targets.sql, with
--    one change: a bill paid from an account takes the money from it.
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

  -- The bill's card or account, if it has one (closing a card or removing
  -- an account empties it). New: account_id.
  if item.bill_id is not null then
    select card_id, account_id into new_card, new_account
    from public.recurring_bills where id = item.bill_id and user_id = item.user_id;
  end if;

  insert into public.transactions (period_id, category_id, type, amount, date, note, pot_id, debt_id, card_id, account_id, plan_item_id)
  values (item.period_id, item.category_id, new_type, paid_amount, paid_on, btrim(item.name), item.pot_id, item.debt_id, new_card, new_account, item.id)
  returning id into new_id;

  update public.plan_items set paid_at = now() where id = item.id;
  return new_id;
end;
$$;

revoke execute on function public.mark_plan_item_paid(uuid, date, bigint) from public, anon;
grant execute on function public.mark_plan_item_paid(uuid, date, bigint) to authenticated;
