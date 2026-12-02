-- The 30-day purge (task 8d-2, delete-pattern.md, Privacy Notice §6).
-- pgTAP, run with `npx supabase test db` against local Supabase. Runs as the
-- database owner inside a transaction that is rolled back at the end, so
-- nothing is left behind. Written before the migration.
begin;
create extension if not exists pgtap with schema extensions;

select plan(14);

-- ---------------------------------------------------------------------------
-- Fixtures: one user with a budget, a closed period (Nov 1–14) and an open
-- one (Dec 1–14). The sign-up trigger makes the profile and categories.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
values ('00000000-0000-0000-0000-0000000000a1', 'purge-test@example.com', '{"display_name":"Purge"}');

insert into public.budgets (id, user_id, name, frequency, pay_day_1, pay_day_2, opening_balance)
values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'Test', 'semi_monthly', 1, 15, 0);

insert into public.budget_periods (id, user_id, budget_id, start_date, end_date, pay_slot, closed_at)
values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '2026-11-01', '2026-11-14', 'payday_1', now() - interval '40 days'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '2026-12-01', '2026-12-14', 'payday_1', null);

-- Any of the user's expense categories.
create temp table cat as
select id from public.categories
where user_id = '00000000-0000-0000-0000-0000000000a1' and kind = 'expense'
limit 1;

-- Transactions: deleted 31 days ago, deleted 29 days ago, live.
insert into public.transactions (id, user_id, period_id, category_id, type, amount, date, deleted_at)
select v.id::uuid, '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1', cat.id, 'expense', 10000, '2026-11-05', v.deleted_at
from cat, (values
  ('00000000-0000-0000-0000-0000000000d1', now() - interval '31 days'),
  ('00000000-0000-0000-0000-0000000000d2', now() - interval '29 days'),
  ('00000000-0000-0000-0000-0000000000d3', null::timestamptz)
) as v(id, deleted_at);

-- Plan items (one-offs), all live for now so a live expense can link to one.
insert into public.plan_items (id, user_id, period_id, name, category_id, planned_amount, origin, edited)
select v.id::uuid, '00000000-0000-0000-0000-0000000000a1', v.period_id::uuid, v.name, cat.id, 50000, 'one_off', v.edited
from cat, (values
  -- closed period, removed by hand 31 days ago: purged
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000c1', 'Closed removed', true),
  -- open period, removed by hand 31 days ago: kept (the sync's marker)
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000c2', 'Open removed', true),
  -- open period, taken out by the sync 31 days ago: purged
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000c2', 'Open sync removed', false),
  -- closed period, removed 29 days ago: kept (too recent)
  ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000c1', 'Closed recent', true),
  -- live: kept
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000c1', 'Live', false)
) as v(id, period_id, name, edited);

-- A live expense counting toward e1, before e1 is removed.
insert into public.transactions (id, user_id, period_id, category_id, type, amount, date, plan_item_id)
select '00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1', cat.id, 'expense', 20000, '2026-11-06', '00000000-0000-0000-0000-0000000000e1'
from cat;

update public.plan_items set deleted_at = now() - interval '31 days'
where id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e3');
update public.plan_items set deleted_at = now() - interval '29 days'
where id = '00000000-0000-0000-0000-0000000000e4';

-- ---------------------------------------------------------------------------
-- Run it
-- ---------------------------------------------------------------------------
select has_function('public', 'purge_deleted_rows', 'purge_deleted_rows() exists');

select results_eq(
  'select transactions_purged, plan_items_purged from public.purge_deleted_rows()',
  $$values (1, 2)$$,
  'purges 1 transaction and 2 plan items'
);

-- Transactions
select is_empty($$select 1 from public.transactions where id = '00000000-0000-0000-0000-0000000000d1'$$, 'a transaction deleted 31 days ago is gone');
select isnt_empty($$select 1 from public.transactions where id = '00000000-0000-0000-0000-0000000000d2'$$, 'a transaction deleted 29 days ago stays');
select isnt_empty($$select 1 from public.transactions where id = '00000000-0000-0000-0000-0000000000d3'$$, 'a live transaction stays');

-- Plan items
select is_empty($$select 1 from public.plan_items where id = '00000000-0000-0000-0000-0000000000e1'$$, 'a removed item in a closed period is gone');
select isnt_empty($$select 1 from public.plan_items where id = '00000000-0000-0000-0000-0000000000e2'$$, 'a removed item in an open period stays, so the sync doesn''t bring it back');
select is_empty($$select 1 from public.plan_items where id = '00000000-0000-0000-0000-0000000000e3'$$, 'an item the sync took out is gone');
select isnt_empty($$select 1 from public.plan_items where id = '00000000-0000-0000-0000-0000000000e4'$$, 'an item removed 29 days ago stays');
select isnt_empty($$select 1 from public.plan_items where id = '00000000-0000-0000-0000-0000000000e5'$$, 'a live item stays');

-- Links
select is(
  (select plan_item_id from public.transactions where id = '00000000-0000-0000-0000-0000000000d4'),
  null,
  'a live expense linked to a purged item stays, with only the link emptied'
);

-- Running it again finds nothing.
select results_eq(
  'select transactions_purged, plan_items_purged from public.purge_deleted_rows()',
  $$values (0, 0)$$,
  'a second run purges nothing'
);

-- Users can't call it, and it's scheduled daily.
select ok(
  not has_function_privilege('authenticated', 'public.purge_deleted_rows()', 'execute'),
  'logged-in users can''t run the purge'
);
select is(
  (select schedule from cron.job where jobname = 'purge-deleted-rows'),
  '0 19 * * *',
  'scheduled daily at 19:00 UTC (3:00 AM Manila)'
);

select * from finish();
rollback;
