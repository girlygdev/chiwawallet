"use server";

import { z } from "zod";
import { chargedFor, loadCardCharges } from "@/lib/card-charges";
import { firstDayOf, getOrCreatePeriod, loadEarlyStarts } from "@/lib/budget-periods";
import { type EarlyPay, loadEarlyPay } from "@/lib/early-pay";
import { isActiveOn, receivedSourceIds, sourcePayday } from "@/lib/income";
import { type AccountKind, accountBalances } from "@/lib/accounts";
import { formatPeso } from "@/lib/money";
import { type EarlyStarts, type PaySchedule, type PaySlot, scheduleFromBudget, todayInManila } from "@/lib/periods";
import { debtLeft, debtPaid, debtPaymentSplit, type DebtTerms } from "@/lib/debts";
import { type CategoryBudget, categoryBudgets, itemDueOn } from "@/lib/plan";
import { potBalance, potBalanceAfter } from "@/lib/pots";
import { requireAppUser } from "@/lib/require-app-user";
import { createClient } from "@/lib/supabase/server";
import {
  type BudgetGroup,
  type CategoryChoice,
  recentCategories,
  topCategories,
  type TransactionRow,
} from "@/lib/transactions";
import { SOMETHING_WRONG, toFieldErrors } from "@/lib/validation/field-errors";
import {
  type IncomeFormInput,
  incomeSchemaFor,
  type SavingsFormInput,
  savingsSchemaFor,
  type TransactionFormInput,
  transactionSchemaFor,
} from "@/lib/validation/transaction";

// The add sheet's Expense, Income and Savings tabs (activity.md §3, week-3-tasks.md 3c,
// 3d; week-4-tasks.md 4e). RLS limits every query to the user's own rows; the checks here are
// for clear messages and for rules the database can't know (system categories
// aren't offered, and income always uses the Income one).

/** How many of the user's latest expenses decide "most used" (owner, Nov 23). */
const RECENT_EXPENSES = 200;
/** Tiles shown before More. */
const TOP_TILES = 5;
/** The picker's RECENT row (activity.md §4). */
const RECENT_TILES = 4;

export type SheetCategory = CategoryChoice & { icon: string; color: string };

/** A source card on the Income tab. */
export type SheetSource = {
  id: string;
  name: string;
  /** Expected each payday, in centavos; picking the card fills it in. */
  amount: number;
  /** This period's payday, or the next one it pays on; null if none ahead. */
  payday: { date: string; thisPeriod: boolean } | null;
  /** Already logged this period (or counted by onboarding, plan review 3.14). */
  received: boolean;
};

export type AddSheetData = {
  /** Manila "YYYY-MM-DD", the latest date allowed. */
  today: string;
  /** The first period's first day, the earliest date allowed. */
  firstPeriodStart: string;
  schedule: PaySchedule;
  /** Periods that started early (Task D2), so a date's period is found the same way as on the server. */
  early: EarlyStarts;
  /** `start` is its payday; `firstDay` is the day it began, earlier if it started early. */
  currentPeriod: { start: string; end: string; firstDay: string };
  /** This period's live rows, for the impact line. */
  periodRows: Pick<TransactionRow, "type" | "amount" | "deleted_at" | "card_id">[];
  /** The Income tab's cards: sources paying today, oldest first. */
  sources: SheetSource[];
  /** Every offerable category, best first; the grid shows the first five. */
  categories: SheetCategory[];
  topCount: number;
  /** The picker's RECENT row, newest first. */
  recentIds: string[];
  /** The budget's 50/30/20 percentages, for the picker's section headings. */
  targets: Record<BudgetGroup, number>;
  /** The Savings tab's pot cards (4e), oldest first. */
  pots: SheetPot[];
  /** Each offered category's budget and spending this period, for "Food budget: ₱2,580 left" (5h-2). */
  budgets: Record<string, CategoryBudget>;
  /** To a debt's choices (6d-2): debts not paid off, oldest first. */
  debts: SheetDebt[];
  /** "Paid with" on the Expense tab (8b-3): every credit card, closed ones too (an old purchase may be on one). */
  cards: SheetCard[];
  /** "Paid with" and "Received in" (task 2d): every account with its balance, removed ones too. */
  accounts: SheetAccountChoice[];
  /** "Counts toward" on the Expense tab (Dec 1): the current period's one-off items. */
  oneOffs: SheetOneOff[];
  /** Paid early (Nov 28): the next payday's sources not logged yet, while within 5 days of it. */
  earlyPay: EarlyPay | null;
};

/** An account in "Paid with" and "Received in" (task 2d). */
export type SheetAccountChoice = {
  id: string;
  name: string;
  kind: AccountKind;
  /** accountBalances(): what it holds now. */
  balance: number;
  /** Removed accounts aren't offered, except on a row already on one. */
  removed: boolean;
};

/**
 * Every account with its balance (task 2d), removed ones too (an old row may
 * be on one), by name. Balances come from every row on an account and every
 * transfer, never stored.
 */
