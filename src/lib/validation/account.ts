import { z } from "zod";
import { parsePesoInput } from "@/lib/money";

// New and Edit account (accounts.md §3, task 2c). Shared by the form and its
// Server Actions. The starting balance arrives as typed text and leaves as
// integer centavos. Only a name and a type: never a card or account number.

export const ACCOUNT_KINDS = ["debit", "ewallet"] as const;

/** "" is ₱0; otherwise the typed amount in centavos, or null if it isn't one. */
const balanceOf = (text: string) => (text.trim() === "" ? 0 : parsePesoInput(text));

export const accountSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Name it, like BPI or GCash.")
      .max(40, "Keep it to 40 characters or fewer.")
      // Cash is always there (an empty account); the database refuses it too.
      .refine((n) => n.toLowerCase() !== "cash", "Cash is already there. Pick another name."),
    kind: z.enum(ACCOUNT_KINDS, { error: "Pick Debit or E-wallet." }),
    startingBalance: z.string(),
  })
  .superRefine((v, ctx) => {
    const balance = balanceOf(v.startingBalance);
    if (balance == null) ctx.addIssue({ code: "custom", path: ["startingBalance"], message: "Enter an amount, like 5,000." });
    else if (balance < 0) ctx.addIssue({ code: "custom", path: ["startingBalance"], message: "Enter ₱0 or more." });
  })
  // The check above passed, so the balance is a number.
  .transform((v) => ({ name: v.name, kind: v.kind, startingBalance: balanceOf(v.startingBalance)! }));

export type AccountFormInput = z.input<typeof accountSchema>;
export type AccountValues = z.output<typeof accountSchema>;
