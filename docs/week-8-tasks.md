# Week 8 tasks

The Week 8 checklist in `mvp-brief.md` broken into one-session tasks. Tick tasks here as they're done; tick the brief's checkbox when its whole group is done.

**Week 8 is done when:** the app installs on both your phones and the two-user RLS test passes.

The rest of Week 8 was planned Dec 2 (8c–8l below).

## Tasks

- [x] **8a. Install as an app (PWA).** Brief item 1. Built early, Nov 27:
  - [x] Manifest and a 1024px Apple icon, for sharp launch screens (`e661a3d`).
  - [x] Serwist service worker (static files only, never pages or data), the `/offline` page, and the iPhone install hint on the Dashboard (`d19612c`).
  - [x] **Your check on both phones:** Confirmed by the owner, Dec 2. reinstall; the icons are sharp; airplane mode shows "You're offline"; Safari on the iPhone shows the hint. Then tick the brief's first Week 8 item.
- [x] **8b. Credit cards as revolving debts (owner, Nov 27).** Not in the brief's checklist; added because a card's balance grows with every purchase, which the other debt types can't show. Decisions:
  - Purchases are **expenses "paid with" the card**: spending (budgets, 50/30/20) the day you buy, no cash leaves, the card's balance goes up.
  - The card's **payment** is cash leaving but not spending again.
  - The plan's card payment defaults to the **full balance** (today's, no statement cut-off) and Mark paid asks how much ("it varies").
  - A card with charges or payments can't be deleted, only closed. No card numbers, limits or bank details.
  - [x] **8b-1. Data and math.** Done Nov 27; migration pushed live. Migration `20261127100000_credit_cards.sql`: `debts.payment_type` `card` (with `due_day`, `pay_slot`; may start at ₱0; can't change type), `transactions.card_id` (on expenses; filled in by the database on payments to a card; only points to a card). `cardBalance()` in `lib/debts.ts`; `signedAmount()`, `periodTotals().cashOut`, `dashboardNumbers()`, `carryOver()` and `spentSplit()` count cards. No screens yet; the Debts page leaves cards out until 8b-2.
  - [x] **8b-2. Add a card and see it.** Done Nov 27 (checked in a browser on local Supabase, 390 and 1280px). `card-form.tsx` with `cardSchema`, `addCard`/`updateCard`; the Kind choice in the debt sheet; `CreditCard` on Debts; `lib/cards.ts` (`cardNextPayment()`, `cardCharged()`, `cardOwedText()`), `lib/card-charges.ts`; `isPaidOff()`, `debtLeft()` and `debtsSummary()` know cards. Spec: debts.md §8. New debt → Credit card (name, balance today, due day, which payday pays it); the card on the Debts page ("₱8,400 owed · Next payment Dec 5 · ₱3,200 charged this period"); Edit card; Close card instead of Delete once it has history. Also handle cards in: `debtsSummary()` (Total owed), the More page's debts line, Plan a debt payment and Give leftover a job.
  - [x] **8b-3. Paid with card.** "Paid with" in the add sheet's Expense tab (cash or a card), its impact line, a "· BPI card" tag in Activity and Recent activity, editing it. Done Nov 27 (checked in a browser on local Supabase, 390 and 1280px). `cardId` in `transactionSchemaFor()`, `checkCard()` in the save, `cards` in the sheet's data, `cardImpactLine()`, `displayAmount()`, the card tag in `rowLabels()`. Spec: debts.md §8.
  - [x] **8b-4. Paying it.** The card payment on the Plan in the payday that pays it (full balance, kept in step until edited), Mark paid asking how much, Due this period, Safe to spend and the Paydays overview. Done Nov 27 (checked in a browser on local Supabase, 390 and 1280px). `generatePlan()` plans cards (`cardDueInPeriod()`, `cardNextDue()`, `PlanSources.today`); `planSummary()` leaves card payments out of the 50/30/20 split (owner: option A); Mark paid on the Debts card. Spec: debts.md §8.

### The rest of Week 8 (planned Dec 2, owner)

Decisions, Dec 2:
- Budget settings join Week 8 as 8l (not in the brief's list; needed for real use).
- Reminders are hidden until push notifications (v1.1), per settings.md fix #3.
- Claude drafts the Privacy Notice and Terms from `legal.md`; the owner reviews them before they ship.
- "Contact us about your data" and the Privacy Notice use **girlygado.dev@gmail.com**.
- `fflate` is approved for the export zip.
- Turnstile: load Cloudflare's script directly, no package (Claude's default; say if you want a package).

- [x] **8c. Settings: Profile.** Done Dec 2 (lint, typecheck, unit tests and build pass; not checked in a browser: local Supabase was off). `signInMethods()` in `lib/profiles.ts`, `profileSchema`; `updateDisplayName()` and `sendPasswordEmail()` in `settings/actions.ts`; `profile-card.tsx`, `settings-nav.tsx`, `settings-section.tsx`; `/settings/profile`; More's profile card. Change password is an emailed link (owner). settings.md §1. The desktop Settings page gets its section layout (section menu, one card per section); phones get a Profile page from More (fix #4).
  - Edit "What should we call you?" (`profiles.display_name`), Zod on the server, saves on its own with a toast.
  - Email with a "Verified" tag, and "Contact us to change your email" (fix #6).
  - **Change password:** sends the existing reset email, or a logged-in form; decide when building.
  - "Signed in with email · Google not connected" from the auth identities.
  - Appearance (the theme switch) also shows here. Reminders stay hidden.
- [x] **8d. Privacy Notice and Terms.** Done Dec 2 (lint, typecheck, unit tests and build pass; both pages served and checked for all 9 sections; the Settings card wasn't seen in a browser). Wording in `lib/legal-content.ts` (Claude's draft, **owner to review**), `legal-page.tsx`; `lastUpdated()`, `consentLine()`, `PRIVACY_EMAIL` in `lib/legal.ts`; Settings › Privacy & data; More › Privacy & account. Owner, Dec 2: controller "Girly Gado"; deleted items purged after 30 days (8d-2); "Erased right away. Copies in our monthly backups are removed within 30 days."; version stays `2026-11-14`; keep 15-day replies and 72-hour breach notice.
- [x] **8d-2. 30-day purge (owner, Dec 2: option a).** Done Dec 2 (applied to local Supabase; 14 pgTAP checks and the 356 database tests pass). Migration `20261202100000_purge_deleted.sql`; test `supabase/tests/purge_deleted.test.sql`. Removed-by-hand plan items in open periods wait until the period closes (the sync's markers); Privacy §6 says so (owner). **Before deploying:** `npx supabase db push`. A migration with a daily `pg_cron` job that permanently deletes `transactions` and `plan_items` whose `deleted_at` is over 30 days old, as the Privacy Notice promises. Check what points at them first (transfers' fee link, Mark paid's transaction). Database test first.
- [ ] **8e. Export my data (CSV).** settings.md §3. A Route Handler that reads only the user's rows (RLS) and streams a zip with `fflate` (new dependency, approved). Pesos with two decimals, `YYYY-MM-DD` dates, a UTF-8 BOM. Must include accounts, each transaction's account, and transfers with their fees (note, Dec 1). The sheet on phones, a dialog on desktop.
- [ ] **8f. Delete my account.** settings.md §4, level 3 of the delete pattern (type DELETE).
  - A migration with `delete_my_account()` (security definer, deletes only `auth.uid()`'s auth user, which cascades to every table), so the `service_role` key isn't needed. Database test: user A can't delete user B.
  - "You'll lose" counts, the Export link, and Keep my account with focus.
  - Decide fix #1 (the leaving reason: store without a user ID, or drop it) and fix #2 (the backups line) before building.
  - The confirmation email waits for Resend (8h). Hidden for the demo account (8i).
- [ ] **8g. RLS sweep.** One database test that lists every table in `public` and checks that RLS is on, and that user A can't read, insert, update or delete user B's rows. The per-table tests already exist; this catches a table added without them. Brief item.
- [ ] **8h. Resend SMTP and Turnstile.** Brief item.
  - Resend: set up the sending domain and Supabase Auth's custom SMTP (dashboard steps, written down here when done). Then 8f's confirmation email.
  - Turnstile on sign-up, log in and forgot password, in the spot the forms already leave above the main button. Supabase Auth's captcha setting checks the token. New variable `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (in `.env.example`); the secret goes in the Supabase dashboard only.
- [ ] **8i. Demo account.** Brief item. Two parts:
  - [ ] **8i-1. Seed and Try the demo.** A seed script with a made-up version of the owner's plan, `profiles.is_demo`, and the **Try the demo** button on log in. Name "Juan (demo)" (system-pages.md).
  - [ ] **8i-2. Demo limits and reset.** The demo banner and Exit demo; no Delete account; export allowed. A scheduled reset that restores the seed.
- [ ] **8j. Keep Supabase awake.** A GitHub Actions cron that pings Supabase every few days (free projects pause after a week idle). Can share a workflow with 8i-2's reset. Brief item.
- [ ] **8l. Budget settings.** settings.md §2. Budget name, frequency, paydays, week start, Carry over and Ask me on payday, the split read-only. Changing paydays keeps the current period, starts the new schedule at the next payday, and rebuilds future periods with their one-off and assigned items moved over, after a confirmation ("3 future plans will be rebuilt"). Tests first for the rebuild. Probably split in two when we get there (the simple fields, then changing paydays).
- [ ] **8k. Live check.** Push, then go through Settings, export, the legal pages, sign-up with Turnstile and the demo on your phone and desktop.