async function loadSheetAccounts(): Promise<SheetAccountChoice[]> {
  const supabase = await createClient();
  const [accounts, rows, transfers] = await Promise.all([
    supabase.from("accounts").select("id, name, kind, starting_balance, started_on, removed_at").order("name"),
    supabase.from("transactions").select("account_id, type, amount, card_id, deleted_at").not("account_id", "is", null).is("deleted_at", null),
    supabase.from("transfers").select("from_account_id, to_account_id, amount"),
  ]);
  for (const result of [accounts, rows, transfers]) {
    if (result.error) throw new Error(`Couldn't load your accounts: ${result.error.message}`, { cause: result.error });
  }
  if (accounts.data!.length === 0) return [];
  // The type strings are the four transaction types (check constraint).
  const balances = accountBalances(null, accounts.data!, rows.data as Parameters<typeof accountBalances>[2], transfers.data!);
  return accounts.data!.map((a) => ({
    id: a.id,
    name: a.name,
    // The check constraint allows only these.
    kind: a.kind as AccountKind,
    balance: balances.accounts[a.id] ?? 0,
    removed: a.removed_at != null,
  }));
}

/**
 * "Paid with" or "Received in" (task 2d): the account must be one of the
 * user's (RLS hides anyone else's) and not removed. A row already on a
 * removed account can keep it when edited. The database checks it too.
 */
async function checkAccount(
  accountId: string | null,
  editingId: string | null,
): Promise<{ fieldErrors: { accountId: string } } | { formError: string } | null> {
  if (accountId == null) return null;
  const supabase = await createClient();
  const { data: account, error } = await supabase.from("accounts").select("removed_at").eq("id", accountId).maybeSingle();
  if (error) return fail("load account", error);
  if (!account) return { fieldErrors: { accountId: "Pick Cash or one of your accounts." } };
  if (account.removed_at == null) return null;
  if (editingId) {
    const { data: row, error: rowError } = await supabase.from("transactions").select("account_id").eq("id", editingId).maybeSingle();
    if (rowError) return fail("load the transaction", rowError);
    if (row?.account_id === accountId) return null;
  }
  return { fieldErrors: { accountId: "That account was removed. Pick Cash or another account." } };
}

/** A card in "Paid with" (8b-3). */
export type SheetCard = {
  id: string;
  name: string;
  /** cardBalance(): what's owed now, below ₱0 for a credit. */
  balance: number;
  /** Closed cards aren't offered, except on a purchase already on one. */
  closed: boolean;
};

/** A debt card on To a debt (6d-2). */
export type SheetDebt = {
  id: string;
  name: string;
  /** What's left to pay; the most a payment can be. */
  left: number;
  /** This period's unpaid scheduled payment, which a payment pays first. */
  scheduled: { amount: number; due: string | null } | null;
};

/** A pot card on the Savings tab (activity.md §3 Savings). */
export type SheetPot = {
  id: string;
  name: string;
  icon: string;
  color: string;
  /** Worked out from transactions, never stored (potBalance). */
  balance: number;
  target_amount: number | null;
  is_locked: boolean;
  /** This period's unpaid planned deposit ("Planned ₱2,000", 6d-1); empty in loadSheetPots(). */
  planned: number | null;
};

/** Everything the sheet needs, for both tabs; called when it opens. */
export async function getAddSheetData(): Promise<AddSheetData> {
  const { budget } = await requireAppUser();
  const supabase = await createClient();
  const today = todayInManila(new Date());
  const period = await getOrCreatePeriod(supabase, budget, today);

  const [categories, recent, rows, sources, first, pots, budgetItems, potItems, earlyPay, early, oneOffs, accounts] = await Promise.all([
    supabase.from("categories").select("id, name, kind, budget_group, system_key, icon, color, default_budget"),
    supabase
      .from("transactions")
      .select("category_id")
      .eq("type", "expense")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(RECENT_EXPENSES),
    supabase
      .from("transactions")
      .select("type, amount, deleted_at, card_id, income_source_id, category_id, plan_item_id, plan_item:plan_items(deleted_at)")
      .eq("period_id", period.id)
      .is("deleted_at", null),
    supabase
      .from("income_sources")
      .select("id, name, amount, pay_slot, start_date, end_date")
      .eq("budget_id", budget.id)
      .order("created_at", { ascending: true }),
    firstPeriodStart(budget.id),
    loadSheetPots(),
    // This period's spending budget items, removed ones included (5h-2).
    supabase
      .from("plan_items")
      .select("category_id, planned_amount, deleted_at")
      .eq("period_id", period.id)
      .eq("origin", "recurring")
      .is("income_source_id", null)
      .is("bill_id", null)
      .is("pot_id", null)
      .is("debt_id", null),
    // This period's unpaid planned deposits, for "Planned ₱2,000" (6d-1).
    supabase
      .from("plan_items")
      .select("pot_id, planned_amount")
      .eq("period_id", period.id)
      .not("pot_id", "is", null)
      .is("deleted_at", null)
      .is("paid_at", null),
    loadEarlyPay(supabase, budget, today),
    loadEarlyStarts(supabase, budget.id),
    loadOneOffs(period.id),
    loadSheetAccounts(),
  ]);
  for (const result of [categories, recent, rows, sources, budgetItems, potItems]) {
    if (result.error) throw new Error(`Couldn't load the add sheet: ${result.error.message}`, { cause: result.error });
  }

  // Newest first: the query orders by created_at.
  const latestIds = recent.data!.map((r) => r.category_id);
  const schedule = scheduleFromBudget(budget);
  const received = receivedSourceIds(
    rows.data!,
    // The column's check constraint allows only the three pay slots.
    { start: period.start_date, paySlot: period.pay_slot as PaySlot, first_pay_received: period.first_pay_received },
    sources.data!,
    schedule,
  );

  return {
    today,
    firstPeriodStart: first ?? period.start_date,
    schedule,
    early,
    currentPeriod: { start: period.start_date, end: period.end_date, firstDay: firstDayOf(period) },
    // The generated types say `string`; the column's check constraint allows
    // only the four transaction types.
    periodRows: rows.data! as AddSheetData["periodRows"],
    sources: sources
      .data!.filter((s) => isActiveOn(s, today))
      .map((s) => ({
        id: s.id,
        name: s.name,
        amount: s.amount,
        payday: sourcePayday(s, schedule, today, early),
        received: received.has(s.id),
      })),
    categories: topCategories(categories.data!, latestIds, Infinity),
    topCount: TOP_TILES,
    recentIds: recentCategories(categories.data!, latestIds, RECENT_TILES).map((c) => c.id),
    targets: { needs: budget.needs_pct, wants: budget.wants_pct, savings_debt: budget.savings_debt_pct },
    pots: pots.map((p) => ({ ...p, planned: potItems.data!.find((i) => i.pot_id === p.id)?.planned_amount ?? null })),
    ...(await loadSheetDebts(period, schedule)),
    earlyPay,
    oneOffs,
    accounts,
    budgets: categoryBudgets(
      categories.data!,
      budgetItems.data!,
      // Payments through a plan item (Mark paid, Counts toward) count there, as
      // on the Plan, unless the item was removed (unlinkRemoved(), Dec 1).
      rows.data!.filter(
        (r) => r.type === "expense" && (r.plan_item_id == null || (r.plan_item as unknown as { deleted_at: string | null } | null)?.deleted_at != null),
      ),
    ),
  };
}

