"use client";

import { Check, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteTransaction, restoreTransaction } from "@/app/(app)/activity/actions";
import { listPayAccounts, markPaid, unmarkPaid } from "@/app/(app)/plan/actions";
import { SubmitButton } from "@/components/auth/submit-button";
import { FieldShell, inputClassName } from "@/components/auth/text-field";
import { MoneyInput } from "@/components/money-input";
import { Segmented } from "@/components/segmented";
import { Sheet } from "@/components/sheet";
import { useAppToast } from "@/components/transactions/add-transaction-provider";
import { accountImpactLine } from "@/lib/accounts";
import { formatPeso, formatPesoInput, parsePesoInput } from "@/lib/money";
import { cn } from "@/lib/utils";

export type TickItem = {
  id: string;
  name: string;
  planned_amount: number;
  paid: boolean;
  /** A pot: "Mark Travel added", "Added ₱2,000 to Travel". */
  pot: boolean;
  /** A bill whose amount changes: ask for the real amount first. */
  varies: boolean;
  /**
   * A pot deposit or debt payment (task 2d-2): ask "Paid from" when the user
   * has accounts. Bills use the account set on the bill, so they don't ask.
   */
  askFrom?: boolean;
};

type PayAccount = { id: string; name: string; balance: number };

/** Up to this many accounts, "Paid from" is a segmented control (with Cash, four options); more, a dropdown. */
const SEGMENTED_ACCOUNTS = 3;

/**
 * Mark paid's behaviour, shared by the Plan's circle and the Bills and
 * Debts pill (6b-1, 6b-2): `start()` pays at once, or opens the amount sheet
 * for a variable bill; `unpay()` deletes the payment. Each shows a toast
 * with Undo in the app's one toast spot. Render `sheet` next to the button.
 */
export function useMarkPaid(item: TickItem) {
  const router = useRouter();
  const showToast = useAppToast();
  const [pending, startTransition] = useTransition();
  const [asking, setAsking] = useState(false);

  const toast = (text: string, undo?: () => Promise<{ ok?: true; formError?: string }>) =>
    showToast({
      id: Date.now(),
      text,
      ...(undo && {
        action: {
          label: "Undo",
          onClick: async () => {
            showToast(null);
            const result = await undo();
            router.refresh();
            if (!result.ok) showToast({ id: Date.now(), text: result.formError ?? "Couldn't undo." });
          },
        },
      }),
    });

  // "Paid from"'s choices, loaded when a pot or debt item is ticked (task 2d-2).
  const [accounts, setAccounts] = useState<PayAccount[]>([]);

  const pay = (amountText?: string, accountId?: string) =>
    new Promise<string | undefined>((resolve) =>
      startTransition(async () => {
        const result = await markPaid(item.id, amountText, accountId);
        if (!result.saved) return resolve(result.formError ?? "Couldn't mark it paid.");
        const { transactionId, amount } = result.saved;
        router.refresh();
        setAsking(false);
        // Undo deletes the payment; the 6a trigger un-ticks the item.
        toast(item.pot ? `Added ${formatPeso(amount)} to ${item.name}` : `${item.name} paid`, () => deleteTransaction(transactionId));
        resolve(undefined);
      }),
    );

  const start = () => {
    if (!item.askFrom) {
      if (item.varies) setAsking(true);
      else void pay().then((error) => error && toast(error));
      return;
    }
    // A pot or debt: with no accounts it's still one tap; with some, ask.
    startTransition(async () => {
      const list = await listPayAccounts();
      setAccounts(list);
      if (list.length > 0 || item.varies) setAsking(true);
      else void pay().then((error) => error && toast(error));
    });
  };

  const unpay = () =>
    startTransition(async () => {
      const result = await unmarkPaid(item.id);
      if (!result.transactionId) return toast(result.formError ?? "Couldn't change it.");
      router.refresh();
      const transactionId = result.transactionId;
      // Undo restores the same payment, which ticks the item again.
      toast(`${item.name} is due again`, () => restoreTransaction(transactionId));
    });

  const sheet =
    item.varies || item.askFrom ? (
      <Sheet
        open={asking}
        onOpenChange={(next) => !pending && setAsking(next)}
        title={item.varies ? `How much was ${item.name}?` : item.pot ? `Add to ${item.name} from…` : `Pay ${item.name} from…`}
        description={item.varies ? "It changes each month. Enter what you actually paid." : "Where the money comes from."}
      >
        {asking && <PayForm item={item} accounts={accounts} pending={pending} onPay={pay} />}
      </Sheet>
    ) : null;

  return { pending, start, unpay, sheet };
}

