import { describe, expect, it } from "vitest";
import { accountBalances, accountKindLabel, canEditStartingBalance, startingBalanceLine, startingMoney, totalHeld, accountImpactLine, transferLabel, transferLine } from "@/lib/accounts";
import { cashOnHand } from "@/lib/transactions";

// Accounts' money math (owner, Dec 1; task 2b). Cash is the budget's opening
// balance and rows with no account; each account has its own starting
// balance, which is new money from the day it was added.

const BPI = { id: "bpi", starting_balance: 1_000_000, started_on: "2026-11-20" };
const GCASH = { id: "gcash", starting_balance: 150_000, started_on: "2026-12-02" };
// Removed accounts keep their money in the past.
const OLD = { id: "old", starting_balance: 50_000, started_on: "2026-10-01" };
const accounts = [BPI, GCASH, OLD];

type Row = { type: "income" | "expense" | "savings" | "debt_payment"; amount: number; account_id: string | null; card_id: string | null; deleted_at: string | null };
const row = (type: Row["type"], amount: number, account_id: string | null = null, extra: Partial<Row> = {}): Row => ({
  type, amount, account_id, card_id: null, deleted_at: null, ...extra,
});

describe("startingMoney: starting balances added in a date range", () => {
  it("adds every account with no range", () => {
    expect(startingMoney(accounts)).toBe(1_200_000);
  });

  it("before a day: added earlier than it (a period's carry-in)", () => {
    expect(startingMoney(accounts, { before: "2026-11-20" })).toBe(50_000);
    expect(startingMoney(accounts, { before: "2026-11-21" })).toBe(1_050_000);
  });

  it("from a day, up to before another: added within a period", () => {
    expect(startingMoney(accounts, { from: "2026-11-15", before: "2026-11-30" })).toBe(1_000_000);
    expect(startingMoney(accounts, { from: "2026-11-30" })).toBe(150_000);
  });

  it("is ₱0 with no accounts, so nothing changes for anyone without them", () => {
    expect(startingMoney([])).toBe(0);
    expect(startingMoney([], { before: "2026-11-20" })).toBe(0);
  });
});

describe("accountBalances: what each account and Cash hold", () => {
  const rows = [
    row("income", 2_500_000, "bpi"), // pay lands in BPI
    row("expense", 18_000), // lunch in cash
    row("expense", 60_000, "gcash"), // load from GCash
    row("savings", 300_000, "bpi"), // BPI to a pot
    row("savings", -100_000), // pot withdrawal to cash
    row("debt_payment", 400_000, "bpi", { card_id: "card" }), // BPI pays the credit card
    row("expense", 120_000, null, { card_id: "card" }), // bought on the card: no account's money
    row("expense", 999_999, "bpi", { deleted_at: "2026-11-21T00:00:00Z" }), // deleted
  ];
  const transfers = [
    { from_account_id: "bpi", to_account_id: "gcash", amount: 200_000 }, // cash in GCash from BPI
    { from_account_id: "gcash", to_account_id: null, amount: 50_000 }, // GCash to cash
  ];

  it("each account: starting balance + money in − money out ± transfers", () => {
    const { accounts: balances } = accountBalances(500_000, accounts, rows, transfers);
    // ₱10,000 + ₱25,000 − ₱3,000 − ₱4,000 − ₱2,000
    expect(balances.bpi).toBe(2_600_000);
    // ₱1,500 − ₱600 + ₱2,000 − ₱500
    expect(balances.gcash).toBe(240_000);
    expect(balances.old).toBe(50_000);
  });

  it("Cash: the opening balance + rows with no account ± transfers", () => {
    // ₱5,000 − ₱180 + ₱1,000 + ₱500 (the card purchase takes no cash)
    expect(accountBalances(500_000, accounts, rows, transfers).cash).toBe(632_000);
    // An empty opening balance (onboarding not done) counts as ₱0.
    expect(accountBalances(null, [], [], []).cash).toBe(0);
  });

  it("all together they're cash on hand: transfers move money, never make or lose it", () => {
    const { cash, accounts: balances } = accountBalances(500_000, accounts, rows, transfers);
    const total = cash + Object.values(balances).reduce((sum, b) => sum + b, 0);
    expect(total).toBe(cashOnHand(500_000, rows, startingMoney(accounts)));
  });
});

