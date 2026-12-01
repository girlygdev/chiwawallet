"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { FormError } from "@/components/auth/form-error";
import { SubmitButton } from "@/components/auth/submit-button";
import { FieldShell, inputClassName, TextField } from "@/components/auth/text-field";
import { MoneyInput } from "@/components/money-input";
import { DateButton } from "@/components/transactions/date-button";
import { type Place, transferLine } from "@/lib/accounts";
import { formatPesoInput, parsePesoInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import { type TransferFormInput, type TransferValues, transferSchemaFor } from "@/lib/validation/transfer";

/** A place in From and To: Cash (`id` null) or an account; removed ones only on a transfer that has them. */
export type TransferPlace = Place & { removed: boolean };

export type EditableTransfer = {
  id: string;
  fromAccountId: string | null;
  toAccountId: string | null;
  amount: number;
  /** The live fee's amount, 0 for none. */
  fee: number;
  date: string;
  note: string | null;
};

export type TransferFormResult = { ok?: true; formError?: string; fieldErrors?: Partial<Record<string, string>> };

const FIELD_ORDER = ["fromAccountId", "toAccountId", "amount", "fee", "date", "note"] as const;
const SELECT = cn(inputClassName, "h-12 appearance-auto");

/**
 * The Transfer sheet (accounts.md §5, task 2e): From, To, amount, an
 * optional fee, date and note. Shows both places before → after first.
 * In the form, Cash's value is "" (it has no id).
 */
export function TransferForm({
  places,
  transfer,
  today,
  firstPeriodStart,
  onSave,
  onDeleteRequest,
  onDone,
}: {
  places: TransferPlace[];
  /** Editing an existing transfer; leave out to add one. */
  transfer?: EditableTransfer;
  today: string;
  firstPeriodStart: string;
  onSave: (input: TransferFormInput) => Promise<TransferFormResult>;
  onDeleteRequest?: () => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const [formError, setFormError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const id = transfer?.id ?? "new-transfer";
  // Open places, plus removed ones this transfer already uses.
  const offered = places.filter(
    (p) => !p.removed || (transfer != null && (p.id === transfer.fromAccountId || p.id === transfer.toAccountId)),
  );
  const firstAccount = offered.find((p) => p.id != null)?.id ?? "";

  const {
    register,
    handleSubmit,
    setError,
    setValue,
    control,
    formState: { errors },
  } = useForm<TransferFormInput, unknown, TransferValues>({
    resolver: zodResolver(transferSchemaFor({ today, firstPeriodStart })),
    mode: "onTouched",
    defaultValues: transfer
      ? {
          fromAccountId: transfer.fromAccountId ?? "",
          toAccountId: transfer.toAccountId ?? "",
          amount: formatPesoInput(transfer.amount),
          fee: transfer.fee ? formatPesoInput(transfer.fee) : "",
          date: transfer.date,
          note: transfer.note ?? "",
        }
      : // The usual move: from an account into Cash (an ATM withdrawal).
        { fromAccountId: firstAccount, toAccountId: "", amount: "", fee: "", date: today, note: "" },
  });

  const from = useWatch({ control, name: "fromAccountId" }) ?? "";
  const to = useWatch({ control, name: "toAccountId" }) ?? "";
  const amountText = useWatch({ control, name: "amount" }) ?? "";
  const feeText = useWatch({ control, name: "fee" }) ?? "";
  const date = useWatch({ control, name: "date" }) ?? today;
  const amount = parsePesoInput(amountText);
  const fee = feeText.trim() === "" ? 0 : parsePesoInput(feeText);
  // "BPI ₱10,000 → ₱7,985 · GCash ₱1,500 → ₱3,500" (lib/accounts.ts).
  const line =
    amount != null && amount > 0 && fee != null && fee >= 0
      ? transferLine(
          places,
          { fromId: from || null, toId: to || null, amount, fee },
          transfer && { fromId: transfer.fromAccountId, toId: transfer.toAccountId, amount: transfer.amount, fee: transfer.fee },
        )
      : null;

  const onSubmit = (values: TransferValues) => {
    setFormError(undefined);
    // Send what was typed: the Server Action parses it again with the same schema.
    const input: TransferFormInput = {
      fromAccountId: values.fromAccountId ?? "",
      toAccountId: values.toAccountId ?? "",
      amount: amountText,
      fee: feeText,
      date: values.date,
      note: values.note ?? "",
    };
    startTransition(async () => {
      const result = await onSave(input);
      if (result.formError) setFormError(result.formError);
      const firstBad = FIELD_ORDER.find((f) => result.fieldErrors?.[f]);
      for (const f of FIELD_ORDER) {
        const message = result.fieldErrors?.[f];
        if (message) setError(f, { message }, { shouldFocus: f === firstBad });
      }
      if (result.ok) {
        // Re-reads the page so balances and the list update.
        router.refresh();
        onDone();
      }
    });
  };

  const placeSelect = (field: "fromAccountId" | "toAccountId", label: string) => (
    <FieldShell id={`${id}-${field}`} label={label} error={errors[field]?.message}>
      {(describedBy) => (
        <select
          id={`${id}-${field}`}
          aria-describedby={describedBy}
          aria-invalid={errors[field] ? true : undefined}
          className={SELECT}
          {...register(field)}
        >
          {offered.map((p) => (
            <option key={p.id ?? "cash"} value={p.id ?? ""}>
              {p.name}
            </option>
          ))}
        </select>
      )}
    </FieldShell>
  );

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        {placeSelect("fromAccountId", "From")}
        {placeSelect("toAccountId", "To")}
      </div>
      <MoneyInput id={`${id}-amount`} label="Amount" placeholder="2,000" error={errors.amount?.message} {...register("amount")} />
      <MoneyInput
        id={`${id}-fee`}
        label="Fee (optional)"
        placeholder="0"
        hint="Like ₱15 for InstaPay. Saved as a Bank fees expense from the From place."
        error={errors.fee?.message}
        {...register("fee")}
      />
      <DateButton
        id={`${id}-date`}
        value={date}
        onChange={(d) => setValue("date", d, { shouldValidate: errors.date != null })}
        today={today}
        min={firstPeriodStart}
        error={errors.date?.message}
      />
      <TextField
        id={`${id}-note`}
        label="Note (optional)"
        placeholder="ATM withdrawal"
        autoComplete="off"
        maxLength={100}
        className="h-[46px]"
        error={errors.note?.message}
        {...register("note")}
      />

      {/* The effect in pesos before saving (CLAUDE.md UI rules). */}
      <div aria-live="polite" className="flex flex-col gap-1">
        {line && <p className="rounded-[14px] bg-mint px-4 py-3 text-sm font-bold text-link-hover">{line}</p>}
        {line && <p className="text-[13px] text-text-3">Your total stays the same{fee ? ", less the fee" : ""}.</p>}
      </div>

      <FormError message={formError} />

      <SubmitButton
        pending={pending}
        pendingLabel="Saving…"
        // The sheet's one hero button (style-guide.md "Buttons").
        className="h-14 border-2 border-sticker bg-green-500 text-white shadow-sticker-sm hover:bg-green-500/90 aria-busy:bg-green-500 aria-busy:text-white"
      >
        {transfer ? "Save changes" : "Move money"}
      </SubmitButton>

      {transfer && onDeleteRequest && (
        <button
          type="button"
          onClick={onDeleteRequest}
          className="h-11 self-center rounded-md px-3 text-[15px] font-extrabold text-danger outline-link focus-visible:outline-2"
        >
          Delete transfer
        </button>
      )}
    </form>
  );
}
