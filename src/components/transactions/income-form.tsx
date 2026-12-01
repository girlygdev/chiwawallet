"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CircleAlert } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { type Resolver, useForm, useWatch } from "react-hook-form";
import type { AddSheetData, EditingTransaction, SaveIncomeResult, SheetSource } from "@/app/(app)/activity/actions";
import { FormError } from "@/components/auth/form-error";
import { SubmitButton } from "@/components/auth/submit-button";
import { FieldShell, inputClassName, TextField } from "@/components/auth/text-field";
import { Segmented } from "@/components/segmented";
import { accountImpactLine } from "@/lib/accounts";
import { formatPeso, formatPesoInput, parsePesoInput } from "@/lib/money";
import { formatShortDate, todayInManila } from "@/lib/periods";
import { cn } from "@/lib/utils";
import { type IncomeFormInput, type IncomeValues, incomeSchemaFor, ONE_TIME } from "@/lib/validation/transaction";
import { AmountField } from "./amount-field";
import { DateButton } from "./date-button";
import { DeleteLink } from "./delete-link";
import { sheetImpact } from "./sheet-impact";

const FIELD_ORDER = ["amount", "source", "name", "accountId", "date"] as const;

/** Up to this many accounts, "Received in" is a segmented control (with Cash, four options); more, a dropdown. */
const SEGMENTED_ACCOUNTS = 3;

/** "₱25,000 expected · Nov 15" or "₱8,000 expected · next on Nov 30". */
function sourceLine(source: SheetSource): string {
  const expected = `${formatPeso(source.amount)} expected`;
  if (!source.payday) return expected;
  const date = formatShortDate(source.payday.date);
  return source.payday.thisPeriod ? `${expected} · ${date}` : `${expected} · next on ${date}`;
}

