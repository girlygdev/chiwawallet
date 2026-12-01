"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { FormError } from "@/components/auth/form-error";
import { SubmitButton } from "@/components/auth/submit-button";
import { TextField } from "@/components/auth/text-field";
import { MoneyInput } from "@/components/money-input";
import { Segmented } from "@/components/segmented";
import { type AccountKind, startingBalanceLine } from "@/lib/accounts";
import { formatPesoInput, parsePesoInput } from "@/lib/money";
import { formatShortDate } from "@/lib/periods";
import { type AccountFormInput, type AccountValues, accountSchema } from "@/lib/validation/account";

export type EditableAccount = {
  id: string;
  name: string;
  kind: AccountKind;
  startingBalance: number;
  /** The day it was added (Manila). */
  startedOn: string;
  /** The starting balance can change only in the period it was added (owner, Dec 1). */
  canEditBalance: boolean;
  /** Has transactions or transfers: Delete becomes Remove. */
  used: boolean;
};

export type AccountFormResult = { ok?: true; formError?: string; fieldErrors?: Partial<Record<string, string>> };

const FIELD_ORDER = ["name", "kind", "startingBalance"] as const;

/**
 * New and Edit account (accounts.md §3): a name, a type and an optional
 * starting balance. The impact line says what the starting balance does to
 * this period's money before saving.
 */
export function AccountForm({
  account,
  onSave,
  onDeleteRequest,
  onDone,
}: {
  /** Editing an existing account; leave out to add one. */
  account?: EditableAccount;
  onSave: (input: AccountFormInput) => Promise<AccountFormResult>;
  onDeleteRequest?: () => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const [formError, setFormError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const id = account?.id ?? "new-account";
  const balanceLocked = account != null && !account.canEditBalance;

  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors },
  } = useForm<AccountFormInput, unknown, AccountValues>({
    resolver: zodResolver(accountSchema),
    mode: "onTouched",
    defaultValues: account
      ? { name: account.name, kind: account.kind, startingBalance: account.startingBalance ? formatPesoInput(account.startingBalance) : "" }
      : { name: "", kind: "debit", startingBalance: "" },
  });

  const balanceText = useWatch({ control, name: "startingBalance" }) ?? "";
  // "" is ₱0; an amount that isn't one shows no line until it's fixed.
  const balance = balanceText.trim() === "" ? 0 : parsePesoInput(balanceText);
  const impact = balance != null && balance >= 0 && !balanceLocked ? startingBalanceLine(account ? account.startingBalance : null, balance) : null;

  const onSubmit = (values: AccountValues) => {
    setFormError(undefined);
    // Send what was typed: the Server Action parses it again with the same schema.
    const input: AccountFormInput = { name: values.name, kind: values.kind, startingBalance: balanceText };
    startTransition(async () => {
      const result = await onSave(input);
      if (result.formError) setFormError(result.formError);
      const firstBad = FIELD_ORDER.find((f) => result.fieldErrors?.[f]);
      for (const f of FIELD_ORDER) {
        const message = result.fieldErrors?.[f];
        if (message) setError(f, { message }, { shouldFocus: f === firstBad });
      }
      if (result.ok) {
        // Re-reads the page so the list and totals update.
        router.refresh();
        onDone();
      }
    });
  };

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <TextField
        id={`${id}-name`}
        label="Name"
        placeholder="e.g. BPI or GCash"
        hint="Just a name. Never your card or account number."
        autoComplete="off"
        maxLength={40}
        className="h-[50px]"
        error={errors.name?.message}
        {...register("name")}
      />

      <Controller
        control={control}
        name="kind"
        render={({ field }) => (
          <Segmented
            name={`${id}-kind`}
            legend="Type"
            options={[
              { value: "debit", label: "Debit" },
              { value: "ewallet", label: "E-wallet" },
            ]}
            value={field.value}
            onChange={field.onChange}
            error={errors.kind?.message}
          />
        )}
      />

      <MoneyInput
        id={`${id}-balance`}
        label="Starting balance (optional)"
        placeholder="0"
        readOnly={balanceLocked}
        aria-readonly={balanceLocked || undefined}
        hint={
          balanceLocked
            ? `Set when you added it on ${formatShortDate(account.startedOn)}. Use a transfer or an expense to correct it.`
            : "What's in it today."
        }
        error={errors.startingBalance?.message}
        {...register("startingBalance")}
      />

      {/* The effect in pesos before saving (CLAUDE.md UI rules). */}
      <div aria-live="polite">
        {impact && <p className="rounded-[14px] bg-mint px-4 py-3 text-sm font-bold text-link-hover">{impact}</p>}
      </div>

      <FormError message={formError} />

      <SubmitButton
        pending={pending}
        pendingLabel="Saving…"
        // The sheet's one hero button (style-guide.md "Buttons").
        className="h-14 border-2 border-sticker bg-green-500 text-white shadow-sticker-sm hover:bg-green-500/90 aria-busy:bg-green-500 aria-busy:text-white"
      >
        {account ? "Save changes" : "Add account"}
      </SubmitButton>

      {account && onDeleteRequest && (
        <button
          type="button"
          onClick={onDeleteRequest}
          className="h-11 self-center rounded-md px-3 text-[15px] font-extrabold text-danger outline-link focus-visible:outline-2"
        >
          {account.used ? "Remove account" : "Delete account"}
        </button>
      )}
    </form>
  );
}
