import { describe, expect, it } from "vitest";
import { accountSchema } from "@/lib/validation/account";

// New and Edit account (accounts.md §3, task 2c).

const valid = { name: "BPI", kind: "debit", startingBalance: "10,000" };
const errorsFor = (input: object) => {
  const result = accountSchema.safeParse({ ...valid, ...input });
  return result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [i.path[0], i.message]));
};

describe("accountSchema", () => {
  it("reads the name, type and starting balance in centavos", () => {
    expect(accountSchema.parse({ ...valid, name: "  BPI " })).toEqual({ name: "BPI", kind: "debit", startingBalance: 1_000_000 });
  });

  it("an empty starting balance is ₱0", () => {
    expect(accountSchema.parse({ ...valid, kind: "ewallet", startingBalance: "" }).startingBalance).toBe(0);
  });

  it("needs a name of up to 40 characters, and not Cash", () => {
    expect(errorsFor({ name: " " }).name).toBe("Name it, like BPI or GCash.");
    expect(errorsFor({ name: "x".repeat(41) }).name).toBe("Keep it to 40 characters or fewer.");
    expect(errorsFor({ name: "cash" }).name).toBe("Cash is already there. Pick another name.");
  });

  it("needs a type", () => {
    expect(errorsFor({ kind: "credit" }).kind).toBe("Pick Debit or E-wallet.");
  });

  it("needs ₱0 or more as a real amount", () => {
    expect(errorsFor({ startingBalance: "-5" }).startingBalance).toBe("Enter ₱0 or more.");
    expect(errorsFor({ startingBalance: "lots" }).startingBalance).toBe("Enter an amount, like 5,000.");
  });
});
