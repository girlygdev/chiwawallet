"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState, useTransition } from "react";
import { type Resolver, useForm, useWatch } from "react-hook-form";
import type { AddSheetData, EditingTransaction, SaveExpenseResult } from "@/app/(app)/activity/actions";
import { createCategory } from "@/app/(app)/settings/categories/actions";
import { FormError } from "@/components/auth/form-error";
import { SubmitButton } from "@/components/auth/submit-button";
import { FieldShell, inputClassName, TextField } from "@/components/auth/text-field";
import { CategoryForm } from "@/components/categories/category-form";
import { Segmented } from "@/components/segmented";
import { accountImpactLine } from "@/lib/accounts";
import { cardImpactLine } from "@/lib/cards";
import { formatPesoInput, parsePesoInput } from "@/lib/money";
import { todayInManila } from "@/lib/periods";
import { oneOffLeftText } from "@/lib/plan";
import { cn } from "@/lib/utils";
import {
  type TransactionFormInput,
  type TransactionValues,
  transactionSchemaFor,
} from "@/lib/validation/transaction";
import { AmountField } from "./amount-field";
import { CategoryGrid } from "./category-grid";
import { CategoryPicker } from "./category-picker";
import { DateButton } from "./date-button";
import { DeleteLink } from "./delete-link";
import { budgetLine, oneOffLine, sheetImpact } from "./sheet-impact";

const FIELD_ORDER = ["amount", "categoryId", "planItemId", "cardId", "accountId", "date", "note"] as const;

/** Up to this many accounts and cards, "Paid with" is a segmented control (with Cash, four options); more, a dropdown. */
const SEGMENTED_CARDS = 3;

/** What the sheet shows: the form, the category picker, or New category (3h-3). */
export type ExpenseView = "form" | "picker" | "new-category";