/**
 * The user's debts that aren't paid off, with what's left and this
 * period's unpaid scheduled payment (6d-2), for To a debt; and every credit
 * card with its balance, for "Paid with" (8b-3).
 */
async function loadSheetDebts(
  period: { id: string; start_date: string; end_date: string; pay_slot: string },
  schedule: PaySchedule,
): Promise<{ debts: SheetDebt[]; cards: SheetCard[] }> {
  const supabase = await createClient();
  const [debts, payments, items, charges] = await Promise.all([
    supabase
      .from("debts")
      .select("id, name, total_amount, payment_type, num_payments, payment_amount, first_due_date, due_day, pay_slot, paid_off_at")
      .order("created_at"),
    supabase
      .from("transactions")
      .select("debt_id, amount, deleted_at")
      .eq("type", "debt_payment")
      .not("debt_id", "is", null)
      .is("deleted_at", null),
    supabase
      .from("plan_items")
      .select("debt_id, planned_amount")
      .eq("period_id", period.id)
      .eq("origin", "recurring")
      .not("debt_id", "is", null)
      .is("deleted_at", null)
      .is("paid_at", null),
    // A card's purchases, for its balance (8b-2).
    loadCardCharges(supabase),
  ]);
  for (const result of [debts, payments, items]) {
    if (result.error) throw new Error(`Couldn't load debts: ${result.error.message}`, { cause: result.error });
  }
  const current = { start: period.start_date, end: period.end_date, paySlot: period.pay_slot as PaySlot };
  // A payment to a card has the card as its debt_id, so `paid` counts it.
  const paidOn = (id: string) => debtPaid(payments.data!.filter((p) => p.debt_id === id));
  const cards = debts
    .data!.filter((d) => d.payment_type === "card")
    .map((d) => ({
      id: d.id,
      name: d.name,
      balance: d.total_amount + chargedFor(d, charges) - paidOn(d.id),
      closed: d.paid_off_at != null,
    }));
  const sheetDebts = debts
    .data!.map((d) => {
      const terms = { ...d, payment_type: d.payment_type as DebtTerms["payment_type"] };
      const item = items.data!.find((i) => i.debt_id === d.id);
      return {
        id: d.id,
        name: d.name,
        left: debtLeft({ ...d, paid: paidOn(d.id), charged: chargedFor(d, charges) }),
        scheduled: item
          ? {
              amount: item.planned_amount,
              due: itemDueOn(
                { bill_id: null, pot_id: null, needed_by: null, debt_id: d.id, origin: "recurring" },
                { period: current, schedule, debt: terms },
              ),
            }
          : null,
      };
    })
    .filter((d) => d.left > 0);
  return { debts: sheetDebts, cards };
}

/** The user's pots with their balances, for the Savings tab and its checks. */
async function loadSheetPots(): Promise<SheetPot[]> {
  const supabase = await createClient();
  const [pots, rows] = await Promise.all([
    supabase
      .from("savings_pots")
      .select("id, name, icon, color, starting_balance, target_amount, is_locked")
      .order("created_at")
      .order("name"),
    supabase
      .from("transactions")
      .select("pot_id, amount, deleted_at")
      .eq("type", "savings")
      .not("pot_id", "is", null)
      .is("deleted_at", null),
  ]);
  for (const result of [pots, rows]) {
    if (result.error) throw new Error(`Couldn't load pots: ${result.error.message}`, { cause: result.error });
  }
  return pots.data!.map(({ starting_balance, ...pot }) => ({
    ...pot,
    planned: null,
    balance: potBalance(
      { starting_balance },
      rows.data!.filter((r) => r.pot_id === pot.id),
    ),
  }));
}

export type SaveExpenseResult = {
  ok?: true;
  /** The new row, for the toast and its Undo. */
  saved?: { id: string; amount: number };
  formError?: string;
  fieldErrors?: Partial<Record<keyof TransactionFormInput, string>>;
};

export async function saveExpense(input: TransactionFormInput): Promise<SaveExpenseResult> {
  return writeExpense(input, null);
}

/** Edit transaction (activity.md fix #6): the same checks as adding. */
export async function updateExpense(id: string, input: TransactionFormInput): Promise<SaveExpenseResult> {
  return writeExpense(input, id);
}

