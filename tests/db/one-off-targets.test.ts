import { describe, expect, it } from "vitest";
import { signUpUser, type TestUser } from "./helpers";

// One-off targets (owner, Dec 1): a one-off like "Gift ₱5,000" isn't ticked.
// Expenses count toward it with "Counts toward" (transactions.plan_item_id),
// as many as needed, in any category. 20261201100000_one_off_targets.sql.

const CHECK_VIOLATION = "23514";
const FOREIGN_KEY = "23503";

type Setup = {
  user: TestUser;
  /** Jan 15–29, 2027. */
  periodId: string;
  /** Feb 15–27, 2027: another open period. */
  laterId: string;
  category: Record<string, string>;
  /** A Gift ₱5,000 one-off in Jan 15's period. */
  gift: string;
  /** A Meralco bill item in Jan 15's period. */
  billItem: string;
};

async function setUp(): Promise<Setup> {
  const user = await signUpUser();
  const insert = async (table: string, row: Record<string, unknown>) => {
    const { data, error } = await user.client.from(table).insert(row).select("id").single();
    if (error) throw new Error(`Couldn't create ${table}: ${error.message}`);
    return data.id as string;
  };
  const budgetId = await insert("budgets", { name: "Main budget", frequency: "semi_monthly", pay_day_1: 15, pay_day_2: 30 });
  const periodId = await insert("budget_periods", { budget_id: budgetId, start_date: "2027-01-15", end_date: "2027-01-29", pay_slot: "payday_1" });
  const laterId = await insert("budget_periods", { budget_id: budgetId, start_date: "2027-02-15", end_date: "2027-02-27", pay_slot: "payday_1" });
  const { data: categories } = await user.client.from("categories").select("id, name");
  const category = Object.fromEntries(categories!.map((c) => [c.name, c.id]));
  const bill = await insert("recurring_bills", {
    budget_id: budgetId, name: "Meralco", amount: 250_000, category_id: category.Bills, frequency: "monthly", due_day: 20, pay_slot: "payday_1",
  });
  const gift = await insert("plan_items", { period_id: periodId, name: "Gift", category_id: category.Gifts, planned_amount: 500_000, origin: "one_off" });
  const billItem = await insert("plan_items", {
    period_id: periodId, name: "Meralco", category_id: category.Bills, planned_amount: 250_000, origin: "recurring", bill_id: bill,
  });
  return { user, periodId, laterId, category, gift, billItem };
}

/** An expense in Jan 15's period, optionally counting toward a plan item. */
const addExpense = (s: Setup, fields: Record<string, unknown> = {}) =>
  s.user.client
    .from("transactions")
    .insert({ period_id: s.periodId, category_id: s.category.Gifts, type: "expense", amount: 120_000, date: "2027-01-20", ...fields })
    .select("id")
    .single();

const paidAt = async (s: Setup, item: string) =>
  (await s.user.client.from("plan_items").select("paid_at").eq("id", item).single()).data!.paid_at;

describe("one-off targets: what counts toward them", () => {
  it("several expenses, in any category, count toward a one-off, which never gets ticked", async () => {
    const s = await setUp();
    expect((await addExpense(s, { plan_item_id: s.gift })).error).toBeNull();
    expect((await addExpense(s, { plan_item_id: s.gift, category_id: s.category.Meals, amount: 60_000 })).error).toBeNull();
    const { data } = await s.user.client.from("transactions").select("amount").eq("plan_item_id", s.gift);
    expect(data!.reduce((sum, t) => sum + t.amount, 0)).toBe(180_000);
    expect(await paidAt(s, s.gift)).toBeNull();
  });

  it("editing an expense can link it to a one-off, and unlink it", async () => {
    const s = await setUp();
    const { data: row } = await addExpense(s);
    expect((await s.user.client.from("transactions").update({ plan_item_id: s.gift }).eq("id", row!.id)).error).toBeNull();
    expect((await s.user.client.from("transactions").update({ plan_item_id: null }).eq("id", row!.id)).error).toBeNull();
  });

  it("deleting and restoring a linked expense doesn't tick the one-off", async () => {
    const s = await setUp();
    const { data: row } = await addExpense(s, { plan_item_id: s.gift });
    await s.user.client.from("transactions").update({ deleted_at: new Date().toISOString() }).eq("id", row!.id);
    await s.user.client.from("transactions").update({ deleted_at: null }).eq("id", row!.id);
    expect(await paidAt(s, s.gift)).toBeNull();
  });
});

describe("one-off targets: what's refused", () => {
  it("a one-off in another period", async () => {
    const s = await setUp();
    const { error } = await addExpense(s, { period_id: s.laterId, date: "2027-02-20", plan_item_id: s.gift });
    expect(error?.code).toBe(CHECK_VIOLATION);
  });

  it("moving a linked expense to another period without unlinking it", async () => {
    const s = await setUp();
    const { data: row } = await addExpense(s, { plan_item_id: s.gift });
    const { error } = await s.user.client.from("transactions").update({ period_id: s.laterId, date: "2027-02-20" }).eq("id", row!.id);
    expect(error?.code).toBe(CHECK_VIOLATION);
  });

  it("income counting toward a one-off", async () => {
    const s = await setUp();
    const { error } = await addExpense(s, { type: "income", category_id: s.category.Income, plan_item_id: s.gift });
    expect(error?.code).toBe(CHECK_VIOLATION);
  });

  it("a removed one-off", async () => {
    const s = await setUp();
    await s.user.client.from("plan_items").update({ deleted_at: new Date().toISOString() }).eq("id", s.gift);
    expect((await addExpense(s, { plan_item_id: s.gift })).error?.code).toBe(CHECK_VIOLATION);
  });

  it("editing an expense to point at a bill item (only Mark paid links those)", async () => {
    const s = await setUp();
    const { data: row } = await addExpense(s);
    const { error } = await s.user.client.from("transactions").update({ plan_item_id: s.billItem }).eq("id", row!.id);
    expect(error?.code).toBe(CHECK_VIOLATION);
  });

  it("someone else's one-off", async () => {
    const a = await setUp();
    const b = await setUp();
    expect((await addExpense(b, { plan_item_id: a.gift })).error?.code).toBe(FOREIGN_KEY);
  });
});