// A tick row's circle (plan.md §3 "Tick row", task 6b-1). Unpaid: a white
// circle with a dashed ring; paid: solid green with a tick. When the period
// can be paid (`canTick`), it's a button:
// - unpaid → Mark paid (a variable bill asks for the amount first), then
//   "Meralco paid · Undo"
// - paid → un-tick (deletes the payment), then "Meralco is due again · Undo"
// Otherwise it's only a picture, hidden from screen readers.
export function TickButton({ item, canTick }: { item: TickItem; canTick: boolean }) {
  const { pending, start, unpay, sheet } = useMarkPaid(item);

  const circle = (
    <span
      aria-hidden
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-full",
        item.paid ? "bg-green-500 text-white" : "border-2 border-line-dash bg-surface",
      )}
    >
      {pending ? (
        <LoaderCircle size={16} className="animate-spin text-text-3" />
      ) : (
        item.paid && <Check size={16} strokeWidth={3} />
      )}
    </span>
  );
  if (!canTick) return circle;

  const label = item.paid
    ? `Mark ${item.name} not paid`
    : item.pot
      ? `Mark ${item.name} added`
      : `Mark ${item.name} paid`;

  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-pressed={item.paid}
        disabled={pending}
        onClick={() => (item.paid ? unpay() : start())}
        // A 44px tap target around the 28px circle.
        className="-m-2 flex size-11 shrink-0 items-center justify-center rounded-full outline-link focus-visible:outline-2"
      >
        {circle}
      </button>
      {sheet}
    </>
  );
}

/**
 * Bills' and Debts' Mark paid (6b-2): a Soft pill (style-guide.md "Buttons")
 * that pays an unpaid item. `label` is the visible text ("Mark paid", or
 * "Mark Nov 25 paid" on desktop Debts); the accessible name says which item.
 * It only ticks: un-ticking is on the Plan, or by deleting the payment.
 */
export function MarkPaidPill({ item, label = "Mark paid", className }: { item: TickItem; label?: string; className?: string }) {
  const { pending, start, sheet } = useMarkPaid(item);
  return (
    <>
      <button
        type="button"
        onClick={start}
        disabled={pending}
        aria-busy={pending || undefined}
        aria-label={`${label}: ${item.name}`}
        className={cn(
          "flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-mint px-3.5 text-sm font-extrabold text-green-800 outline-link focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-70",
          className,
        )}
      >
        {pending && <LoaderCircle aria-hidden size={16} className="animate-spin" />}
        {label}
      </button>
      {sheet}
    </>
  );
}

// What Mark paid asks before paying. A variable amount (bills.md §4: "Mark
// paid asks for the real amount"), filled in with the estimate; and "Paid
// from" for a pot or debt when the user has accounts (task 2d-2), Cash first.
// Each with its effect in pesos.
function PayForm({
  item,
  accounts,
  pending,
  onPay,
}: {
  item: TickItem;
  accounts: PayAccount[];
  pending: boolean;
  onPay: (amountText: string | undefined, accountId: string | undefined) => Promise<string | undefined>;
}) {
  const [text, setText] = useState(formatPesoInput(item.planned_amount));
  const [accountId, setAccountId] = useState("");
  const [error, setError] = useState<string>();
  const centavos = item.varies ? parsePesoInput(text) : item.planned_amount;
  const account = accounts.find((a) => a.id === accountId);

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(undefined);
        if (centavos == null || centavos <= 0) return setError("Enter an amount above ₱0.");
        setError(await onPay(item.varies ? text : undefined, accountId || undefined));
      }}
    >
      {item.varies && (
        <MoneyInput id={`paid-${item.id}`} label="Amount paid" value={text} onChange={(e) => setText(e.target.value)} error={error} />
      )}
      {accounts.length > 0 &&
        (accounts.length <= SEGMENTED_ACCOUNTS ? (
          <Segmented
            name={`paid-from-${item.id}`}
            legend="Paid from"
            options={[{ value: "", label: "Cash" }, ...accounts.map((a) => ({ value: a.id, label: a.name }))]}
            value={accountId}
            onChange={setAccountId}
            wrap={accounts.length === SEGMENTED_ACCOUNTS}
          />
        ) : (
          <FieldShell id={`paid-from-${item.id}`} label="Paid from">
            {(describedBy) => (
              <select
                id={`paid-from-${item.id}`}
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                aria-describedby={describedBy}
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
        ))}
      <div aria-live="polite" className="flex flex-col gap-1 rounded-[14px] bg-mint px-4 py-3 text-sm font-bold text-link-hover">
        <p>
          {centavos != null && centavos > 0
            ? item.varies
              ? `Pays ${formatPeso(centavos)} (planned ${formatPeso(item.planned_amount)}).`
              : `${item.pot ? "Adds" : "Pays"} ${formatPeso(centavos)}.`
            : `Planned ${formatPeso(item.planned_amount)}.`}
        </p>
        {/* "BPI: ₱8,000 → ₱6,000" (lib/accounts.ts). */}
        {account && centavos != null && centavos > 0 && (
          <p>{accountImpactLine({ name: account.name, balance: account.balance, change: -centavos })}</p>
        )}
      </div>
      {!item.varies && error && <p className="text-[13px] font-bold text-bad-fg">{error}</p>}
      <SubmitButton
        pending={pending}
        pendingLabel="Saving…"
        className="h-14 border-2 border-sticker bg-green-500 text-white shadow-sticker-sm hover:bg-green-500/90 aria-busy:bg-green-500 aria-busy:text-white"
      >
        Mark paid
      </SubmitButton>
    </form>
  );
}
