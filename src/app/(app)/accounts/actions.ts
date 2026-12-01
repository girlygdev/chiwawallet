"use server";

import { z } from "zod";
import { canEditStartingBalance } from "@/lib/accounts";
import { currentPeriod } from "@/lib/budget-periods";
import { todayInManila } from "@/lib/periods";
import { requireAppUser } from "@/lib/require-app-user";
import { createClient } from "@/lib/supabase/server";
import { type AccountFormInput, accountSchema } from "@/lib/validation/account";
import { SOMETHING_WRONG, toFieldErrors } from "@/lib/validation/field-errors";

// New, Edit and Delete account (accounts.md §3–4, task 2c). RLS limits every
// query to the user's own accounts; the database also checks the name, the
// type, ₱0 or more, and that the start day can't be set.

export type AccountResult = {
  ok?: true;
  formError?: string;
  fieldErrors?: Partial<Record<keyof AccountFormInput, string>>;
};

const GONE = "That account no longer exists. Refresh the page.";

export async function addAccount(input: AccountFormInput): Promise<AccountResult> {
  await requireAppUser();
  const parsed = accountSchema.safeParse(input);
  if (!parsed.success) return { fieldErrors: toFieldErrors<AccountFormInput>(parsed.error.issues) };
  const { name, kind, startingBalance } = parsed.data;

  const supabase = await createClient();
  // started_on is today in Manila: the database's default, never sent.
  const { error } = await supabase.from("accounts").insert({ name, kind, starting_balance: startingBalance });
  if (error) return fail("add account", error, name);
  return { ok: true };
}

export async function updateAccount(id: string, input: AccountFormInput): Promise<AccountResult> {
  const { budget } = await requireAppUser();
  if (!z.uuid().safeParse(id).success) return { formError: SOMETHING_WRONG };
  const parsed = accountSchema.safeParse(input);
  if (!parsed.success) return { fieldErrors: toFieldErrors<AccountFormInput>(parsed.error.issues) };
  const { name, kind, startingBalance } = parsed.data;

  const supabase = await createClient();
  const { data: account, error: loadError } = await supabase
    .from("accounts")
    .select("starting_balance, started_on, removed_at")
    .eq("id", id)
    .maybeSingle();
  if (loadError) return fail("load account", loadError, name);
  if (!account || account.removed_at != null) return { formError: GONE };

  // The starting balance is locked once its period has passed (owner, Dec 1).
  if (startingBalance !== account.starting_balance) {
    const period = await currentPeriod(supabase, budget, todayInManila(new Date()));
    if (!canEditStartingBalance(account.started_on, period.firstDay)) {
      return { fieldErrors: { startingBalance: "This was set in an earlier period. Use a transfer or an expense to correct it." } };
    }
  }

  const { error } = await supabase.from("accounts").update({ name, kind, starting_balance: startingBalance }).eq("id", id);
  if (error) return fail("update account", error, name);
  return { ok: true };
}

export type DeleteAccountResult = { ok?: true; removed?: boolean; formError?: string };

/**
 * Delete account (accounts.md §4): an account nothing has used is deleted;
 * one with transactions or transfers can't be (the foreign keys refuse it),
 * so it's removed instead: kept for its history, never offered again, and
 * its bills move back to Cash (a database trigger). `removed` says which.
 */
export async function deleteAccount(id: string): Promise<DeleteAccountResult> {
  await requireAppUser();
  if (!z.uuid().safeParse(id).success) return { formError: SOMETHING_WRONG };
  const supabase = await createClient();

  const { data: deleted, error } = await supabase.from("accounts").delete().eq("id", id).select("id");
  if (!error) return deleted.length > 0 ? { ok: true, removed: false } : { formError: GONE };
  // 23503: something still points at it, so keep it and mark it removed.
  if (error.code !== "23503") {
    console.error("accounts: couldn't delete account", error.code, error.message);
    return { formError: SOMETHING_WRONG };
  }
  const { data: removed, error: removeError } = await supabase
    .from("accounts")
    .update({ removed_at: new Date().toISOString() })
    .eq("id", id)
    .is("removed_at", null)
    .select("id");
  if (removeError) {
    console.error("accounts: couldn't remove account", removeError.code, removeError.message);
    return { formError: SOMETHING_WRONG };
  }
  return removed.length > 0 ? { ok: true, removed: true } : { formError: GONE };
}

function fail(what: string, error: { code?: string; message: string }, name: string): AccountResult {
  // 23505: the unique index on names in use (ignoring case and outer spaces).
  if (error.code === "23505") return { fieldErrors: { name: `You already have an account called ${name}.` } };
  // 23514: a check failed; the schema already covers each one, so it's a race or tampering.
  console.error(`accounts: couldn't ${what}`, error.code, error.message);
  return { formError: SOMETHING_WRONG };
}
