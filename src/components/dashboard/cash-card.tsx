import { StartEarlyPrompt } from "@/components/dashboard/start-early";
import { OpenAddSheetButton } from "@/components/transactions/add-transaction-provider";
import { cashCardStats, formatPeso } from "@/lib/money";
import type { DashboardNumbers, perDay } from "@/lib/money";
import type { EarlyPay, StartEarly } from "@/lib/early-pay";
import { earlyPayLine } from "@/lib/income";
import { formatShortDate } from "@/lib/periods";

/** A source due this period and not logged yet, for the pay prompt. */
export type DuePay = { id: string; name: string; amount: number; payday: string };

// The Dashboard's hero (dashboard.md §2.2, one sticker per area). The big
// number is Cash now: money not spent yet, which only drops when a payment
// or transaction is logged (owner, Dec 2). Under it, Safe to spend (6c) =
// cash now − what's still due, with the per-day pill worked out from Safe to
// spend. Then the spend bar, the pay prompt, and Carry-in · Income · Still
// due. All the numbers come from lib/money.ts on the server.
export function CashCard({
  numbers,
  safe,
  stillDue,
  daily,
  due,
  early = null,
  startEarly = null,
  today,
  fresh = false,
}: {
  numbers: DashboardNumbers;
  /** Safe to spend; can be below ₱0. */
  safe: number;
  /** This period's unpaid bills, savings, debts and one-offs. */
  stillDue: number;
  daily: ReturnType<typeof perDay>;
  due: DuePay | null;
  /** Paid early? (Nov 28): shown when there's no pay prompt. */
  early?: EarlyPay | null;
  /** Start my next period now (Nov 28, D3): once pay for the next payday is logged early. */
  startEarly?: StartEarly | null;
  today: string;
  /** Nothing logged and nothing planned this period yet (dashboard.md §4). */
  fresh?: boolean;
}) {
  const percent = Math.round(numbers.spentShare * 100);
  return (
    <section
      aria-labelledby="cash-title"
      className="flex flex-col gap-4 rounded-xl border-2 border-sticker bg-green-700 p-5 text-white shadow-sticker"
    >
      <div className="flex flex-col gap-1">
        <h2 id="cash-title" className="text-sm font-bold opacity-90">
          Cash now
        </h2>
        {/* A minus sign when it's below ₱0 (formatPeso), and the card stays green. */}
        <p className="font-display text-[44px] leading-none font-semibold">{formatPeso(numbers.cashNow)}</p>
        {/* Safe to spend and its per-day pill, announced after Mark paid
            (dashboard.md checklist). */}
        <p aria-live="polite" className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-sm font-bold">
          <span>
            Safe to spend: {formatPeso(safe)}
            {stillDue > 0 && <span className="font-normal opacity-90"> after {formatPeso(stillDue)} still due</span>}
          </span>
          {daily.kind === "per_day" ? (
            <span className="rounded-full bg-green-800 px-2.5 py-1 text-[13px] font-extrabold text-mint">
              {formatPeso(daily.amount)} / day
            </span>
          ) : (
            <span className="rounded-full bg-bad-bg px-2.5 py-1 text-[13px] font-extrabold text-bad-fg">
              Over by {formatPeso(daily.amount)}
            </span>
          )}
        </p>
        <p className="text-sm opacity-90">
          {fresh
            ? "Your starting balance. Nothing planned yet."
            : stillDue > 0
              ? "Bills, savings and debts come out of Cash now when you pay them."
              : "Nothing planned is still due this period."}
        </p>
      </div>

      {/* The pay prompt (dashboard.md §2): a Forest panel inside the hero. */}
      {due && <PayPrompt due={due} today={today} className="rounded-[14px] bg-green-800" />}
      {!due && early && <EarlyPayPrompt early={early} className="rounded-[14px] bg-green-800" />}
      {startEarly && <StartEarlyPrompt offer={startEarly} className="rounded-[14px] bg-green-800" />}

      {/* The spend bar: money out ÷ this period's money. The text under it
          says the same, so the bar itself is decorative. */}
      <div className="flex flex-col gap-1.5">
        <div aria-hidden className="h-2.5 overflow-hidden rounded-full bg-green-800">
          <div className="h-full rounded-full bg-gold" style={{ width: `${percent}%` }} />
        </div>
        <p className="flex justify-between gap-3 text-[13px] font-bold">
          <span>{formatPeso(numbers.moneyOut)} out so far</span>
          <span className="opacity-90">of {formatPeso(numbers.periodMoney)}</span>
        </p>
        {/* Money out counts transfers to pots from Week 4; Activity shows
            them apart as To savings, so say why the two differ. */}
        {numbers.toSavings > 0 && (
          <p className="text-[13px] opacity-90">Includes {formatPeso(numbers.toSavings)} put into savings.</p>
        )}
      </div>

      {/* Three small stats (dashboard.md §2): Carry-in · Income · Still due (cashCardStats()). */}
      <dl className="grid grid-cols-3 gap-2 border-t border-white/20 pt-3">
        {/* "Carry-in + new" once an account is added this period (task 2f). */}
        {cashCardStats(numbers, stillDue).map((s) => (
          <Stat key={s.label} label={s.label} value={s.value} />
        ))}
      </dl>
    </section>
  );
}

/**
 * "₱25,000 from Acme is due today." with I got paid. Inside the hero on
 * phones; on desktop (7c) a Forest banner above the stat row.
 */
export function PayPrompt({ due, today, className }: { due: DuePay; today: string; className: string }) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-white ${className}`}>
      <p className="text-sm font-bold">
        {formatPeso(due.amount)} from {due.name}{" "}
        {due.payday === today ? "is due today." : `was due ${formatShortDate(due.payday)}.`}
      </p>
      <OpenAddSheetButton
        options={{ tab: "income", incomeSource: due.id, amount: due.amount }}
        className="h-10 shrink-0 rounded-[10px] bg-white px-4 text-sm font-extrabold text-green-800 outline-white focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        I got paid
      </OpenAddSheetButton>
    </div>
  );
}

/**
 * Paid early? (owner, Nov 28): from 5 days before the next payday, "Paid
 * early? ₱25,000 from Company A is due Nov 30." with I got paid early. The
 * add sheet then offers only that payday's sources; one source is picked
 * already. Same places as PayPrompt, which shows instead while this
 * period's pay isn't logged.
 */
export function EarlyPayPrompt({ early, className }: { early: EarlyPay; className: string }) {
  const [only] = early.sources.length === 1 ? early.sources : [];
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-white ${className}`}>
      <p className="text-sm font-bold">Paid early? {earlyPayLine(early)}</p>
      <OpenAddSheetButton
        options={{ tab: "income", early: true, ...(only ? { incomeSource: only.id, amount: only.amount } : {}) }}
        className="h-10 shrink-0 rounded-[10px] bg-white px-4 text-sm font-extrabold text-green-800 outline-white focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        I got paid early
      </OpenAddSheetButton>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs font-bold opacity-90">{label}</dt>
      <dd className="font-display text-lg leading-tight font-semibold">{formatPeso(value)}</dd>
    </div>
  );
}
