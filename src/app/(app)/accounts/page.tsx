import { ArrowLeftRight, Banknote, ChevronRight, CreditCard, Landmark, type LucideIcon, Plus, Smartphone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HeaderStickerLink, PageHeader } from "@/components/shell/page-header";
import { PageShell } from "@/components/shell/page-shell";
import { Skeleton, SkeletonRegion } from "@/components/skeleton";
import { type AccountKind, accountBalances, accountKindLabel, canEditStartingBalance, totalHeld, transferLabel } from "@/lib/accounts";
import type { EditableTransfer, TransferPlace } from "@/components/accounts/transfer-form";
import { currentPeriod } from "@/lib/budget-periods";
import { formatPeso } from "@/lib/money";
import { formatShortDate, todayInManila } from "@/lib/periods";
import { requireAppUser } from "@/lib/require-app-user";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { AccountSheet, type SheetAccount } from "./account-sheet";
import { TransferSheet } from "./transfer-sheet";

export const metadata: Metadata = { title: "Accounts · Chiwawallet" };

const ADD_HREF = "/accounts?add=1";
const TRANSFER_HREF = "/accounts?transfer=new";
/** How many transfers the list shows, newest first. */
const RECENT_TRANSFERS = 20;

// The Accounts screen (accounts.md, task 2c): where the money is kept. Cash
// first, then each debit card and e-wallet with its balance, worked out from
// transactions and transfers (accountBalances()), never stored. New, Edit
// and Delete open in a sheet (`?add=1`, `?edit=…`, `?delete=…`), like Bills.
export default function AccountsPage() {
  return (
    <PageShell>
      {/* Cache Components: the balances come from the database (cookies). */}
      <Suspense fallback={<AccountsSkeleton />}>
        <AccountsContent />
      </Suspense>
    </PageShell>
  );
}

type AccountRow = {
  id: string;
  name: string;
  kind: AccountKind;
  starting_balance: number;
  started_on: string;
  removed_at: string | null;
};

