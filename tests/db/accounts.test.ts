import { describe, expect, it } from "vitest";
import { anonClient, signUpUser, type TestUser } from "./helpers";

// Accounts and transfers (owner, Dec 1; task 2a). Debit cards and e-wallets
// hold their own money, separate from Cash. Cash is "no account" (null), as
// with credit cards. 20261201110000_accounts.sql.

const PERMISSION_DENIED = "42501";
const CHECK_VIOLATION = "23514";
const UNIQUE_VIOLATION = "23505";
const FOREIGN_KEY_VIOLATION = "23503";

/** Today in Manila, "YYYY-MM-DD", the way the database works it out. */
function manilaDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(d);
}

type Setup = {
  user: TestUser;
  budgetId: string;
  /** Nov 15–29, 2026. */
  periodId: string;
  category: Record<string, string>;
};

async function setUp(): Promise<Setup> {
  const user = await signUpUser();
  const insert = async (table: string, row: Record<string, unknown>) => {
    const { data, error } = await user.client.from(table).insert(row).select("id").single();
    if (error) throw new Error(`Couldn't create ${table}: ${error.message}`);
    return data.id as string;
  };
  const budgetId = await insert("budgets", { name: "Main budget", frequency: "semi_monthly", pay_day_1: 15, pay_day_2: 30 });
  const periodId = await insert("budget_periods", { budget_id: budgetId, start_date: "2026-11-15", end_date: "2026-11-29", pay_slot: "payday_1" });
  const { data: categories } = await user.client.from("categories").select("id, name");
  return { user, budgetId, periodId, category: Object.fromEntries(categories!.map((c) => [c.name, c.id])) };
}

async function addAccount(s: Setup, row: Record<string, unknown> = {}) {
  const { data, error } = await s.user.client
    .from("accounts")
    .insert({ name: "BPI", kind: "debit", ...row })
    .select()
    .single();
  if (error) throw new Error(`Couldn't add the account: ${error.message}`);
  return data;
}

const expense = (s: Setup, fields: Record<string, unknown> = {}) =>
  s.user.client
    .from("transactions")
    .insert({ period_id: s.periodId, category_id: s.category.Meals, type: "expense", amount: 18_000, date: "2026-11-20", ...fields })
    .select("id, account_id")
    .single();

const transfer = (s: Setup, fields: Record<string, unknown>) =>
  s.user.client
    .from("transfers")
    .insert({ amount: 200_000, date: "2026-11-20", ...fields })
    .select()
    .single();

const remove = (s: Setup, id: string) =>
  s.user.client.from("accounts").update({ removed_at: new Date().toISOString() }).eq("id", id);

describe("accounts", () => {
  it("adds a debit card or e-wallet with a starting balance, started today (Manila)", async () => {
    const s = await setUp();
    const bpi = await addAccount(s, { starting_balance: 1_000_000 });
    const gcash = await addAccount(s, { name: "GCash", kind: "ewallet" });
    expect(bpi).toMatchObject({ name: "BPI", kind: "debit", starting_balance: 1_000_000, started_on: manilaDate(), removed_at: null });
    // "Balance (if any)": ₱0 when left out.
    expect(gcash.starting_balance).toBe(0);
  });

  it("refuses a negative balance, another kind, an empty or long name, and the name Cash", async () => {
    const s = await setUp();
    for (const row of [
      { starting_balance: -1 },
      { kind: "credit" },
      { name: "  " },
      { name: "x".repeat(41) },
      { name: " cash " },
    ]) {
      const { error } = await s.user.client.from("accounts").insert({ name: "BPI", kind: "debit", ...row });
      expect(error?.code, JSON.stringify(row)).toBe(CHECK_VIOLATION);
    }
  });

  it("names are unique per user ignoring case, but a removed account's name can be used again", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    expect((await s.user.client.from("accounts").insert({ name: " bpi", kind: "debit" })).error?.code).toBe(UNIQUE_VIOLATION);
    await remove(s, bpi.id);
    await addAccount(s, { name: "BPI" });
  });

  it("the start day and owner can't be set or changed", async () => {
    const s = await setUp();
    expect((await s.user.client.from("accounts").insert({ name: "BPI", kind: "debit", started_on: "2026-01-01" })).error?.code).toBe(
      PERMISSION_DENIED,
    );
    const bpi = await addAccount(s);
    expect((await s.user.client.from("accounts").update({ started_on: "2026-01-01" }).eq("id", bpi.id)).error?.code).toBe(PERMISSION_DENIED);
  });

  it("an account with money moved through it can't be deleted, only removed; an unused one can", async () => {
    const s = await setUp();
    const used = await addAccount(s);
    const unused = await addAccount(s, { name: "GCash", kind: "ewallet" });
    await expense(s, { account_id: used.id });
    expect((await s.user.client.from("accounts").delete().eq("id", used.id)).error?.code).toBe(FOREIGN_KEY_VIOLATION);
    expect((await remove(s, used.id)).error).toBeNull();
    expect((await s.user.client.from("accounts").delete().eq("id", unused.id)).error).toBeNull();
  });
});