/** Adds an expense, or changes expense `id` when given. */
async function writeExpense(input: TransactionFormInput, id: string | null): Promise<SaveExpenseResult> {
  const { budget } = await requireAppUser();
  const supabase = await createClient();
  const today = todayInManila(new Date());
  const first = (await firstPeriodStart(budget.id)) ?? today;

  // Validated again here with the same schema the sheet uses.
  const parsed = transactionSchemaFor({ today, firstPeriodStart: first }).safeParse(input);
  if (!parsed.success) return { fieldErrors: toFieldErrors<TransactionFormInput>(parsed.error.issues) };
  const values = parsed.data;
  if (values.type !== "expense") return { formError: SOMETHING_WRONG };
  const notEditable = await checkEditable(id, "expense");
  if (notEditable) return notEditable;

  // The category must be one the sheet offers: the user's own, an expense
  // category, and not a system one (Savings pot and Extra debt payment are
  // expense categories, so the database would accept them).
  const { data: category, error: categoryError } = await supabase
    .from("categories")
    .select("kind, system_key")
    .eq("id", values.categoryId)
    .maybeSingle();
  if (categoryError) return fail("load category", categoryError);
  if (!category || category.kind !== "expense" || category.system_key != null) {
    return { fieldErrors: { categoryId: "Pick a category." } };
  }
  const cardProblem = await checkCard(values.cardId, id);
  if (cardProblem) return cardProblem;
  const accountProblem = await checkAccount(values.accountId, id);
  if (accountProblem) return accountProblem;

  try {
    // The period that contains the date, created if it's the first entry there.
    // A changed date can move the row to another period.
    const period = await getOrCreatePeriod(supabase, budget, values.date);
    const countsToward = await countsTowardFor(values.planItemId, period.id, id);
    if (countsToward.problem) return countsToward.problem;
    const fields = {
      period_id: period.id,
      category_id: values.categoryId,
      amount: values.amount,
      date: values.date,
      note: values.note,
      // Cash is null; switching back to cash clears it.
      card_id: values.cardId,
      // "Paid with" an account (task 2d); never with a card (the schema and database check).
      account_id: values.accountId,
      // "Counts toward" (Dec 1); left out to keep a Mark paid link as it is.
      ...(countsToward.value !== undefined ? { plan_item_id: countsToward.value } : {}),
    };
    const { data, error } = await (id
      ? supabase.from("transactions").update(fields).eq("id", id).is("deleted_at", null)
      : supabase.from("transactions").insert({ ...fields, type: "expense" })
    )
      .select("id, amount")
      .single();
    if (error) return fail(id ? "update expense" : "save expense", error);
    return { ok: true, saved: data };
  } catch (error) {
    return fail("find period", error as Error);
  }
}

/**
 * "Paid with" (8b-3): the card must be one of the user's credit cards (RLS
 * hides anyone else's) and open. A purchase already on a closed card can
 * keep it when edited. The database checks card_id points at a card too.
 */
async function checkCard(cardId: string | null, editingId: string | null): Promise<SaveExpenseResult | null> {
  if (cardId == null) return null;
  const supabase = await createClient();
  const { data: card, error } = await supabase
    .from("debts")
    .select("payment_type, paid_off_at")
    .eq("id", cardId)
    .maybeSingle();
  if (error) return fail("load card", error);
  const pickAgain = { fieldErrors: { cardId: "Pick Cash or one of your cards." } };
  if (!card || card.payment_type !== "card") return pickAgain;
  if (card.paid_off_at == null) return null;
  if (editingId) {
    const { data: row, error: rowError } = await supabase.from("transactions").select("card_id").eq("id", editingId).maybeSingle();
    if (rowError) return fail("load the transaction", rowError);
    if (row?.card_id === cardId) return null;
  }
  return { fieldErrors: { cardId: "That card is closed. Pick Cash or another card." } };
}

/** A one-off target (Dec 1): no source, bill, pot or debt, and not a budget or starter line. */
function isOneOffTarget(item: {
  origin: string;
  income_source_id: string | null;
  bill_id: string | null;
  pot_id: string | null;
  debt_id: string | null;
}): boolean {
  return !item.income_source_id && !item.bill_id && !item.pot_id && !item.debt_id && item.origin !== "recurring" && item.origin !== "starter";
}

/**
 * "Counts toward" (Dec 1): what to save in plan_item_id. Undefined leaves it
 * as it is: an expense made by Mark paid on a bill keeps its link (the sheet
 * doesn't offer the picker for those). Otherwise the picked item must be a
 * live one-off in the expense's own period. The database checks it too.
 */
async function countsTowardFor(
  planItemId: string | null,
  periodId: string,
  editingId: string | null,
): Promise<{ value?: string | null; problem?: SaveExpenseResult }> {
  const supabase = await createClient();
  if (editingId) {
    const { data: row, error } = await supabase
      .from("transactions")
      .select("plan_item:plan_items(origin, income_source_id, bill_id, pot_id, debt_id)")
      .eq("id", editingId)
      .maybeSingle();
    if (error) return { problem: fail("load the transaction", error) };
    // At most one plan item per row.
    const linked = row?.plan_item as unknown as Parameters<typeof isOneOffTarget>[0] | null;
    if (linked && !isOneOffTarget(linked)) return {};
  }
  if (planItemId == null) return { value: null };
  const { data: item, error } = await supabase
    .from("plan_items")
    .select("period_id, origin, income_source_id, bill_id, pot_id, debt_id, deleted_at")
    .eq("id", planItemId)
    .maybeSingle();
  if (error) return { problem: fail("load the one-off item", error) };
  if (!item || item.deleted_at != null || !isOneOffTarget(item) || item.period_id !== periodId) {
    return { problem: { fieldErrors: { planItemId: "Pick a one-off item from this payday's plan, or none." } } };
  }
  return { value: planItemId };
}