describe("the Accounts screen's words (accounts.md, task 2c)", () => {
  it("names each kind", () => {
    expect(accountKindLabel("debit")).toBe("Debit");
    expect(accountKindLabel("ewallet")).toBe("E-wallet");
  });

  it("says what a starting balance does to this period's money", () => {
    // Adding.
    expect(startingBalanceLine(null, 1_000_000)).toBe("Adds ₱10,000 to this period's money.");
    expect(startingBalanceLine(null, 0)).toBeNull();
    // Editing.
    expect(startingBalanceLine(1_000_000, 1_200_000)).toBe("Changes this period's money by +₱2,000.");
    expect(startingBalanceLine(1_000_000, 950_000)).toBe("Changes this period's money by −₱500.");
    expect(startingBalanceLine(1_000_000, 1_000_000)).toBeNull();
  });

  it("a starting balance can change only while the period it was added in is the current one", () => {
    // The current period began Nov 30.
    expect(canEditStartingBalance("2026-12-01", "2026-11-30")).toBe(true);
    expect(canEditStartingBalance("2026-11-30", "2026-11-30")).toBe(true);
    expect(canEditStartingBalance("2026-11-29", "2026-11-30")).toBe(false);
  });
});

describe("totalHeld (accounts.md §2)", () => {
  it("is Cash plus every account", () => {
    expect(totalHeld({ cash: 632_000, accounts: { bpi: 2_600_000, gcash: -50_000 } })).toBe(3_182_000);
    expect(totalHeld({ cash: 0, accounts: {} })).toBe(0);
  });
});

describe("accountImpactLine: an account's balance before → after (task 2d)", () => {
  it("money out of an account", () => {
    expect(accountImpactLine({ name: "BPI", balance: 800_000, change: -18_000 })).toBe("BPI: ₱8,000 → ₱7,820");
  });

  it("money into an account", () => {
    expect(accountImpactLine({ name: "GCash", balance: 200_000, change: 2_500_000 })).toBe("GCash: ₱2,000 → ₱27,000");
  });

  it("editing a row already on it takes its old effect out first", () => {
    // A ₱180 expense on BPI becomes ₱250: the balance already has −₱180 in it.
    expect(accountImpactLine({ name: "BPI", balance: 782_000, change: -25_000, replaced: -18_000 })).toBe("BPI: ₱7,820 → ₱7,750");
  });
});

describe("transfers (task 2e)", () => {
  // Cash is the place with no id.
  const places = [
    { id: null, name: "Cash", balance: 500_000 },
    { id: "bpi", name: "BPI", balance: 1_000_000 },
    { id: "gcash", name: "GCash", balance: 150_000 },
  ];

  it("names the move", () => {
    expect(transferLabel("BPI", "GCash")).toBe("BPI → GCash");
  });

  it("shows both places before → after; the fee comes out of the From place too", () => {
    expect(transferLine(places, { fromId: "bpi", toId: "gcash", amount: 200_000, fee: 1_500 })).toBe(
      "BPI ₱10,000 → ₱7,985 · GCash ₱1,500 → ₱3,500",
    );
    expect(transferLine(places, { fromId: "gcash", toId: null, amount: 50_000, fee: 0 })).toBe("GCash ₱1,500 → ₱1,000 · Cash ₱5,000 → ₱5,500");
  });

  it("editing takes the old transfer out first", () => {
    // BPI → GCash ₱2,000 with a ₱15 fee is already in these balances.
    const after = [
      { id: null, name: "Cash", balance: 500_000 },
      { id: "bpi", name: "BPI", balance: 798_500 },
      { id: "gcash", name: "GCash", balance: 350_000 },
    ];
    const old = { fromId: "bpi", toId: "gcash", amount: 200_000, fee: 1_500 };
    expect(transferLine(after, { fromId: "bpi", toId: "gcash", amount: 300_000, fee: 0 }, old)).toBe(
      "BPI ₱7,985 → ₱7,000 · GCash ₱3,500 → ₱4,500",
    );
  });

  it("nothing to show until two different places are picked", () => {
    expect(transferLine(places, { fromId: "bpi", toId: "bpi", amount: 1_000, fee: 0 })).toBeNull();
    expect(transferLine(places, { fromId: "bpi", toId: "nope", amount: 1_000, fee: 0 })).toBeNull();
  });
});
