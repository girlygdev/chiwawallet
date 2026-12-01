import { formatPeso } from "@/lib/money";
import { signedAmount, type TransactionRow } from "@/lib/transactions";

// Accounts' money math (owner, Dec 1; task 2b). Pure functions on integer
// centavos. Debit cards and e-wallets hold their own money, separate from
// Cash. Cash isn't a row: a transaction or transfer with no account is Cash,
// and Cash starts from the budget's opening balance. An account's starting
// balance is new money from the day it was added (`started_on`). Balances are
// worked out from rows, never stored.

/** The fields the math needs from an `accounts` row; removed ones included (their money stays in the past). */
export type AccountStart = { starting_balance: number; started_on: string };

/**
 * The starting balances of accounts added in a date range ("YYYY-MM-DD",
 * Manila): `from` that day on, and `before` that day. A period's carry-in
 * takes the ones added before its first day; the period itself, the ones
 * added from its first day to its last. ₱0 without accounts, so every total
 * stays as it was for anyone who has none.
 */
export function startingMoney(accounts: AccountStart[], range: { from?: string; before?: string } = {}): number {
  return accounts
    .filter((a) => (range.from == null || a.started_on >= range.from) && (range.before == null || a.started_on < range.before))
    .reduce((sum, a) => sum + a.starting_balance, 0);
}

type BalanceRow = Pick<TransactionRow, "type" | "amount" | "deleted_at" | "card_id"> & { account_id: string | null };
type BalanceTransfer = { from_account_id: string | null; to_account_id: string | null; amount: number };

/**
 * What Cash and each account hold now: the starting balance (Cash's is the
 * opening balance; empty counts as ₱0), plus each live row's effect on cash
 * (signedAmount(): a credit card purchase takes nothing, paying the card
 * does), plus transfers in, minus transfers out. All of them together are
 * cash on hand: transfers move money, never make or lose it.
 */
export function accountBalances(
  openingBalance: number | null,
  accounts: (AccountStart & { id: string })[],
  rows: BalanceRow[],
  transfers: BalanceTransfer[],
): { cash: number; accounts: Record<string, number> } {
  // "" stands for Cash while adding up; it's never an account's id (uuids).
  const CASH = "";
  const totals = new Map<string, number>([[CASH, openingBalance ?? 0]]);
  for (const a of accounts) totals.set(a.id, a.starting_balance);
  const add = (id: string | null, amount: number) => totals.set(id ?? CASH, (totals.get(id ?? CASH) ?? 0) + amount);

  for (const r of rows) {
    if (r.deleted_at == null) add(r.account_id, signedAmount(r));
  }
  for (const t of transfers) {
    add(t.from_account_id, -t.amount);
    add(t.to_account_id, t.amount);
  }
  const { [CASH]: cash, ...rest } = Object.fromEntries(totals);
  return { cash, accounts: rest };
}

// ---------------------------------------------------------------------------
// The Accounts screen (accounts.md, task 2c)
// ---------------------------------------------------------------------------

export type AccountKind = "debit" | "ewallet";

/** "Debit" or "E-wallet". */
export function accountKindLabel(kind: AccountKind): string {
  return kind === "debit" ? "Debit" : "E-wallet";
}

/**
 * The account form's impact line (accounts.md §3): adding (`before` null)
 * "Adds ₱10,000 to this period's money."; editing "Changes this period's
 * money by +₱2,000." (or "−₱500"). Null when nothing changes.
 */
export function startingBalanceLine(before: number | null, after: number): string | null {
  if (before == null) return after > 0 ? `Adds ${formatPeso(after)} to this period's money.` : null;
  const change = after - before;
  if (change === 0) return null;
  return `Changes this period's money by ${change > 0 ? "+" : "−"}${formatPeso(Math.abs(change))}.`;
}

/**
 * A starting balance can change only in the period the account was added
 * (owner, Dec 1): after that it's part of a past period's money. Both are
 * Manila dates; `currentFirstDay` is the current period's first day.
 */
export function canEditStartingBalance(startedOn: string, currentFirstDay: string): boolean {
  return startedOn >= currentFirstDay;
}

/** "All your money" (accounts.md §2): Cash plus every account, removed ones too. */
export function totalHeld(balances: { cash: number; accounts: Record<string, number> }): number {
  return Object.values(balances.accounts).reduce((sum, b) => sum + b, balances.cash);
}

/**
 * The add sheet's account line (task 2d): "BPI: ₱8,000 → ₱7,820". `change`
 * is the row's effect on the account (negative for money out); `replaced`
 * is the old effect of the row being edited, already in `balance`.
 */
export function accountImpactLine({
  name,
  balance,
  change,
  replaced = 0,
}: {
  name: string;
  balance: number;
  change: number;
  replaced?: number;
}): string {
  return `${name}: ${formatPeso(balance)} → ${formatPeso(balance - replaced + change)}`;
}

// ---------------------------------------------------------------------------
// Transfers (accounts.md §5, task 2e)
// ---------------------------------------------------------------------------

/** "BPI → GCash". */
export function transferLabel(fromName: string, toName: string): string {
  return `${fromName} → ${toName}`;
}

/** A place money can be: an account, or Cash (`id` null), with its balance now. */
export type Place = { id: string | null; name: string; balance: number };
type TransferMove = { fromId: string | null; toId: string | null; amount: number; fee: number };

/**
 * The Transfer sheet's line: "BPI ₱10,000 → ₱7,985 · GCash ₱1,500 → ₱3,500".
 * The fee comes out of the From place too. Editing (`old`): the old transfer
 * is already in the balances, so it's taken out first. Null until two
 * different known places are picked.
 */
export function transferLine(places: Place[], move: TransferMove, old?: TransferMove): string | null {
  if (move.fromId === move.toId) return null;
  const from = places.find((p) => p.id === move.fromId);
  const to = places.find((p) => p.id === move.toId);
  if (!from || !to) return null;
  // What each place would hold without the old transfer, then with the new one.
  const undo = (place: Place) =>
    !old ? 0 : (place.id === old.fromId ? old.amount + old.fee : 0) - (place.id === old.toId ? old.amount : 0);
  const fromAfter = from.balance + undo(from) - move.amount - move.fee;
  const toAfter = to.balance + undo(to) + move.amount;
  return `${from.name} ${formatPeso(from.balance)} → ${formatPeso(fromAfter)} · ${to.name} ${formatPeso(to.balance)} → ${formatPeso(toAfter)}`;
}