// The Income tab (activity.md §3 Income): amount, "Where is it from?", date
// received, then Save income. Picking a source fills in its expected amount,
// but never over an amount the user typed themselves (owner, Nov 23).
// Not yet: "Safe to spend goes from…" and "Help me give this money a job"
// (both need the Plan, Week 5).
export function IncomeForm({
  data,
  amountRef,
  defaultAmount,
  defaultSource = "",
  onAmountChange,
  onSave,
  onSaved,
  editing = null,
  onDelete,
  early = false,
}: {
  data: AddSheetData | null;
  /**
   * Paid early (Nov 28): only the next payday's sources that aren't logged,
   * saved on that payday. Falls back to the usual form if nothing is due
   * early by the time the sheet's data loads.
   */
  early?: boolean;
  amountRef: React.RefObject<HTMLInputElement | null>;
  defaultAmount: string;
  /** A source id or ONE_TIME, e.g. from the Income screen's Log one-time income. */
  defaultSource?: string;
  onAmountChange: (text: string) => void;
  onSave: (input: IncomeFormInput) => Promise<SaveIncomeResult>;
  onSaved: (saved: { id: string; amount: number }) => void;
  /** Edit transaction: filled in from the row, Save changes, and a Delete link. */
  editing?: EditingTransaction | null;
  onDelete?: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string>();
  const today = data?.today ?? todayInManila(new Date());

  // Same pattern as ExpenseForm: the schema needs `data`, read through a ref.
  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  // The early payday, while it's offered; editing an early row keeps its own
  // date allowed (the server checks both again).
  const earlyPayday = (d: AddSheetData | null) =>
    d?.earlyPay?.payday ?? (editing && editing.date > today ? editing.date : null);
  const resolver: Resolver<IncomeFormInput, unknown, IncomeValues> = (values, context, options) =>
    zodResolver(
      incomeSchemaFor({
        today,
        firstPeriodStart: dataRef.current?.firstPeriodStart ?? today,
        earlyPayday: earlyPayday(dataRef.current),
      }),
    )(values, context, options);
  // Early mode once the data says something is due early.
  const earlyPay = early ? (data?.earlyPay ?? null) : null;

  const {
    register,
    handleSubmit,
    setError,
    setValue,
    control,
    formState: { errors },
  } = useForm<IncomeFormInput, unknown, IncomeValues>({
    resolver,
    mode: "onSubmit",
    defaultValues: editing
      ? {
          amount: formatPesoInput(editing.amount),
          source: editing.incomeSourceId ?? ONE_TIME,
          // One-time income's name is its note.
          name: editing.incomeSourceId ? "" : (editing.note ?? ""),
          date: editing.date,
          accountId: editing.accountId ?? "",
        }
      : { amount: defaultAmount, source: defaultSource, name: "", date: today, accountId: "" },
  });

  const amountText = useWatch({ control, name: "amount" }) ?? "";
  useEffect(() => onAmountChange(amountText), [amountText, onAmountChange]);
  const source = useWatch({ control, name: "source" });
  const date = useWatch({ control, name: "date" }) ?? today;
  const centavos = parsePesoInput(amountText);
  const validAmount = centavos != null && centavos > 0 ? centavos : null;

  // The text the last source pick put in the amount. A pick may replace that
  // (or an empty amount), but not something the user typed.
  // An amount that arrived with a source ("I got paid") counts as filled in.
  // A saved amount (editing) doesn't: picking another source keeps it.
  const [autoFilled, setAutoFilled] = useState<string | null>(
    !editing && defaultSource && defaultSource !== ONE_TIME && defaultAmount ? defaultAmount : null,
  );
  const pickSource = (value: string) => {
    setValue("source", value, { shouldValidate: errors.source != null });
    const picked = data?.sources.find((s) => s.id === value);
    if (picked && (amountText.trim() === "" || amountText === autoFilled)) {
      const text = formatPesoInput(picked.amount);
      setAutoFilled(text);
      setValue("amount", text, { shouldValidate: errors.amount != null });
    }
  };

  // The effect in pesos before saving. "Safe to spend goes from…" replaces
  // this once the Plan exists (Week 5).
  const impact = sheetImpact({ data, editing, kind: "in", amount: validAmount, date });

  // "Received in" (task 2d): open accounts, plus a removed one this row is already on.
  const accountId = useWatch({ control, name: "accountId" }) ?? "";
  const accounts = (data?.accounts ?? []).filter((a) => !a.removed || a.id === editing?.accountId);
  const account = accounts.find((a) => a.id === accountId);
  // "GCash: ₱2,000 → ₱27,000" (lib/accounts.ts).
  const accountLine =
    account && validAmount != null
      ? accountImpactLine({
          name: account.name,
          balance: account.balance,
          change: validAmount,
          replaced: editing?.accountId === account.id ? editing.amount : 0,
        })
      : null;
  const pickAccount = (id: string) => setValue("accountId", id, { shouldValidate: errors.accountId != null });

  const finish = (result: SaveIncomeResult) => {
    if (result.formError) setFormError(result.formError);
    const firstBad = FIELD_ORDER.find((f) => result.fieldErrors?.[f]);
    for (const f of FIELD_ORDER) {
      const message = result.fieldErrors?.[f];
      if (message) setError(f, { message }, { shouldFocus: f === firstBad });
    }
    if (result.ok && result.saved) onSaved(result.saved);
  };

  const onSubmit = (values: IncomeValues) => {
    setFormError(undefined);
    // Send what was typed: the Server Action parses it again with the same schema.
    const input: IncomeFormInput = {
      amount: amountText,
      source: values.incomeSourceId ?? ONE_TIME,
      name: values.note ?? "",
      // Early pay is saved on the payday itself, so the old period stays as it was.
      date: earlyPay ? earlyPay.payday : values.date,
      accountId: values.accountId ?? "",
    };
    startTransition(async () => finish(await onSave(input)));
  };

  const sourceError = errors.source?.message;
  // Early mode: the next payday's sources only, and no one-time income.
  const earlyOptions = earlyPay?.sources.map((s) => ({
    value: s.id,
    title: s.name,
    line: `${formatPeso(s.amount)} expected · ${formatShortDate(earlyPay.payday)}`,
    received: false,
  }));
  const options: { value: string; title: string; line: string; received: boolean }[] = earlyOptions ?? [
    ...(data?.sources ?? []).map((s) => ({ value: s.id, title: s.name, line: sourceLine(s), received: s.received })),
    // The row's own source when it no longer pays today (ended, or not
    // started), so editing still shows where the money came from.
    ...(editing?.incomeSourceId && editing.source && !data?.sources.some((s) => s.id === editing.incomeSourceId)
      ? [
          {
            value: editing.incomeSourceId,
            title: editing.source.name,
            line: `${formatPeso(editing.source.amount)} expected`,
            received: false,
          },
        ]
      : []),
    { value: ONE_TIME, title: "One-time income", line: "Bonus, 13th month, gift, refund, side sale", received: false },
  ];

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-5">
      <AmountField id="income-amount" field={register("amount")} amountRef={amountRef} error={errors.amount?.message} />

      <fieldset className="flex flex-col gap-2" aria-describedby={sourceError ? "income-source-error" : undefined}>
        <legend className="mb-1.5 text-sm font-bold text-ink">Where is it from?</legend>
        {data == null ? (
          <div aria-hidden className="flex flex-col gap-2">
            {[0, 1].map((i) => (
              <div key={i} className="h-[62px] animate-pulse rounded-[14px] bg-track motion-reduce:animate-none" />
            ))}
          </div>
        ) : (
          options.map((option) => {
            const checked = source === option.value;
            const inputId = `income-source-${option.value}`;
            return (
              // A real radio inside a label: the whole card is the hit area,
              // and arrow keys move between sources like any radio group.
              <label
                key={option.value}
                htmlFor={inputId}
                className={cn(
                  "flex min-h-[62px] cursor-pointer items-center gap-3 rounded-[14px] px-4 py-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-link",
                  checked ? "border-2 border-green-600 bg-mint" : "border-[1.5px] border-line bg-surface",
                )}
              >
                <input
                  id={inputId}
                  type="radio"
                  name="income-source"
                  value={option.value}
                  checked={checked}
                  onChange={() => pickSource(option.value)}
                  className="size-5 shrink-0 accent-green-600"
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[15px] font-extrabold text-ink">{option.title}</span>
                  <span className="text-[13px] text-text-3">{option.line}</span>
                </span>
                {option.received && (
                  // The Positive status tag (style-guide.md), on white when the
                  // card itself is mint.
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold text-link-hover",
                      checked ? "bg-surface" : "bg-mint",
                    )}
                  >
                    Received
                  </span>
                )}
              </label>
            );
          })
        )}
        {sourceError && (
          <p id="income-source-error" className="flex items-center gap-1.5 text-[13px] font-bold text-bad-fg">
            <CircleAlert aria-hidden className="size-4 shrink-0" />
            {sourceError}
          </p>
        )}
      </fieldset>

      {source === ONE_TIME && (
        <TextField
          id="income-name"
          label="Name"
          placeholder="13th month pay"
          autoComplete="off"
          maxLength={100}
          error={errors.name?.message}
          className="h-[46px]"
          {...register("name")}
        />
      )}

      {/* "Received in" (task 2d): only once there's an account. Cash first, picked by default. */}
      {accounts.length > 0 && (
        <div className="flex flex-col gap-2">
          {accounts.length <= SEGMENTED_ACCOUNTS ? (
            <Segmented
              name="income-received-in"
              legend="Received in"
              options={[{ value: "", label: "Cash" }, ...accounts.map((a) => ({ value: a.id, label: a.name }))]}
              value={accountId}
              onChange={pickAccount}
              wrap={accounts.length === SEGMENTED_ACCOUNTS}
              error={errors.accountId?.message}
            />
          ) : (
            <FieldShell id="income-received-in" label="Received in" error={errors.accountId?.message}>
              {(describedBy) => (
                <select
                  id="income-received-in"
                  value={accountId}
                  onChange={(e) => pickAccount(e.target.value)}
                  aria-describedby={describedBy}
                  aria-invalid={errors.accountId ? true : undefined}
                  className={cn(inputClassName, "h-12 appearance-auto")}
                >
                  <option value="">Cash</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              )}
            </FieldShell>
          )}
          <div aria-live="polite">
            {accountLine && <p className="rounded-[14px] bg-mint px-4 py-3 text-sm font-bold text-link-hover">{accountLine}</p>}
          </div>
        </div>
      )}

      {earlyPay ? (
        // No date to pick: early pay belongs to the payday it's for (option 1, owner Nov 28).
        <div aria-live="polite" className="flex flex-col gap-1 rounded-[14px] bg-mint px-4 py-3 text-sm text-link-hover">
          <p className="font-bold">
            {validAmount ? `+${formatPeso(validAmount)} toward` : "Counts toward"} your {formatShortDate(earlyPay.payday)} payday.
          </p>
          <p>Spending before then still counts in this period.</p>
          {errors.date && <p className="font-bold text-bad-fg">{errors.date.message}</p>}
        </div>
      ) : (
        <>
          <DateButton
            id="income-date"
            label="Date received"
            value={date}
            onChange={(d) => setValue("date", d, { shouldValidate: errors.date != null })}
            today={today}
            min={data?.firstPeriodStart ?? today}
            error={errors.date?.message}
          />

          <div aria-live="polite">
            {impact && <p className="rounded-[14px] bg-mint px-4 py-3 text-sm font-bold text-link-hover">{impact}</p>}
          </div>
        </>
      )}

      <FormError message={formError} />

      <SubmitButton
        pending={pending}
        pendingLabel="Saving…"
        disabled={pending || data == null}
        className="h-14 border-2 border-sticker bg-green-500 text-white shadow-sticker-sm hover:bg-green-500/90 aria-busy:bg-green-500 aria-busy:text-white"
      >
        {editing ? "Save changes" : "Save income"}
      </SubmitButton>

      {editing && onDelete && <DeleteLink onClick={onDelete} />}
    </form>
  );
}