async function AccountsContent() {
  const { budget } = await requireAppUser();
  const supabase = await createClient();
  const today = todayInManila(new Date());
  const [accountRows, rows, transfers, bills, cards, period, first] = await Promise.all([
    supabase.from("accounts").select("id, name, kind, starting_balance, started_on, removed_at").order("name"),
    // Deleted rows too: they still hold the account (it can't be deleted),
    // and accountBalances() skips them for the money.
    supabase.from("transactions").select("account_id, type, amount, card_id, deleted_at"),
    // Newest first, with each one's fee (task 2e); the fee's money is already in `rows`.
    supabase
      .from("transfers")
      .select("id, from_account_id, to_account_id, amount, date, note, fee:transactions!transfers_fee_fkey(amount, deleted_at)")
      .order("date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("recurring_bills").select("account_id").not("account_id", "is", null),
    supabase.from("debts").select("id", { count: "exact", head: true }).eq("payment_type", "card"),
    currentPeriod(supabase, budget, today),
    // The Transfer sheet's earliest date: a fee is an expense and needs a period.
    supabase.from("budget_periods").select("start_date").eq("budget_id", budget.id).order("start_date").limit(1).maybeSingle(),
  ]);
  for (const result of [accountRows, rows, transfers, bills, cards, first]) {
    if (result.error) throw new Error(`Couldn't load your accounts: ${result.error.message}`, { cause: result.error });
  }
  // The check constraint allows only these kinds; the type strings, the four transaction types.
  const accounts = accountRows.data as AccountRow[];
  const balances = accountBalances(
    budget.opening_balance,
    accounts,
    rows.data as Parameters<typeof accountBalances>[2],
    transfers.data!,
  );
  const total = totalHeld(balances);
  const used = new Set([
    ...rows.data!.map((r) => r.account_id),
    ...transfers.data!.flatMap((t) => [t.from_account_id, t.to_account_id]),
  ]);
  const billCount = (id: string) => bills.data!.filter((b) => b.account_id === id).length;

  const open = accounts.filter((a) => a.removed_at == null);
  // Removed accounts still holding money stay in sight (accounts.md §2).
  const removed = accounts.filter((a) => a.removed_at != null && balances.accounts[a.id] !== 0);
  const places = open.length + 1;

  // Transfers (task 2e): From and To's places, and the recent ones to edit.
  const transferPlaces: TransferPlace[] = [
    { id: null, name: "Cash", balance: balances.cash, removed: false },
    ...accounts.map((a) => ({ id: a.id, name: a.name, balance: balances.accounts[a.id] ?? 0, removed: a.removed_at != null })),
  ];
  const nameOf = (id: string | null) => transferPlaces.find((p) => p.id === id)?.name ?? "";
  // Every transfer can be opened (Activity links to older ones too); the list shows the newest.
  const editable: EditableTransfer[] = transfers.data!.map((t) => {
    // At most one fee per transfer; a fee deleted on its own in Activity doesn't count.
    const fee = t.fee as unknown as { amount: number; deleted_at: string | null } | null;
    return {
      id: t.id,
      fromAccountId: t.from_account_id,
      toAccountId: t.to_account_id,
      amount: t.amount,
      fee: fee && fee.deleted_at == null ? fee.amount : 0,
      date: t.date,
      note: t.note,
    };
  });
  const recent = editable.slice(0, RECENT_TRANSFERS);

  const sheetAccounts: SheetAccount[] = open.map((a) => ({
    id: a.id,
    name: a.name,
    kind: a.kind,
    startingBalance: a.starting_balance,
    startedOn: a.started_on,
    balance: balances.accounts[a.id] ?? 0,
    canEditBalance: canEditStartingBalance(a.started_on, period.firstDay),
    used: used.has(a.id),
    bills: billCount(a.id),
  }));

  return (
    <>
      <PageHeader
        title="Accounts"
        eyebrow={`${formatPeso(total)} in ${places} ${places === 1 ? "place" : "places"}`}
        mobile={{ backHref: "/more", backLabel: "Back to More" }}
        mobileAction={
          <Link
            href={ADD_HREF}
            scroll={false}
            aria-label="Add account"
            className="flex size-11 items-center justify-center rounded-[14px] border-2 border-sticker bg-green-500 text-white shadow-sticker-sm outline-link focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <Plus aria-hidden size={22} strokeWidth={2.5} />
          </Link>
        }
        desktopAction={<HeaderStickerLink href={ADD_HREF}>Add account</HeaderStickerLink>}
      />

      <div className="flex flex-col gap-6 md:max-w-2xl">
        {/* The page's one hero: Deep Green, white text, sticker border. */}
        <section
          aria-label="All your money"
          className="flex flex-col gap-1 rounded-xl border-2 border-sticker bg-green-700 p-5 text-white shadow-sticker"
        >
          <p className="text-sm font-bold opacity-90">All your money</p>
          <p className="font-display text-[34px] leading-none font-semibold">{formatPeso(total)}</p>
          <p className="text-sm opacity-90">Cash, cards and e-wallets</p>
        </section>

        {/* Move money (task 2e): once there's somewhere to move it. A Soft button (style-guide.md). */}
        {open.length > 0 && (
          <Link
            href={TRANSFER_HREF}
            scroll={false}
            className="flex min-h-12 items-center justify-center gap-2 rounded-md bg-mint px-5 font-extrabold text-green-800 outline-link focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <ArrowLeftRight aria-hidden size={20} />
            Move money
          </Link>
        )}

        <section aria-labelledby="places-title" className="flex flex-col gap-2">
          <h2 id="places-title" className={HEADING}>
            Where it is
          </h2>
          <ul className={LIST}>
            <li>
              <PlaceRow icon={Banknote} name="Cash" detail="Cash" balance={balances.cash} />
            </li>
            {open.map((a) => (
              <li key={a.id} className="border-t border-line-soft">
                <PlaceRow
                  icon={a.kind === "debit" ? Landmark : Smartphone}
                  name={a.name}
                  detail={accountKindLabel(a.kind)}
                  balance={balances.accounts[a.id] ?? 0}
                  href={`/accounts?edit=${a.id}`}
                />
              </li>
            ))}
          </ul>
          {open.length === 0 && <EmptyState />}
        </section>

        {removed.length > 0 && (
          <section aria-labelledby="removed-title" className="flex flex-col gap-2">
            <h2 id="removed-title" className={HEADING}>
              Removed · still holds money
            </h2>
            <ul className={LIST}>
              {removed.map((a, i) => (
                <li key={a.id} className={cn(i > 0 && "border-t border-line-soft")}>
                  <PlaceRow
                    icon={a.kind === "debit" ? Landmark : Smartphone}
                    name={a.name}
                    detail={`${accountKindLabel(a.kind)} · removed`}
                    balance={balances.accounts[a.id] ?? 0}
                    muted
                  />
                </li>
              ))}
            </ul>
            <p className="text-[13px] text-text-3">It still counts in your total. Move it out with a transfer to clear it.</p>
          </section>
        )}

        {recent.length > 0 && (
          <section aria-labelledby="transfers-title" className="flex flex-col gap-2">
            <h2 id="transfers-title" className={HEADING}>
              Recent transfers
            </h2>
            <ul className={LIST}>
              {recent.map((t, i) => (
                <li key={t.id} className={cn(i > 0 && "border-t border-line-soft")}>
                  <Link
                    href={`/accounts?transfer=${t.id}`}
                    scroll={false}
                    className={cn(ROW, "outline-link hover:bg-bg focus-visible:outline-2 focus-visible:-outline-offset-2")}
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-mint text-link-hover">
                      <ArrowLeftRight aria-hidden size={20} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-extrabold text-ink">{transferLabel(nameOf(t.fromAccountId), nameOf(t.toAccountId))}</span>
                      <span className="truncate text-[13px] text-text-3">
                        {[formatShortDate(t.date), t.fee > 0 ? `${formatPeso(t.fee)} fee` : null, t.note].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {/* Neither in nor out: no sign, since the total stays the same. */}
                    <span className="shrink-0 font-display text-lg font-semibold text-ink">{formatPeso(t.amount)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(cards.count ?? 0) > 0 && (
          <Link
            href="/debts"
            className="flex min-h-14 items-center gap-3 rounded-2xl border-[1.5px] border-line bg-surface px-3.5 py-3 outline-link hover:bg-bg focus-visible:outline-2 focus-visible:-outline-offset-2"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-mint text-link-hover">
              <CreditCard aria-hidden size={20} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-extrabold text-ink">Credit cards are in Debts</span>
              <span className="truncate text-[13px] text-text-3">What you owe on each card</span>
            </span>
            <ChevronRight aria-hidden size={20} className="shrink-0 text-text-3" />
          </Link>
        )}
      </div>

      <AccountSheet accounts={sheetAccounts} />
      <TransferSheet places={transferPlaces} transfers={editable} today={today} firstPeriodStart={first.data?.start_date ?? today} />
    </>
  );
}

const HEADING = "text-[13px] font-extrabold tracking-wide text-text-3 uppercase";
const LIST = "overflow-hidden rounded-2xl border-[1.5px] border-line bg-surface";
const ROW = "flex min-h-16 items-center gap-3 px-3.5 py-3";

// One place money is kept: icon tile, name, "Debit", balance. A link to Edit
// account for accounts; Cash and removed accounts aren't links.
function PlaceRow({
  icon: Icon,
  name,
  detail,
  balance,
  href,
  muted = false,
}: {
  icon: LucideIcon;
  name: string;
  detail: string;
  balance: number;
  href?: string;
  muted?: boolean;
}) {
  const content = (
    <>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-mint text-link-hover">
        <Icon aria-hidden size={20} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("truncate font-extrabold", muted ? "text-text-2" : "text-ink")}>{name}</span>
        <span className="text-[13px] text-text-3">{detail}</span>
      </span>
      {/* No red for a negative balance: red is for deleting only (style-guide.md). */}
      <span className={cn("shrink-0 font-display text-lg font-semibold", muted ? "text-text-2" : "text-ink")}>{formatPeso(balance)}</span>
    </>
  );
  if (!href) return <div className={ROW}>{content}</div>;
  return (
    <Link
      href={href}
      scroll={false}
      className={cn(ROW, "outline-link hover:bg-bg focus-visible:outline-2 focus-visible:-outline-offset-2")}
    >
      {content}
      <ChevronRight aria-hidden size={20} className="shrink-0 text-text-3" />
    </Link>
  );
}

function EmptyState() {
  return (
    <section className="flex flex-col items-center gap-3 rounded-2xl border-[1.5px] border-line bg-surface p-8 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element -- static SVG, decorative */}
      <img src="/logo-mark.svg" alt="" width={72} height={72} />
      <h2 className="font-display text-xl font-semibold text-ink">Only Cash so far</h2>
      <p className="max-w-sm text-sm text-text-2">
        Add your debit cards and e-wallets to see where your money is. Just a name, like BPI or GCash.
      </p>
      <Link
        href={ADD_HREF}
        scroll={false}
        className="flex h-12 items-center gap-2 rounded-md bg-primary px-5 font-extrabold text-primary-foreground outline-link focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <Plus aria-hidden size={20} strokeWidth={2.5} />
        Add account
      </Link>
    </section>
  );
}

function AccountsSkeleton() {
  return (
    <SkeletonRegion className="flex flex-col gap-4 md:gap-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <Skeleton className="hidden h-4 w-40 md:block" />
          <Skeleton className="h-8 w-32" />
        </div>
        <Skeleton className="size-11 rounded-[14px] md:h-12 md:w-40" />
      </div>
      <Skeleton className="h-[108px] rounded-xl md:max-w-2xl" />
      <div className="flex flex-col gap-2 md:max-w-2xl">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-48 rounded-2xl" />
      </div>
    </SkeletonRegion>
  );
}
