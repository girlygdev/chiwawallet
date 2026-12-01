import { describe, expect, it } from "vitest";
import { incomeSchemaFor, savingsSchemaFor, transactionSchemaFor } from "@/lib/validation/transaction";

const FOOD = "3f1c2a4e-8b7d-4c6a-9e5f-1a2b3c4d5e6f";
const SALARY = "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d";
const CARD = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";

const schema = transactionSchemaFor({ today: "2026-11-20", firstPeriodStart: "2026-11-15" });
const valid = { type: "expense", amount: "180", categoryId: FOOD, date: "2026-11-20", note: "" };

function errorsFor(input: Record<string, unknown>) {
  const result = schema.safeParse({ ...valid, ...input });
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((i) => [i.path[0], i.message]));
}

describe("transactionSchemaFor", () => {
  it("turns the typed amount into centavos and an empty note into null", () => {
    expect(schema.parse({ ...valid, amount: "₱1,240.50" })).toEqual({
      type: "expense",
      amount: 124_050,
      categoryId: FOOD,
      date: "2026-11-20",
      note: null,
      incomeSourceId: null,
      cardId: null,
      planItemId: null,
      accountId: null,
    });
  });

  it("trims the note", () => {
    expect(schema.parse({ ...valid, note: "  Lunch " }).note).toBe("Lunch");
  });

  it("keeps income's source, or null for one-time income", () => {
    const income = { ...valid, type: "income", amount: "25,000" };
    expect(schema.parse({ ...income, incomeSourceId: SALARY }).incomeSourceId).toBe(SALARY);
    expect(schema.parse({ ...income, incomeSourceId: "" }).incomeSourceId).toBeNull();
  });

  it("needs an amount above ₱0", () => {
    expect(errorsFor({ amount: "" }).amount).toBe("Enter an amount, like 180.");
    expect(errorsFor({ amount: "abc" }).amount).toBe("Enter an amount, like 180.");
    expect(errorsFor({ amount: "0" }).amount).toBe("Enter an amount above ₱0.");
    expect(errorsFor({ amount: "-50" }).amount).toBe("Enter an amount above ₱0.");
  });

  it("only takes expense or income for now", () => {
    expect(errorsFor({ type: "savings" }).type).toBeDefined();
    expect(errorsFor({ type: "debt_payment" }).type).toBeDefined();
  });

  it("needs a category", () => {
    expect(errorsFor({ categoryId: "" }).categoryId).toBe("Pick a category.");
  });

  it("allows today and the first period's first day", () => {
    expect(errorsFor({ date: "2026-11-20" })).toEqual({});
    expect(errorsFor({ date: "2026-11-15" })).toEqual({});
  });

  it("refuses future dates, dates before the first period, and dates that don't exist", () => {
    expect(errorsFor({ date: "2026-11-21" }).date).toBe("Pick today or an earlier day.");
    expect(errorsFor({ date: "2026-11-14" }).date).toBe("Pick Nov 15 or later, when your first period starts.");
    expect(errorsFor({ date: "2026-02-30" }).date).toBe("Pick a valid date.");
    expect(errorsFor({ date: "" }).date).toBe("Pick a valid date.");
  });

  it("keeps the note to 100 characters", () => {
    expect(errorsFor({ note: "a".repeat(100) })).toEqual({});
    expect(errorsFor({ note: "a".repeat(101) }).note).toBe("Keep the note to 100 characters or fewer.");
  });

  it("keeps the card an expense was paid with, or null for cash (8b-3)", () => {
    expect(schema.parse({ ...valid, cardId: CARD }).cardId).toBe(CARD);
    expect(schema.parse({ ...valid, cardId: "" }).cardId).toBeNull();
    expect(errorsFor({ cardId: "not-a-card" }).cardId).toBeDefined();
  });

  it("refuses a card on income", () => {
    expect(errorsFor({ type: "income", cardId: CARD }).cardId).toBe("Only an expense can be paid with a card.");
  });

  it("refuses an income source on an expense", () => {
    expect(errorsFor({ incomeSourceId: SALARY }).incomeSourceId).toBe("Only income can come from a source.");
  });

  it("keeps the one-off an expense counts toward, or null for none (Dec 1)", () => {
    expect(schema.parse({ ...valid, planItemId: CARD }).planItemId).toBe(CARD);
    expect(schema.parse({ ...valid, planItemId: "" }).planItemId).toBeNull();
    expect(errorsFor({ planItemId: "not-an-item" }).planItemId).toBeDefined();
  });

  it("refuses a one-off on income", () => {
    expect(errorsFor({ type: "income", planItemId: CARD }).planItemId).toBe("Only an expense can count toward a one-off item.");
  });
});