describe("transactions.account_id", () => {
  it("expenses, income, savings and debt payments can each use an account; empty is Cash", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    const { data: pots } = await s.user.client.from("savings_pots").select("id").limit(1);
    const { data: debt } = await s.user.client
      .from("debts")
      .insert({ name: "Loan", total_amount: 1_200_000, payment_type: "installments", num_payments: 3, payment_amount: 400_000, first_due_date: "2026-11-25" })
      .select("id")
      .single();
    expect((await expense(s, { account_id: bpi.id })).data!.account_id).toBe(bpi.id);
    expect((await expense(s)).data!.account_id).toBeNull();
    expect((await expense(s, { type: "income", category_id: s.category.Income, account_id: bpi.id })).error).toBeNull();
    expect((await expense(s, { type: "savings", category_id: s.category["Savings pot"], pot_id: pots![0].id, account_id: bpi.id })).error).toBeNull();
    expect((await expense(s, { type: "debt_payment", category_id: s.category["Debt payment"], debt_id: debt!.id, account_id: bpi.id })).error).toBeNull();
  });

  it("a credit card purchase uses no account, but a payment to the card can come from one", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    const { data: card } = await s.user.client
      .from("debts")
      .insert({ name: "BPI card", total_amount: 0, payment_type: "card", due_day: 5, pay_slot: "payday_2" })
      .select("id")
      .single();
    expect((await expense(s, { card_id: card!.id, account_id: bpi.id })).error?.code).toBe(CHECK_VIOLATION);
    const payment = await expense(s, { type: "debt_payment", category_id: s.category["Debt payment"], debt_id: card!.id, account_id: bpi.id });
    expect(payment.error).toBeNull();
  });

  it("a removed account can't be picked again, but rows already on it can still be edited", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    const { data: row } = await expense(s, { account_id: bpi.id });
    await remove(s, bpi.id);
    expect((await expense(s, { account_id: bpi.id })).error?.code).toBe(CHECK_VIOLATION);
    expect((await s.user.client.from("transactions").update({ amount: 20_000 }).eq("id", row!.id)).error).toBeNull();
  });
});

