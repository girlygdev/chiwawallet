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
