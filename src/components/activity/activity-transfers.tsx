import { ArrowLeftRight } from "lucide-react";
import Link from "next/link";
import { transferLabel } from "@/lib/accounts";
import { formatPeso } from "@/lib/money";
import { formatShortDate } from "@/lib/periods";

export type ActivityTransfer = {
  id: string;
  from: string;
  to: string;
  amount: number;
  date: string;
  /** The live fee's amount, 0 for none. */
  fee: number;
  note: string | null;
};

// "Moved between accounts" (activity.md §1, task 2f): the period's transfers
// under the list. They aren't money in or out, so they stay out of the
// totals, the day nets and the filters, and have no sign. A fee is its own
// expense row above. Each row opens Edit transfer on Accounts.
export function ActivityTransfers({ transfers }: { transfers: ActivityTransfer[] }) {
  if (transfers.length === 0) return null;
  return (
    <section aria-labelledby="activity-transfers-title" className="flex flex-col gap-2">
      <h2 id="activity-transfers-title" className="text-[13px] font-extrabold tracking-wide text-text-3 uppercase">
        Moved between accounts
      </h2>
      <ul className="flex flex-col divide-y divide-line-soft rounded-2xl border-[1.5px] border-line bg-surface">
        {transfers.map((t) => (
          <li key={t.id}>
            <Link
              href={`/accounts?transfer=${t.id}`}
              className="flex min-h-16 items-center gap-3 px-3.5 py-3 outline-link hover:bg-bg focus-visible:outline-2 focus-visible:-outline-offset-2"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-mint text-link-hover">
                <ArrowLeftRight aria-hidden size={20} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[15px] font-extrabold text-ink">{transferLabel(t.from, t.to)}</span>
                <span className="truncate text-[13px] text-text-3">
                  {[formatShortDate(t.date), t.fee > 0 ? `${formatPeso(t.fee)} fee` : null, t.note].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="shrink-0 font-display text-base font-semibold text-ink">{formatPeso(t.amount)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-[13px] text-text-3">Moving money doesn&apos;t change your totals.</p>
    </section>
  );
}