describe("incomeSchemaFor: Paid early (Nov 28)", () => {
  const base = { amount: "25,000", source: SALARY, name: "" };

  it("allows the early-pay payday, and no other future day", () => {
    const early = incomeSchemaFor({ today: "2026-11-28", firstPeriodStart: "2026-11-15", earlyPayday: "2026-11-30" });
    expect(early.parse({ ...base, date: "2026-11-30" }).date).toBe("2026-11-30");
    expect(early.safeParse({ ...base, date: "2026-11-29" }).error?.issues[0].message).toBe("Pick today or an earlier day.");
  });

  it("allows no future day without an early-pay payday", () => {
    const plain = incomeSchemaFor({ today: "2026-11-28", firstPeriodStart: "2026-11-15", earlyPayday: null });
    expect(plain.safeParse({ ...base, date: "2026-11-30" }).error?.issues[0].message).toBe("Pick today or an earlier day.");
  });
});

describe("incomeSchemaFor", () => {
  const income = incomeSchemaFor({ today: "2026-11-20", firstPeriodStart: "2026-11-15" });
  const base = { amount: "25,000", source: SALARY, name: "", date: "2026-11-15" };
  const errors = (input: Record<string, unknown>) => {
    const result = income.safeParse({ ...base, ...input });
    if (result.success) return {};
    return Object.fromEntries(result.error.issues.map((i) => [i.path[0], i.message]));
  };

  it("saves a source's pay with the source and no note", () => {
    expect(income.parse({ ...base, name: "ignored" })).toEqual({
      amount: 2_500_000,
      incomeSourceId: SALARY,
      note: null,
      date: "2026-11-15",
      accountId: null,
    });
  });

  it("saves one-time income with no source and its name as the note", () => {
    expect(income.parse({ ...base, source: "one-time", name: "  13th month pay " })).toEqual({
      amount: 2_500_000,
      incomeSourceId: null,
      note: "13th month pay",
      date: "2026-11-15",
      accountId: null,
    });
  });

  it("needs a source or One-time income", () => {
    expect(errors({ source: "" }).source).toBe("Pick where it's from.");
    expect(errors({ source: "salary" }).source).toBe("Pick where it's from.");
  });

  it("needs a name for one-time income, up to 100 characters", () => {
    expect(errors({ source: "one-time", name: "  " }).name).toBe("Name it, like 13th month pay.");
    expect(errors({ source: "one-time", name: "x".repeat(101) }).name).toBe(
      "Keep the name to 100 characters or fewer.",
    );
  });

  it("checks the amount and date the same way as expenses", () => {
    expect(errors({ amount: "0" }).amount).toBe("Enter an amount above ₱0.");
    expect(errors({ date: "2026-11-21" }).date).toBe("Pick today or an earlier day.");
    expect(errors({ date: "2026-11-14" }).date).toBe("Pick Nov 15 or later, when your first period starts.");
  });
});