/** A one-off on "Counts toward" (Dec 1), with what's been spent toward it so far. */
export type SheetOneOff = { id: string; name: string; planned: number; spent: number };

/** A period's live one-off targets, oldest first, with what's been spent toward each. */
async function loadOneOffs(periodId: string): Promise<SheetOneOff[]> {
  const supabase = await createClient();
  const { data: items, error } = await supabase
    .from("plan_items")
    .select("id, name, planned_amount, origin, income_source_id, bill_id, pot_id, debt_id")
    .eq("period_id", periodId)
    .is("deleted_at", null)
    .order("created_at");
  if (error) throw new Error(`Couldn't load the one-off items: ${error.message}`, { cause: error });
  const targets = items.filter(isOneOffTarget);
  if (targets.length === 0) return [];
  const { data: spent, error: spentError } = await supabase
    .from("transactions")
    .select("plan_item_id, amount")
    .in(
      "plan_item_id",
      targets.map((t) => t.id),
    )
    .eq("type", "expense")
    .is("deleted_at", null);
  if (spentError) throw new Error(`Couldn't load the one-off spending: ${spentError.message}`, { cause: spentError });
  return targets.map((t) => ({
    id: t.id,
    name: t.name,
    planned: t.planned_amount,
    spent: spent.filter((s) => s.plan_item_id === t.id).reduce((sum, s) => sum + s.amount, 0),
  }));
}

export type SaveIncomeResult = {
  ok?: true;
  saved?: { id: string; amount: number };
  formError?: string;
  fieldErrors?: Partial<Record<keyof IncomeFormInput, string>>;
};

export async function saveIncome(input: IncomeFormInput): Promise<SaveIncomeResult> {
  return writeIncome(input, null);
}

export async function updateIncome(id: string, input: IncomeFormInput): Promise<SaveIncomeResult> {
  return writeIncome(input, id);
}

/** Adds income, or changes income `id` when given. */
async function writeIncome(input: IncomeFormInput, id: string | null): Promise<SaveIncomeResult> {
  const { budget } = await requireAppUser();
  const supabase = await createClient();
  const today = todayInManila(new Date());
  const first = (await firstPeriodStart(budget.id)) ?? today;
  // Paid early (Nov 28): the next payday is allowed while it's offered. The
  // row being edited doesn't count as logged, so an early row stays editable.
  const early = await loadEarlyPay(supabase, budget, today, id);

  const parsed = incomeSchemaFor({ today, firstPeriodStart: first, earlyPayday: early?.payday ?? null }).safeParse(input);
  if (!parsed.success) return { fieldErrors: toFieldErrors<IncomeFormInput>(parsed.error.issues) };
  const values = parsed.data;
  const notEditable = await checkEditable(id, "income");
  if (notEditable) return notEditable;
  const accountProblem = await checkAccount(values.accountId, id);
  if (accountProblem) return accountProblem;
  // A future date is only for a source due that payday and not logged yet:
  // no one-time income, and no second early pay from the same source.
  if (values.date > today && !early?.sources.some((s) => s.id === values.incomeSourceId)) {
    return { fieldErrors: { date: "Only pay that's due on your next payday and not logged yet can be saved early." } };
  }

  // A source must be one of this budget's, and not ended before the date.
  if (values.incomeSourceId) {
    const { data: source, error } = await supabase
      .from("income_sources")
      .select("budget_id, end_date")
      .eq("id", values.incomeSourceId)
      .maybeSingle();
    if (error) return fail("load income source", error);
    if (!source || source.budget_id !== budget.id || (source.end_date != null && source.end_date < values.date)) {
      return { fieldErrors: { source: "Pick where it's from." } };
    }
  }

  // Income always goes in the locked Income category (plan review 3.4).
  const { data: category, error: categoryError } = await supabase
    .from("categories")
    .select("id")
    .eq("system_key", "income")
    .maybeSingle();
  if (categoryError) return fail("load the Income category", categoryError);
  if (!category) return fail("find the Income category", { message: "missing system category" });

  try {
    const period = await getOrCreatePeriod(supabase, budget, values.date);
    const fields = {
      period_id: period.id,
      category_id: category.id,
      amount: values.amount,
      date: values.date,
      note: values.note,
      income_source_id: values.incomeSourceId,
      // "Received in" (task 2d): Cash is null.
      account_id: values.accountId,
    };
    const { data, error } = await (id
      ? supabase.from("transactions").update(fields).eq("id", id).is("deleted_at", null)
      : supabase.from("transactions").insert({ ...fields, type: "income" })
    )
      .select("id, amount")
      .single();
    if (error) return fail(id ? "update income" : "save income", error);
    return { ok: true, saved: data };
  } catch (error) {
    return fail("find period", error as Error);
  }
}

export type SaveSavingsResult = {
  ok?: true;
  /**
   * The new row; `amount` is signed (a withdrawal is negative). A move
   * (6d-1) also has `ids` (both rows, for Undo) and `toPotName`; a deposit
   * that ticked off the pot's planned item has `tickedOff`.
   */
  saved?: { id: string; amount: number; ids?: string[]; toPotName?: string; tickedOff?: boolean; debtName?: string };
  formError?: string;
  fieldErrors?: Partial<Record<keyof SavingsFormInput, string>>;
};

