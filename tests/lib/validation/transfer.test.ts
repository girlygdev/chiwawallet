import { describe, expect, it } from "vitest";
import { transferSchemaFor } from "@/lib/validation/transfer";

// The Transfer sheet (accounts.md §5, task 2e).

const BPI = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f";
const GCASH = "4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a";
const schema = transferSchemaFor({ today: "2026-12-01", firstPeriodStart: "2026-11-15" });
const valid = { fromAccountId: BPI, toAccountId: GCASH, amount: "2,000", fee: "15", date: "2026-12-01", note: "" };
const errorsFor = (input: object) => {
  const result = schema.safeParse({ ...valid, ...input });
  return result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [i.path[0], i.message]));
};

describe("transferSchemaFor", () => {
  it("reads the places, amount and fee in centavos; empty is Cash", () => {
    expect(schema.parse(valid)).toEqual({ fromAccountId: BPI, toAccountId: GCASH, amount: 200_000, fee: 1_500, date: "2026-12-01", note: null });
    expect(schema.parse({ ...valid, toAccountId: "" }).toAccountId).toBeNull();
  });

  it("the fee is optional: empty or 0 is none", () => {
    expect(schema.parse({ ...valid, fee: "" }).fee).toBe(0);
    expect(schema.parse({ ...valid, fee: "0" }).fee).toBe(0);
    expect(errorsFor({ fee: "-1" }).fee).toBe("Enter ₱0 or more.");
  });

  it("needs two different places", () => {
    expect(errorsFor({ toAccountId: BPI }).toAccountId).toBe("Pick two different places.");
    expect(errorsFor({ fromAccountId: "", toAccountId: "" }).toAccountId).toBe("Pick two different places.");
  });

  it("needs an amount above ₱0 and a day that isn't in the future or before the first period", () => {
    expect(errorsFor({ amount: "0" }).amount).toBe("Enter an amount above ₱0.");
    expect(errorsFor({ date: "2026-12-02" }).date).toBe("Pick today or an earlier day.");
    expect(errorsFor({ date: "2026-11-14" }).date).toBe("Pick Nov 15 or later, when your first period starts.");
  });

  it("keeps a short note", () => {
    expect(schema.parse({ ...valid, note: "  ATM " }).note).toBe("ATM");
    expect(errorsFor({ note: "a".repeat(101) }).note).toBe("Keep the note to 100 characters or fewer.");
  });
});
