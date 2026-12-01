import { Banknote, Landmark, Smartphone } from "lucide-react";
import Link from "next/link";
import type { AccountKind } from "@/lib/accounts";
import { formatPeso } from "@/lib/money";

export type PlaceRow = { id: string; name: string; kind: AccountKind | "cash"; balance: number };

const ICONS = { cash: Banknote, debit: Landmark, ewallet: Smartphone };

// "Where your money is" (dashboard.md §2, task 2f): Cash and each account
// with its balance, so the Dashboard's cash now has a breakdown. Only once
// the user has an account; without one, Cash is everything and the card
// would repeat the hero. Links to Accounts, where money can be moved.
export function AccountsCard({ places }: { places: PlaceRow[] }) {
  if (places.length < 2) return null;
  return (
    <section aria-labelledby="places-title" className="flex flex-col gap-2">
      <h2 id="places-title" className="flex min-h-11 items-center justify-between text-[13px] font-extrabold tracking-wide text-text-3 uppercase">
        <span>Where your money is</span>
        <Link
          href="/accounts"
          className="flex min-h-11 items-center rounded-sm text-sm font-extrabold tracking-normal text-link normal-case outline-link hover:underline focus-visible:outline-2"
        >
          Accounts
        </Link>
      </h2>
      <ul className="flex flex-col divide-y divide-line-soft rounded-2xl border-[1.5px] border-line bg-surface">
        {places.map((p) => {
          const Icon = ICONS[p.kind];
          return (
            <li key={p.id} className="flex min-h-14 items-center gap-3 px-3.5 py-2.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-mint text-link-hover">
                <Icon aria-hidden size={18} />
              </span>
              <span className="min-w-0 flex-1 truncate font-extrabold text-ink">{p.name}</span>
              {/* No red for a negative balance: red is for deleting only (style-guide.md). */}
              <span className="shrink-0 font-display text-base font-semibold text-ink">{formatPeso(p.balance)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