export async function saveSavings(input: SavingsFormInput): Promise<SaveSavingsResult> {
  return writeSavings(input, null);
}

export async function updateSavings(id: string, input: SavingsFormInput): Promise<SaveSavingsResult> {
  return writeSavings(input, id);
}

/**
 * To a pot, from a pot, or pot to pot (the Transfer tab, 4e, 6d-1), or
 * changes savings row `id` (a deposit or withdrawal; moves aren't edited
 * as one). Checked here, for clear messages: the pots are the user's, a
 * locked pot takes deposits only (the database refuses it too), and nothing
 * can take out more than a pot holds.
 * - A deposit when the pot has an unpaid planned item in that period pays
 *   it through mark_plan_item_paid() (6a): one step, linked and ticked.
 * - A move is a withdrawal and a deposit in one insert, so both save or
 *   neither does.
 */
async function writeSavings(input: SavingsFormInput, id: string | null): Promise<SaveSavingsResult> {
  const { budget } = await requireAppUser();
  const supabase = await createClient();
  const today = todayInManila(new Date());
  const first = (await firstPeriodStart(budget.id)) ?? today;

  const parsed = savingsSchemaFor({ today, firstPeriodStart: first }).safeParse(input);
  if (!parsed.success) return { fieldErrors: toFieldErrors<SavingsFormInput>(parsed.error.issues) };
  const values = parsed.data;
  const notEditable = await checkEditable(id, "savings");
  if (notEditable) return notEditable;

  if (values.direction === "debt") {
    if (id) return { formError: SOMETHING_WRONG };
    return payDebt(budget, values.debtId!, values.amount, values.date);
  }

  const pots = await loadSheetPots();
  const pot = pots.find((p) => p.id === values.potId);
  if (!pot) return { fieldErrors: { potId: "Pick a pot." } };
  if (values.direction === "move") {
    if (id) return { formError: SOMETHING_WRONG };
    const to = pots.find((p) => p.id === values.toPotId);
    if (!to) return { fieldErrors: { toPotId: "Pick the pot to move it to." } };
    if (pot.is_locked) return { fieldErrors: { potId: `${pot.name} is locked: deposits only.` } };
    if (values.amount > pot.balance) return { fieldErrors: { amount: `${pot.name} only has ${formatPeso(pot.balance)}.` } };
  }
  if (values.amount < 0) {
    if (pot.is_locked) return { fieldErrors: { potId: `${pot.name} is locked: deposits only.` } };
    // Editing a row already counted in the balance: take its old amount out first.
    const old = id ? await savingsAmount(id, pot.id) : 0;
    if (potBalanceAfter(pot.balance, values.amount, old) < 0) {
      return {
        fieldErrors: { amount: `${pot.name} only has ${formatPeso(potBalanceAfter(pot.balance, 0, old))}.` },
      };
    }
  }

  // Savings always go in the locked Savings pot category (activity.md fix #4).
  const { data: category, error: categoryError } = await supabase
    .from("categories")
    .select("id")
    .eq("system_key", "savings_pot")
    .maybeSingle();
  if (categoryError) return fail("load the Savings pot category", categoryError);
  if (!category) return fail("find the Savings pot category", { message: "missing system category" });

  try {
    const period = await getOrCreatePeriod(supabase, budget, values.date);
    const fields = {
      period_id: period.id,
      category_id: category.id,
      amount: values.amount,
      date: values.date,
      pot_id: values.potId,
    };

    if (values.direction === "move") {
      // A withdrawal and a deposit, one statement: both or neither.
      const { data, error } = await supabase
        .from("transactions")
        .insert([
          { ...fields, type: "savings", amount: -values.amount },
          { ...fields, type: "savings", pot_id: values.toPotId },
        ])
        .select("id, amount");
      if (error) return fail("move between pots", error);
      const toPotName = pots.find((p) => p.id === values.toPotId)!.name;
      return { ok: true, saved: { id: data[0].id, amount: values.amount, ids: data.map((r) => r.id), toPotName } };
    }

    if (!id && values.direction === "add") {
      // This period's planned deposit to the pot, if it isn't paid yet.
      const { data: planned, error: plannedError } = await supabase
        .from("plan_items")
        .select("id")
        .eq("period_id", period.id)
        .eq("pot_id", values.potId)
        .is("deleted_at", null)
        .is("paid_at", null)
        .limit(1)
        .maybeSingle();
      if (plannedError) return fail("load the planned deposit", plannedError);
      if (planned) {
        const { data: paidId, error: payError } = await supabase.rpc("mark_plan_item_paid", {
          target_item: planned.id,
          paid_on: values.date,
          paid_amount: values.amount,
        });
        // 55000: its period is closed; save a plain deposit instead.
        if (!payError) return { ok: true, saved: { id: paidId, amount: values.amount, tickedOff: true } };
        if (payError.code !== "55000") return fail("pay the planned deposit", payError);
      }
    }

    const { data, error } = await (id
      ? supabase.from("transactions").update(fields).eq("id", id).is("deleted_at", null)
      : supabase.from("transactions").insert({ ...fields, type: "savings" })
    )
      .select("id, amount")
      .single();
    if (error) return fail(id ? "update savings" : "save savings", error);
    return { ok: true, saved: data };
  } catch (error) {
    return fail("find period", error as Error);
  }
}