// The Add expense form (activity.md §3): amount → category → Save in under
// 10 seconds; date and note are optional. `data` arrives a moment after the
// sheet opens; the amount field works before that, and Save waits for it.
//
// More swaps the form for the category picker, and the picker's New category
// tile for New category (3h-3). The form stays mounted (only hidden), so what
// was typed is kept; `view` lives in the provider because the sheet's title
// and back arrow change with it. After saving a new category, the sheet's
// categories reload and the form comes back with it selected (owner, Nov 24).
//
// With `editing`, it's Edit transaction (activity.md fix #6): filled in from
// the row, Save changes, and a Delete link at the bottom.
export function ExpenseForm({
  data,
  amountRef,
  defaultAmount,
  onAmountChange,
  onSave,
  onSaved,
  view,
  onViewChange,
  onCategoriesChanged,
  editing = null,
  onDelete,
}: {
  data: AddSheetData | null;
  amountRef: React.RefObject<HTMLInputElement | null>;
  /** What was typed on the other tab, kept when switching. */
  defaultAmount: string;
  onAmountChange: (text: string) => void;
  onSave: (input: TransactionFormInput) => Promise<SaveExpenseResult>;
  onSaved: (saved: { id: string; amount: number }) => void;
  view: ExpenseView;
  onViewChange: (view: ExpenseView) => void;
  /** Reloads the sheet's data after a new category is saved. */
  onCategoriesChanged: () => Promise<void>;
  editing?: EditingTransaction | null;
  onDelete?: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string>();
  // The browser's Manila date until the server's arrives (same day either way).
  const today = data?.today ?? todayInManila(new Date());

  // The schema needs the first period's start, which comes with `data`. The
  // resolver reads the latest `data` through a ref each time it validates.
  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  const resolver: Resolver<TransactionFormInput, unknown, TransactionValues> = (values, context, options) =>
    zodResolver(
      transactionSchemaFor({ today, firstPeriodStart: dataRef.current?.firstPeriodStart ?? today }),
    )(values, context, options);

  const {
    register,
    handleSubmit,
    setError,
    setValue,
    control,
    formState: { errors },
  } = useForm<TransactionFormInput, unknown, TransactionValues>({
    resolver,
    mode: "onSubmit",
    defaultValues: editing
      ? {
          type: "expense",
          amount: formatPesoInput(editing.amount),
          categoryId: editing.categoryId,
          date: editing.date,
          note: editing.note ?? "",
          cardId: editing.cardId ?? "",
          accountId: editing.accountId ?? "",
          planItemId: editing.planItemId ?? "",
        }
      : { type: "expense", amount: defaultAmount, categoryId: "", date: today, note: "", cardId: "", accountId: "", planItemId: "" },
  });

  const amountText = useWatch({ control, name: "amount" }) ?? "";
  useEffect(() => onAmountChange(amountText), [amountText, onAmountChange]);
  const categoryId = useWatch({ control, name: "categoryId" });
  const date = useWatch({ control, name: "date" }) ?? today;
  const centavos = parsePesoInput(amountText);
  const validAmount = centavos != null && centavos > 0 ? centavos : null;

  // "Counts toward" (Dec 1): the one-offs planned for the date's period. The
  // row's own period when editing, else the current one; none for older
  // periods, or for a payment made with Mark paid (its link stays).
  const planItemId = useWatch({ control, name: "planItemId" }) ?? "";
  const inside = (p: { firstDay: string; end: string }) => date >= p.firstDay && date <= p.end;
  const oneOffs = editing?.markedPaid
    ? []
    : editing && inside(editing.period)
      ? editing.oneOffs
      : data && inside(data.currentPeriod)
        ? data.oneOffs
        : [];
  const oneOff = oneOffs.find((o) => o.id === planItemId);
  // A new date in another period: what was picked isn't offered any more.
  useEffect(() => {
    if (planItemId && !oneOff) setValue("planItemId", "");
  }, [planItemId, oneOff, setValue]);

  // The effect in pesos before saving (CLAUDE.md UI rules): the one-off's
  // target once one is picked (it doesn't count toward the category's budget
  // then), else the category's budget left (5h-2), else money out this period.
  const target = oneOffLine({ oneOff, editing, amount: validAmount });
  const budget = budgetLine({ data, editing, categoryId, amount: validAmount, date });
  const moneyOut = sheetImpact({ data, editing, kind: "out", amount: validAmount, date });
  const impact = target ?? budget ?? (moneyOut ? { text: moneyOut, over: false } : null);

  // "Paid with" (8b-3): open cards, plus a closed one this purchase is already on.
  const cardId = useWatch({ control, name: "cardId" }) ?? "";
  const cards = (data?.cards ?? []).filter((c) => !c.closed || c.id === editing?.cardId);
  const card = cards.find((c) => c.id === cardId);
  // "BPI card: ₱8,400 → ₱9,600 owed. Your cash stays the same." (lib/cards.ts)
  const cardLine =
    card && validAmount != null
      ? cardImpactLine({
          name: card.name,
          balance: card.balance,
          amount: validAmount,
          replaced: editing?.cardId === card.id ? editing.amount : 0,
        })
      : null;

  // Accounts (task 2d): open ones, plus a removed one this expense is already on.
  const accountId = useWatch({ control, name: "accountId" }) ?? "";
  const accounts = (data?.accounts ?? []).filter((a) => !a.removed || a.id === editing?.accountId);
  const account = accounts.find((a) => a.id === accountId);
  // "BPI: ₱8,000 → ₱7,820" (lib/accounts.ts).
  const accountLine =
    account && validAmount != null
      ? accountImpactLine({
          name: account.name,
          balance: account.balance,
          change: -validAmount,
          replaced: editing?.accountId === account.id ? -editing.amount : 0,
        })
      : null;

  // One "Paid with" control for Cash, accounts and cards. Its value says
  // which: "" (Cash), "account:<id>" or "card:<id>"; picking one fills in
  // accountId or cardId and empties the other.
  const paidWith = cardId ? `card:${cardId}` : accountId ? `account:${accountId}` : "";
  const paidWithOptions = [
    { value: "", label: "Cash" },
    ...accounts.map((a) => ({ value: `account:${a.id}`, label: a.name })),
    ...cards.map((c) => ({ value: `card:${c.id}`, label: c.name })),
  ];
  const paidWithError = errors.cardId?.message ?? errors.accountId?.message;
  const pickPaidWith = (value: string) => {
    const [kind, id = ""] = value.split(":");
    const revalidate = { shouldValidate: paidWithError != null };
    setValue("cardId", kind === "card" ? id : "", revalidate);
    setValue("accountId", kind === "account" ? id : "", revalidate);
  };

  const finish = (result: SaveExpenseResult) => {
    if (result.formError) setFormError(result.formError);
    const firstBad = FIELD_ORDER.find((f) => result.fieldErrors?.[f]);
    for (const f of FIELD_ORDER) {
      const message = result.fieldErrors?.[f];
      if (message) setError(f, { message }, { shouldFocus: f === firstBad });
    }
    if (result.ok && result.saved) onSaved(result.saved);
  };

  const onSubmit = (values: TransactionValues) => {
    setFormError(undefined);
    // Send what was typed: the Server Action parses it again with the same schema.
    const input: TransactionFormInput = {
      type: "expense",
      amount: amountText,
      categoryId: values.categoryId,
      date: values.date,
      note: values.note ?? "",
      cardId: values.cardId ?? "",
      accountId: values.accountId ?? "",
      planItemId: values.planItemId ?? "",
    };
    startTransition(async () => finish(await onSave(input)));
  };

  const amountField = register("amount");

  // Back to the form: focus the chosen tile, or More if nothing was picked,
  // so keyboard and screen-reader users land where they left.
  const gridRef = useRef<HTMLDivElement>(null);
  const wasAway = useRef(false);
  useEffect(() => {
    if (wasAway.current && view === "form") {
      const grid = gridRef.current;
      (grid?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? grid?.querySelector<HTMLElement>("[data-more]"))?.focus();
    }
    wasAway.current = view !== "form";
  }, [view]);

  const pick = (id: string) => {
    setValue("categoryId", id, { shouldValidate: errors.categoryId != null });
    onViewChange("form");
  };

  // The picker's search text becomes New category's starting name.
  const [newName, setNewName] = useState("");
  const onCategoryCreated = async (id: string) => {
    try {
      // So the grid has a tile for it. If this fails, the id still saves fine.
      await onCategoriesChanged();
    } catch (error) {
      console.error("activity: couldn't reload categories", error);
    }
    pick(id);
  };

  return (
    <>
      {view === "picker" && data && (
        <CategoryPicker
          budgets={data.budgets}
          categories={data.categories}
          recentIds={data.recentIds}
          targets={data.targets}
          value={categoryId || undefined}
          onPick={pick}
          onNew={(name) => {
            setNewName(name);
            onViewChange("new-category");
          }}
        />
      )}
      {view === "new-category" && data && (
        <CategoryForm targets={data.targets} defaultName={newName} onSave={createCategory} onSaved={onCategoryCreated} />
      )}
      <form onSubmit={handleSubmit(onSubmit)} noValidate hidden={view !== "form"} className="flex flex-col gap-5">
        <AmountField id="expense-amount" field={amountField} amountRef={amountRef} error={errors.amount?.message} />

        <CategoryGrid
          categories={data?.categories ?? null}
          topCount={data?.topCount ?? 5}
          loading={data == null}
          value={categoryId || undefined}
          onChange={(id) => setValue("categoryId", id, { shouldValidate: errors.categoryId != null })}
          onMore={() => onViewChange("picker")}
          error={errors.categoryId?.message}
          ref={gridRef}
        />

        {/* Only when the date's period has one-offs (Dec 1). None is the default. */}
        {oneOffs.length > 0 && (
          <FieldShell id="expense-counts-toward" label="Counts toward (optional)" error={errors.planItemId?.message}>
            {(describedBy) => (
              <select
                id="expense-counts-toward"
                value={planItemId}
                onChange={(e) => setValue("planItemId", e.target.value, { shouldValidate: errors.planItemId != null })}
                aria-describedby={describedBy}
                aria-invalid={errors.planItemId ? true : undefined}
                className={cn(inputClassName, "h-12 appearance-auto")}
              >
                <option value="">None</option>
                {oneOffs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {`${o.name} · ${oneOffLeftText(o.planned, o.spent)}`}
                  </option>
                ))}
              </select>
            )}
          </FieldShell>
        )}

        {/* Only once there's an account or a card (8b-3, 2d); everyone else never sees it. Cash first, picked by default. */}
        {paidWithOptions.length > 1 &&
          (paidWithOptions.length <= SEGMENTED_CARDS + 1 ? (
            <Segmented
              name="expense-paid-with"
              legend="Paid with"
              options={paidWithOptions}
              value={paidWith}
              onChange={pickPaidWith}
              wrap={paidWithOptions.length === SEGMENTED_CARDS + 1}
              error={paidWithError}
            />
          ) : (
            <FieldShell id="expense-paid-with" label="Paid with" error={paidWithError}>
              {(describedBy) => (
                <select
                  id="expense-paid-with"
                  value={paidWith}
                  onChange={(e) => pickPaidWith(e.target.value)}
                  aria-describedby={describedBy}
                  aria-invalid={paidWithError ? true : undefined}
                  className={cn(inputClassName, "h-12 appearance-auto")}
                >
                  {paidWithOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
            </FieldShell>
          ))}

        <DateButton
          id="expense-date"
          value={date}
          onChange={(d) => setValue("date", d, { shouldValidate: errors.date != null })}
          today={today}
          min={data?.firstPeriodStart ?? today}
          error={errors.date?.message}
        />

        <TextField
          id="expense-note"
          label="Note (optional)"
          placeholder="Lunch"
          autoComplete="off"
          maxLength={100}
          error={errors.note?.message}
          className="h-[46px]"
          {...register("note")}
        />

        <div aria-live="polite" className="flex flex-col gap-2">
          {impact && (
            // Yellow, not red, when it goes over (style-guide.md: red is for deleting only).
            <p
              className={cn(
                "rounded-[14px] px-4 py-3 text-sm font-bold",
                impact.over ? "bg-cat-yellow-bg text-cat-yellow-fg" : "bg-mint text-link-hover",
              )}
            >
              {impact.text}
            </p>
          )}
          {cardLine && <p className="rounded-[14px] bg-mint px-4 py-3 text-sm font-bold text-link-hover">{cardLine}</p>}
          {accountLine && <p className="rounded-[14px] bg-mint px-4 py-3 text-sm font-bold text-link-hover">{accountLine}</p>}
        </div>

        <FormError message={formError} />

        <SubmitButton
          pending={pending}
          pendingLabel="Saving…"
          // Waits for the sheet's data (the first period's start and the categories).
          disabled={pending || data == null}
          // The sheet's one hero button (style-guide.md "Buttons").
          className="h-14 border-2 border-sticker bg-green-500 text-white shadow-sticker-sm hover:bg-green-500/90 aria-busy:bg-green-500 aria-busy:text-white"
        >
          {editing ? "Save changes" : "Save expense"}
        </SubmitButton>

        {editing && onDelete && <DeleteLink onClick={onDelete} />}
      </form>
    </>
  );
}
