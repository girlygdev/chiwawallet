import { format, isValid, parseISO } from "date-fns";
import { z } from "zod";
import { parsePesoInput } from "@/lib/money";

// The Transfer sheet (accounts.md §5, task 2e): money moved between Cash and
// the user's accounts, with an optional fee. Shared by the form and its
// Server Actions. Amounts arrive as typed text and leave as centavos.

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isRealDate = (text: string) => ISO_DATE.test(text) && isValid(parseISO(text)) && format(parseISO(text), "yyyy-MM-dd") === text;

/** An account's id, or "" for Cash (null). */
const placeField = () =>
  z
    .union([z.uuid("Pick Cash or one of your accounts."), z.literal("")])
    .transform((id) => (id ? id : null));

/**
 * `today` and `firstPeriodStart` are Manila "YYYY-MM-DD": no future day (the
 * database refuses it too), and nothing before the first period, since a
 * fee is an expense and needs a period.
 */
export function transferSchemaFor({ today, firstPeriodStart }: { today: string; firstPeriodStart: string }) {
  return z
    .object({
      fromAccountId: placeField(),
      toAccountId: placeField(),
      amount: z.string(),
      fee: z.string(),
      date: z
        .string()
        .refine(isRealDate, { message: "Pick a valid date.", abort: true })
        .refine((d) => d <= today, "Pick today or an earlier day.")
        .refine((d) => d >= firstPeriodStart, `Pick ${format(parseISO(firstPeriodStart), "MMM d")} or later, when your first period starts.`),
      note: z
        .string()
        .trim()
        .max(100, "Keep the note to 100 characters or fewer.")
        .transform((n) => (n ? n : null)),
    })
    .superRefine((v, ctx) => {
      const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
      // Not the same account, and not Cash to Cash.
      if (v.fromAccountId === v.toAccountId) issue("toAccountId", "Pick two different places.");
      const amount = parsePesoInput(v.amount);
      if (amount == null) issue("amount", "Enter an amount, like 2,000.");
      else if (amount <= 0) issue("amount", "Enter an amount above ₱0.");
      const fee = v.fee.trim() === "" ? 0 : parsePesoInput(v.fee);
      if (fee == null) issue("fee", "Enter an amount, like 15.");
      else if (fee < 0) issue("fee", "Enter ₱0 or more.");
    })
    // The checks above passed, so both parse to numbers.
    .transform((v) => ({
      fromAccountId: v.fromAccountId,
      toAccountId: v.toAccountId,
      amount: parsePesoInput(v.amount)!,
      fee: v.fee.trim() === "" ? 0 : parsePesoInput(v.fee)!,
      date: v.date,
      note: v.note,
    }));
}

export type TransferFormInput = z.input<ReturnType<typeof transferSchemaFor>>;
export type TransferValues = z.output<ReturnType<typeof transferSchemaFor>>;