/**
 * To a debt (6d-2, debts.md §5): a payment of `amount` on a debt, dated
 * `date`, no more than what's left. If a scheduled payment is due unpaid in
 * that period, the money pays it first through mark_plan_item_paid() (Debt
 * payment, Needs); the rest is an extra payment (Extra debt payment,
 * Savings & debt payoff), which ticks off a planned extra if there is one.
 * If the extra part fails after the scheduled part saved, the scheduled
 * part is soft-deleted again, so it's all or nothing.
 */
async function payDebt(
  budget: { id: string } & Parameters<typeof getOrCreatePeriod>[1],
  debtId: string,
  amount: number,
  date: string,
): Promise<SaveSavingsResult> {
  const supabase = await createClient();
  const [debt, payments, extraCategory, charges] = await Promise.all([
    supabase.from("debts").select("id, name, total_amount, paid_off_at, payment_type").eq("id", debtId).maybeSingle(),
    supabase.from("transactions").select("amount, deleted_at").eq("type", "debt_payment").eq("debt_id", debtId).is("deleted_at", null),
    supabase.from("categories").select("id").eq("system_key", "extra_debt").maybeSingle(),
    loadCardCharges(supabase),
  ]);
  for (const result of [debt, payments, extraCategory]) {
    if (result.error) return fail("load debt", result.error);
  }
  if (!debt.data) return { fieldErrors: { debtId: "Pick a debt." } };
  if (!extraCategory.data) return fail("find the Extra debt payment category", { message: "missing system category" });
  const left = debtLeft({ ...debt.data, paid: debtPaid(payments.data!), charged: chargedFor(debt.data, charges) });
  if (left <= 0) return { fieldErrors: { debtId: `${debt.data.name} is paid off.` } };
  if (amount > left) return { fieldErrors: { amount: `Only ${formatPeso(left)} left on ${debt.data.name}.` } };

  try {
    const period = await getOrCreatePeriod(supabase, budget, date);
    // This period's unpaid scheduled payment and planned extra, if any.
    const { data: items, error: itemsError } = await supabase
      .from("plan_items")
      .select("id, origin, planned_amount")
      .eq("period_id", period.id)
      .eq("debt_id", debtId)
      .is("deleted_at", null)
      .is("paid_at", null);
    if (itemsError) return fail("load the debt's plan items", itemsError);
    const scheduled = items.find((i) => i.origin === "recurring");
    const plannedExtra = items.find((i) => i.origin !== "recurring");
    const split = debtPaymentSplit(amount, scheduled?.planned_amount ?? null);

    const ids: string[] = [];
    const undo = async () => {
      if (ids.length) await supabase.from("transactions").update({ deleted_at: new Date().toISOString() }).in("id", ids);
    };
    const payItem = async (itemId: string, part: number) => {
      const { data, error } = await supabase.rpc("mark_plan_item_paid", { target_item: itemId, paid_on: date, paid_amount: part });
      if (error) throw error;
      ids.push(data);
    };

    try {
      if (scheduled && split.scheduled > 0) await payItem(scheduled.id, split.scheduled);
      if (split.extra > 0) {
        if (plannedExtra) {
          await payItem(plannedExtra.id, split.extra);
        } else {
          const { data, error } = await supabase
            .from("transactions")
            .insert({
              period_id: period.id,
              category_id: extraCategory.data.id,
              type: "debt_payment",
              amount: split.extra,
              date,
              debt_id: debtId,
            })
            .select("id")
            .single();
          if (error) throw error;
          ids.push(data.id);
        }
      }
    } catch (error) {
      await undo();
      return fail("pay debt", error as { message: string });
    }
    return { ok: true, saved: { id: ids[0], amount, ids, debtName: debt.data.name } };
  } catch (error) {
    return fail("find period", error as Error);
  }
}

/** Undo after a pot-to-pot move: soft-deletes both rows (6d-1). */
export async function undoTransfer(ids: string[]): Promise<{ ok?: true; formError?: string }> {
  await requireAppUser();
  if (ids.length === 0 || ids.length > 2 || !ids.every((i) => z.uuid().safeParse(i).success)) return { formError: SOMETHING_WRONG };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transactions")
    .update({ deleted_at: new Date().toISOString() })
    .in("id", ids)
    .is("deleted_at", null)
    .select("id");
  if (error) return fail("undo the move", error);
  if (data.length === 0) return { formError: "That move was already removed." };
  return { ok: true };
}

/** A savings row's saved amount, if it belongs to `potId` (else 0). */
async function savingsAmount(id: string, potId: string): Promise<number> {
  const supabase = await createClient();
  const { data } = await supabase.from("transactions").select("amount, pot_id").eq("id", id).maybeSingle();
  return data && data.pot_id === potId ? data.amount : 0;
}

/**
 * Soft-deletes a row: Undo after adding, and Delete transaction
 * (delete-pattern.md level 1). Only `deleted_at` changes, so restoring is exact.
 */
export async function undoTransaction(id: string): Promise<{ ok?: true; formError?: string }> {
  await requireAppUser();
  if (!z.uuid().safeParse(id).success) return { formError: SOMETHING_WRONG };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transactions")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id");
  if (error) return fail("undo", error);
  if (data.length === 0) return { formError: "That entry was already removed." };
  return { ok: true };
}

/** Delete transaction: the same soft delete as Undo after adding. */
export async function deleteTransaction(id: string): Promise<{ ok?: true; formError?: string }> {
  return undoTransaction(id);
}