describe("savingsSchemaFor", () => {
  const POT = "3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b";
  const schema = savingsSchemaFor({ today: "2026-11-20", firstPeriodStart: "2026-11-15" });
  const valid = { direction: "add", amount: "2,000", potId: POT, date: "2026-11-20" };

  it("adds are positive and withdrawals negative (plan review 3.5)", () => {
    expect(schema.parse(valid)).toEqual({ direction: "add", amount: 200_000, potId: POT, toPotId: null, debtId: null, date: "2026-11-20", accountId: null });
    expect(schema.parse({ ...valid, direction: "withdraw" }).amount).toBe(-200_000);
  });

  it("needs an amount above ₱0, a pot and a direction", () => {
    const errors = (input: Record<string, unknown>) => {
      const result = schema.safeParse({ ...valid, ...input });
      return result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [i.path[0], i.message]));
    };
    expect(errors({ amount: "0" }).amount).toBe("Enter an amount above ₱0.");
    expect(errors({ amount: "-500" }).amount).toBe("Enter an amount above ₱0.");
    expect(errors({ potId: "" }).potId).toBe("Pick a pot.");
    expect(errors({ direction: "spend" }).direction).toBe("Pick To a pot, From a pot, Pot to pot or To a debt.");
    expect(errors({ date: "2026-11-21" }).date).toBe("Pick today or an earlier day.");
  });

  // Pot to pot (6d-1): the amount moved stays positive; the action makes the two rows.
  const OTHER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
  it("moves need a different pot to move to", () => {
    expect(schema.parse({ ...valid, direction: "move", toPotId: OTHER })).toEqual({
      direction: "move",
      amount: 200_000,
      potId: POT,
      toPotId: OTHER,
      debtId: null,
      date: "2026-11-20",
      accountId: null,
    });
    const errors = (input: Record<string, unknown>) => {
      const result = schema.safeParse({ ...valid, direction: "move", ...input });
      return result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [i.path[0], i.message]));
    };
    expect(errors({}).toPotId).toBe("Pick the pot to move it to.");
    expect(errors({ toPotId: POT }).toPotId).toBe("Pick a different pot to move it to.");
  });

  it("ignores To pot for adds and withdrawals", () => {
    expect(schema.parse({ ...valid, toPotId: OTHER }).toPotId).toBeNull();
  });

  // To a debt (6d-2): a debt instead of a pot; the amount stays positive.
  const DEBT = "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e";
  it("To a debt needs a debt, not a pot", () => {
    expect(schema.parse({ ...valid, direction: "debt", potId: "", debtId: DEBT })).toEqual({
      direction: "debt",
      amount: 200_000,
      potId: "",
      toPotId: null,
      debtId: DEBT,
      date: "2026-11-20",
      accountId: null,
    });
    const result = schema.safeParse({ ...valid, direction: "debt", potId: "" });
    expect(result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [i.path[0], i.message]))).toEqual({
      debtId: "Pick a debt.",
    });
  });
});

describe("Paid with and Received in: accounts (task 2d)", () => {
  const BPI = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f";
  const expense = transactionSchemaFor({ today: "2026-11-20", firstPeriodStart: "2026-11-15" });
  const valid = { type: "expense", amount: "180", categoryId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", date: "2026-11-20" };

  it("an expense keeps the account it was paid from, or null for Cash", () => {
    expect(expense.parse({ ...valid, accountId: BPI }).accountId).toBe(BPI);
    expect(expense.parse({ ...valid, accountId: "" }).accountId).toBeNull();
  });

  it("refuses an account and a credit card at once", () => {
    const result = expense.safeParse({ ...valid, accountId: BPI, cardId: "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e" });
    expect(result.error?.issues.map((i) => i.message)).toContain("Pick one: Cash, an account or a card.");
  });

  it("income keeps the account it went into, or null for Cash", () => {
    const income = incomeSchemaFor({ today: "2026-11-20", firstPeriodStart: "2026-11-15" });
    const base = { amount: "25,000", source: SALARY, name: "", date: "2026-11-15" };
    expect(income.parse({ ...base, accountId: BPI }).accountId).toBe(BPI);
    expect(income.parse({ ...base, accountId: "" }).accountId).toBeNull();
    expect(income.safeParse({ ...base, accountId: "nope" }).success).toBe(false);
  });
});

describe("savingsSchemaFor: Paid from (task 2d-2)", () => {
  const POT = "3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b";
  const OTHER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
  const BPI = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f";
  const schema = savingsSchemaFor({ today: "2026-11-20", firstPeriodStart: "2026-11-15" });
  const valid = { direction: "add", amount: "2,000", potId: POT, date: "2026-11-20" };

  it("a deposit, withdrawal or debt payment keeps its account; empty is Cash", () => {
    expect(schema.parse({ ...valid, accountId: BPI }).accountId).toBe(BPI);
    expect(schema.parse({ ...valid, direction: "withdraw", accountId: BPI }).accountId).toBe(BPI);
    expect(schema.parse({ ...valid, direction: "debt", potId: "", debtId: OTHER, accountId: BPI }).accountId).toBe(BPI);
    expect(schema.parse({ ...valid, accountId: "" }).accountId).toBeNull();
  });

  it("a pot-to-pot move takes no account's money", () => {
    expect(schema.parse({ ...valid, direction: "move", toPotId: OTHER, accountId: BPI }).accountId).toBeNull();
  });
});
