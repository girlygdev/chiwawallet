-- Transfer fees (owner, Dec 1; task 2e). A transfer like BPI → GCash can
-- cost a fee (₱15 for InstaPay). The fee is an ordinary expense taken from
-- the From account, in a Bank fees category, linked to its transfer so they
-- edit and delete together (the app does both).
-- - Bank fees is a new default category (Needs, landmark icon): an ordinary
--   one, so it can be picked for other fees, renamed or deleted. The app
--   finds it by name and recreates it if it's gone.
-- - transfers.fee_transaction_id: the fee's expense, one per transfer.

-- ---------------------------------------------------------------------------
-- 1. Bank fees for new sign-ups (the list from 20261125100000_plan_items.sql,
--    plus one line) and for accounts made before this
-- ---------------------------------------------------------------------------
create or replace function public.add_default_categories(target_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.categories (user_id, name, kind, budget_group, icon, color, system_key)
  values
    (target_user, 'Meals',              'expense', 'needs',        'utensils',        'green',  null),
    (target_user, 'Groceries',          'expense', 'needs',        'shopping-cart',   'green',  null),
    (target_user, 'Market',             'expense', 'needs',        'store',           'orange', null),
    (target_user, 'Transport',          'expense', 'needs',        'car',             'blue',   null),
    (target_user, 'Bills',              'expense', 'needs',        'zap',             'yellow', null),
    (target_user, 'Rent',               'expense', 'needs',        'house',           'orange', null),
    (target_user, 'Load & data',        'expense', 'needs',        'wifi',            'blue',   null),
    (target_user, 'Health',             'expense', 'needs',        'heart-pulse',     'red',    null),
    (target_user, 'Padala',             'expense', 'needs',        'smartphone',      'purple', null),
    (target_user, 'Bank fees',          'expense', 'needs',        'landmark',        'blue',   null), -- new
    (target_user, 'Personal',           'expense', 'wants',        'scissors',        'purple', null),
    (target_user, 'Shopping',           'expense', 'wants',        'shirt',           'orange', null),
    (target_user, 'Dining out',         'expense', 'wants',        'coffee',          'yellow', null),
    (target_user, 'Fun',                'expense', 'wants',        'gamepad-2',       'purple', null),
    (target_user, 'Gifts',              'expense', 'wants',        'gift',            'red',    null),
    (target_user, 'Travel',             'expense', 'wants',        'plane',           'blue',   null),
    (target_user, 'Subscriptions',      'expense', 'wants',        'tv',              'purple', null),
    (target_user, 'Income',             'income',  null,           'wallet',          'green',  'income'),
    (target_user, 'Savings pot',        'expense', 'savings_debt', 'piggy-bank',      'green',  'savings_pot'),
    (target_user, 'Extra debt payment', 'expense', 'savings_debt', 'credit-card',     'red',    'extra_debt'),
    (target_user, 'Debt payment',       'expense', 'needs',        'credit-card',     'orange', 'debt_payment')
  on conflict do nothing;
end;
$$;

revoke execute on function public.add_default_categories(uuid) from public, anon, authenticated;

-- Existing accounts: just Bank fees, skipping anyone who already has the name.
insert into public.categories (user_id, name, kind, budget_group, icon, color)
select u.id, 'Bank fees', 'expense', 'needs', 'landmark', 'blue'
from auth.users u
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. transfers.fee_transaction_id
-- ---------------------------------------------------------------------------
-- Lets the fee link require the same owner, like every other link. id is
-- already unique, so this can't fail.
alter table public.transactions add constraint transactions_id_user_id_key unique (id, user_id);

-- One fee per transfer. If the fee row is ever purged, only the link empties.
alter table public.transfers
  add column fee_transaction_id uuid unique,
  add constraint transfers_fee_fkey
    foreign key (fee_transaction_id, user_id) references public.transactions (id, user_id) on delete set null (fee_transaction_id);

grant insert (fee_transaction_id) on public.transfers to authenticated;
grant update (fee_transaction_id) on public.transfers to authenticated;