/** Undo after Delete transaction: clears `deleted_at`. */
export async function restoreTransaction(id: string): Promise<{ ok?: true; formError?: string }> {
  await requireAppUser();
  if (!z.uuid().safeParse(id).success) return { formError: SOMETHING_WRONG };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transactions")
    .update({ deleted_at: null })
    .eq("id", id)
    .not("deleted_at", "is", null)
    .select("id");
  if (error) return fail("restore", error);
  if (data.length === 0) return { formError: "That entry is already back." };
  return { ok: true };
}

/** A row in Edit transaction, with its period for the impact line. */
export type EditingTransaction = {
  id: string;
  type: "expense" | "income" | "savings";
  /** Signed for savings: a withdrawal is negative. */
  amount: number;
  date: string;
  note: string | null;
  categoryId: string;
  incomeSourceId: string | null;
  /** Savings rows only: the pot. */
  potId: string | null;
  /** Expenses only: the card it was paid with (8b-3), null for cash. */
  cardId: string | null;
  /** The account it was paid from or went into (task 2d), null for Cash. */
  accountId: string | null;
  /** Expenses only: the one-off it counts toward (Dec 1), or null. */
  planItemId: string | null;
  /** Made by Mark paid on a bill, pot or debt: "Counts toward" is hidden and the link kept. */
  markedPaid: boolean;
  /** Expenses only: the row's period's one-offs, for "Counts toward". */
  oneOffs: SheetOneOff[];
  /** The source's name and amount, in case it no longer pays (no card in the list). */
  source: { name: string; amount: number } | null;
  /** `firstDay`: the day it began, earlier than `start` if it started early (Task D2). */
  period: { start: string; end: string; firstDay: string };
  /** The row's period, including the row as it is now. */
  periodRows: Pick<TransactionRow, "type" | "amount" | "deleted_at" | "card_id">[];
};

/** Loads a row for Edit transaction; null if it's gone or can't be edited here. */
export async function getEditTransaction(id: string): Promise<EditingTransaction | null> {
  await requireAppUser();
  if (!z.uuid().safeParse(id).success) return null;
  const supabase = await createClient();
  const { data: row, error } = await supabase
    .from("transactions")
    .select(
      "id, type, amount, card_id, account_id, plan_item_id, date, note, category_id, income_source_id, pot_id, period_id, source:income_sources(name, amount), period:budget_periods(start_date, end_date, started_early_on), plan_item:plan_items(origin, income_source_id, bill_id, pot_id, debt_id)",
    )
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(`Couldn't load the transaction: ${error.message}`, { cause: error });
  if (!row) return null;
  // Debt payments get their sheet in Week 5. A savings row whose pot was
  // deleted has nothing to move between, so it stays as it is.
  const editable = row.type === "expense" || row.type === "income" || (row.type === "savings" && row.pot_id != null);
  if (!editable) return null;

  const [{ data: rows, error: rowsError }, oneOffs] = await Promise.all([
    supabase.from("transactions").select("type, amount, deleted_at, card_id").eq("period_id", row.period_id).is("deleted_at", null),
    row.type === "expense" ? loadOneOffs(row.period_id) : Promise.resolve([]),
  ]);
  if (rowsError) throw new Error(`Couldn't load the period: ${rowsError.message}`, { cause: rowsError });

  // Each row has exactly one period, at most one source and one plan item.
  const period = row.period as unknown as { start_date: string; end_date: string; started_early_on: string | null };
  const source = row.source as unknown as { name: string; amount: number } | null;
  const planItem = row.plan_item as unknown as Parameters<typeof isOneOffTarget>[0] | null;
  // Paid with Mark paid on a bill, pot or debt: that link stays, and the
  // sheet hides "Counts toward" (Dec 1).
  const markedPaid = planItem != null && !isOneOffTarget(planItem);
  return {
    id: row.id,
    type: row.type as EditingTransaction["type"],
    amount: row.amount,
    date: row.date,
    note: row.note,
    categoryId: row.category_id,
    incomeSourceId: row.income_source_id,
    potId: row.pot_id,
    cardId: row.type === "expense" ? row.card_id : null,
    planItemId: planItem != null && !markedPaid ? row.plan_item_id : null,
    markedPaid,
    oneOffs,
    accountId: row.account_id,
    source,
    period: { start: period.start_date, end: period.end_date, firstDay: firstDayOf(period) },
    periodRows: rows as EditingTransaction["periodRows"],
  };
}

/**
 * For an update: the row must still exist, not be deleted, and be of the
 * type being saved (the sheet can't change a row's type). Returns an error
 * result to send back, or null when it's fine (or `id` is null: adding).
 */
async function checkEditable(
  id: string | null,
  type: "expense" | "income" | "savings",
): Promise<{ formError: string } | null> {
  if (id == null) return null;
  if (!z.uuid().safeParse(id).success) return { formError: SOMETHING_WRONG };
  const supabase = await createClient();
  const { data, error } = await supabase.from("transactions").select("type, deleted_at").eq("id", id).maybeSingle();
  if (error) return fail("load the transaction", error);
  if (!data || data.deleted_at != null) return { formError: "This transaction was deleted." };
  if (data.type !== type) return { formError: SOMETHING_WRONG };
  return null;
}

/** The budget's earliest period start, or null if it has none yet. */
async function firstPeriodStart(budgetId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("budget_periods")
    .select("start_date")
    .eq("budget_id", budgetId)
    .order("start_date", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Couldn't load the first period: ${error.message}`, { cause: error });
  return data?.start_date ?? null;
}

function fail(what: string, error: { code?: string; message: string }) {
  console.error(`activity: couldn't ${what}`, error.code, error.message);
  return { formError: SOMETHING_WRONG };
}
