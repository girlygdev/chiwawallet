import type { SupabaseClient } from "@supabase/supabase-js";
import { type AccountKind, accountBalances } from "@/lib/accounts";
import type { Database } from "@/lib/supabase/types";

// The accounts offered in "Paid with", "Received in" and "Paid from" (task
// 2d), with their balances. Server only: reads with the logged-in user's
// client, so RLS limits it to their own rows.

/** An account a form can pick. */
export type AccountChoice = {
  id: string;
  name: string;
  kind: AccountKind;
  /** accountBalances(): what it holds now. */
  balance: number;
  /** Removed accounts aren't offered, except on a row already on one. */
  removed: boolean;
};

/**
 * Every account with its balance, removed ones too (an old row may be on
 * one), by name. Balances come from every row on an account and every
 * transfer, never stored. Empty without accounts.
 */
export async function loadAccountChoices(supabase: SupabaseClient<Database>): Promise<AccountChoice[]> {
  const [accounts, rows, transfers] = await Promise.all([
    supabase.from("accounts").select("id, name, kind, starting_balance, started_on, removed_at").order("name"),
    supabase.from("transactions").select("account_id, type, amount, card_id, deleted_at").not("account_id", "is", null).is("deleted_at", null),
    supabase.from("transfers").select("from_account_id, to_account_id, amount"),
  ]);
  for (const result of [accounts, rows, transfers]) {
    if (result.error) throw new Error(`Couldn't load your accounts: ${result.error.message}`, { cause: result.error });
  }
  if (accounts.data!.length === 0) return [];
  // The type strings are the four transaction types (check constraint).
  const balances = accountBalances(null, accounts.data!, rows.data as Parameters<typeof accountBalances>[2], transfers.data!);
  return accounts.data!.map((a) => ({
    id: a.id,
    name: a.name,
    // The check constraint allows only these.
    kind: a.kind as AccountKind,
    balance: balances.accounts[a.id] ?? 0,
    removed: a.removed_at != null,
  }));
}