describe("recurring_bills.account_id", () => {
  const bill = (s: Setup, fields: Record<string, unknown> = {}) =>
    s.user.client
      .from("recurring_bills")
      .insert({
        budget_id: s.budgetId, name: "Meralco", amount: 250_000, category_id: s.category.Bills, frequency: "monthly", due_day: 20, pay_slot: "payday_1",
        ...fields,
      })
      .select("id, account_id")
      .single();

  it("a bill can be paid from an account, and Mark paid takes the money from it", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    const { data: b } = await bill(s, { account_id: bpi.id });
    const { data: item } = await s.user.client
      .from("plan_items")
      .insert({ period_id: s.periodId, name: "Meralco", category_id: s.category.Bills, planned_amount: 250_000, origin: "recurring", bill_id: b!.id })
      .select("id")
      .single();
    const { data: paymentId, error } = await s.user.client.rpc("mark_plan_item_paid", { target_item: item!.id, paid_on: "2026-11-20", paid_amount: 250_000 });
    expect(error).toBeNull();
    const { data: payment } = await s.user.client.from("transactions").select("account_id").eq("id", paymentId).single();
    expect(payment!.account_id).toBe(bpi.id);
  });

  it("can't be on an account and a credit card at once", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    const { data: card } = await s.user.client
      .from("debts")
      .insert({ name: "BPI card", total_amount: 0, payment_type: "card", due_day: 5, pay_slot: "payday_2" })
      .select("id")
      .single();
    expect((await bill(s, { account_id: bpi.id, card_id: card!.id })).error?.code).toBe(CHECK_VIOLATION);
  });

  it("removing or deleting the account moves its bills back to Cash", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    const gcash = await addAccount(s, { name: "GCash", kind: "ewallet" });
    const { data: onBpi } = await bill(s, { account_id: bpi.id });
    const { data: onGcash } = await bill(s, { name: "Globe", account_id: gcash.id });
    await remove(s, bpi.id);
    await s.user.client.from("accounts").delete().eq("id", gcash.id);
    const { data } = await s.user.client.from("recurring_bills").select("id, account_id").in("id", [onBpi!.id, onGcash!.id]);
    expect(data!.map((b) => b.account_id)).toEqual([null, null]);
    // And a removed account can't be picked for a bill.
    expect((await bill(s, { name: "PLDT", account_id: bpi.id })).error?.code).toBe(CHECK_VIOLATION);
  });
});

describe("transfers", () => {
  it("moves money between any two accounts, Cash included (empty)", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    const gcash = await addAccount(s, { name: "GCash", kind: "ewallet" });
    for (const [from, to] of [
      [bpi.id, gcash.id],
      [gcash.id, null],
      [null, gcash.id],
    ]) {
      const { data, error } = await transfer(s, { from_account_id: from, to_account_id: to, note: "Cash in" });
      expect(error).toBeNull();
      expect(data).toMatchObject({ from_account_id: from, to_account_id: to, amount: 200_000 });
    }
  });

  it("refuses the same account twice, Cash to Cash, ₱0, and a future date", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    expect((await transfer(s, { from_account_id: bpi.id, to_account_id: bpi.id })).error?.code).toBe(CHECK_VIOLATION);
    expect((await transfer(s, { from_account_id: null, to_account_id: null })).error?.code).toBe(CHECK_VIOLATION);
    expect((await transfer(s, { from_account_id: bpi.id, amount: 0 })).error?.code).toBe(CHECK_VIOLATION);
    expect((await transfer(s, { from_account_id: bpi.id, date: manilaDate(1) })).error?.code).toBe(CHECK_VIOLATION);
    expect((await transfer(s, { from_account_id: bpi.id, date: manilaDate() })).error).toBeNull();
  });

  it("a removed account can't be used in a new transfer; old ones stay", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    const { data: old } = await transfer(s, { from_account_id: bpi.id });
    await remove(s, bpi.id);
    expect((await transfer(s, { to_account_id: bpi.id })).error?.code).toBe(CHECK_VIOLATION);
    expect((await s.user.client.from("transfers").update({ note: "ATM" }).eq("id", old!.id)).error).toBeNull();
  });

  it("can be edited and deleted", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    const { data: t } = await transfer(s, { from_account_id: bpi.id });
    expect((await s.user.client.from("transfers").update({ amount: 150_000 }).eq("id", t!.id)).error).toBeNull();
    expect((await s.user.client.from("transfers").delete().eq("id", t!.id)).error).toBeNull();
  });
});

describe("accounts and transfers: other users", () => {
  it("can't see, change or delete someone else's accounts and transfers", async () => {
    const a = await setUp();
    const b = await setUp();
    const bpi = await addAccount(a);
    const { data: t } = await transfer(a, { from_account_id: bpi.id });
    expect((await b.user.client.from("accounts").select("id").eq("id", bpi.id)).data).toEqual([]);
    expect((await b.user.client.from("transfers").select("id").eq("id", t!.id)).data).toEqual([]);
    await b.user.client.from("accounts").update({ name: "Mine" }).eq("id", bpi.id);
    await b.user.client.from("accounts").delete().eq("id", bpi.id);
    await b.user.client.from("transfers").delete().eq("id", t!.id);
    expect((await a.user.client.from("accounts").select("name").eq("id", bpi.id).single()).data!.name).toBe("BPI");
    expect((await a.user.client.from("transfers").select("id").eq("id", t!.id)).data).toHaveLength(1);
  });

  it("can't use someone else's account on a transaction, bill or transfer", async () => {
    const a = await setUp();
    const b = await setUp();
    const bpi = await addAccount(a);
    expect((await expense(b, { account_id: bpi.id })).error?.code).toBe(FOREIGN_KEY_VIOLATION);
    expect((await transfer(b, { from_account_id: bpi.id })).error?.code).toBe(FOREIGN_KEY_VIOLATION);
  });

  it("anonymous visitors can't read or add any", async () => {
    const anon = anonClient();
    expect((await anon.from("accounts").insert({ name: "BPI", kind: "debit" })).error?.code).toBe(PERMISSION_DENIED);
    expect((await anon.from("transfers").select("id")).error?.code).toBe(PERMISSION_DENIED);
  });
});

describe("mark_plan_item_paid: Paid from (task 2d-2)", () => {
  const potItem = async (s: Setup) => {
    const { data: pots } = await s.user.client.from("savings_pots").select("id").limit(1);
    const { data: item } = await s.user.client
      .from("plan_items")
      .insert({ period_id: s.periodId, name: "Emergency", category_id: s.category["Savings pot"], planned_amount: 200_000, origin: "recurring", pot_id: pots![0].id })
      .select("id")
      .single();
    return item!.id as string;
  };
  const pay = (s: Setup, item: string, paid_from?: string) =>
    s.user.client.rpc("mark_plan_item_paid", { target_item: item, paid_on: "2026-11-20", paid_amount: 200_000, ...(paid_from ? { paid_from } : {}) });
  const accountOf = async (s: Setup, id: string) =>
    (await s.user.client.from("transactions").select("account_id").eq("id", id).single()).data!.account_id;

  it("a pot deposit or debt payment takes the money from the account picked", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    const { data: id, error } = await pay(s, await potItem(s), bpi.id);
    expect(error).toBeNull();
    expect(await accountOf(s, id)).toBe(bpi.id);
  });

  it("without one, it's Cash, as before", async () => {
    const s = await setUp();
    const { data: id } = await pay(s, await potItem(s));
    expect(await accountOf(s, id)).toBeNull();
  });

  it("refuses a removed account, and leaves the item unpaid", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    await remove(s, bpi.id);
    const item = await potItem(s);
    expect((await pay(s, item, bpi.id)).error?.code).toBe(CHECK_VIOLATION);
    expect((await s.user.client.from("plan_items").select("paid_at").eq("id", item).single()).data!.paid_at).toBeNull();
  });
});

describe("transfer fees (task 2e)", () => {
  it("new users get a Bank fees category in Needs", async () => {
    const s = await setUp();
    const { data } = await s.user.client.from("categories").select("kind, budget_group, icon, system_key").eq("name", "Bank fees").single();
    expect(data).toEqual({ kind: "expense", budget_group: "needs", icon: "landmark", system_key: null });
  });

  it("a transfer can link its fee, an expense from the same user", async () => {
    const s = await setUp();
    const bpi = await addAccount(s);
    const { data: fee } = await expense(s, { category_id: s.category["Bank fees"], amount: 1_500, account_id: bpi.id });
    const { data, error } = await transfer(s, { from_account_id: bpi.id, fee_transaction_id: fee!.id });
    expect(error).toBeNull();
    expect(data!.fee_transaction_id).toBe(fee!.id);
    // One fee per transfer.
    expect((await transfer(s, { from_account_id: bpi.id, fee_transaction_id: fee!.id })).error?.code).toBe(UNIQUE_VIOLATION);
  });

  it("can't link someone else's transaction as a fee", async () => {
    const a = await setUp();
    const b = await setUp();
    const { data: fee } = await expense(a, { amount: 1_500 });
    const bBpi = await addAccount(b);
    expect((await transfer(b, { from_account_id: bBpi.id, fee_transaction_id: fee!.id })).error?.code).toBe(FOREIGN_KEY_VIOLATION);
  });
});
