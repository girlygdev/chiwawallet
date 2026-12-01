"use server";

import { z } from "zod";
import { canEditStartingBalance, transferLabel } from "@/lib/accounts";
import { currentPeriod, getOrCreatePeriod } from "@/lib/budget-periods";
import { todayInManila } from "@/lib/periods";
import { requireAppUser } from "@/lib/require-app-user";
import { createClient } from "@/lib/supabase/server";
import { type AccountFormInput, accountSchema } from "@/lib/validation/account";
import { SOMETHING_WRONG, toFieldErrors } from "@/lib/validation/field-errors";
import { type TransferFormInput, transferSchemaFor } from "@/lib/validation/transfer";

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

// ---------------------------------------------------------------------------
// Transfers (accounts.md §5, task 2e)
// ---------------------------------------------------------------------------

export type TransferResult = {
  ok?: true;
  formError?: string;
  fieldErrors?: Partial<Record<keyof TransferFormInput, string>>;
};

const TRANSFER_GONE = "That transfer no longer exists. Refresh the page.";
const softDelete = () => ({ deleted_at: new Date().toISOString() });

/** A transfer from BPI to GCash, with an optional fee taken from BPI. */
export async function saveTransfer(input: TransferFormInput): Promise<TransferResult> {
  return writeTransfer(input, null);
}

/** Edit transfer: the same checks; the fee is added, changed or removed with it. */
export async function updateTransfer(id: string, input: TransferFormInput): Promise<TransferResult> {
  if (!z.uuid().safeParse(id).success) return { formError: SOMETHING_WRONG };
  return writeTransfer(input, id);
}

/**
 * Saves a transfer and its fee. The fee is an expense from the From place,
 * in Bank fees, linked by `fee_transaction_id`. Two writes, not one: if the
 * transfer fails after a new fee was saved, the fee is soft-deleted again,
 * so nothing is half-done (the same way payDebt() works).
 */
async function writeTransfer(input: TransferFormInput, id: string | null): Promise<TransferResult> {
  const { budget } = await requireAppUser();
  const supabase = await createClient();
  const today = todayInManila(new Date());
  const { data: first, error: firstError } = await supabase
    .from("budget_periods")
    .select("start_date")
    .eq("budget_id", budget.id)
    .order("start_date")
    .limit(1)
    .maybeSingle();
  if (firstError) return transferFail("load the first period", firstError);

  const parsed = transferSchemaFor({ today, firstPeriodStart: first?.start_date ?? today }).safeParse(input);
  if (!parsed.success) return { fieldErrors: toFieldErrors<TransferFormInput>(parsed.error.issues) };
  const values = parsed.data;

  let old: { fee_transaction_id: string | null; from_account_id: string | null; to_account_id: string | null } | null = null;
  if (id) {
    const { data, error } = await supabase
      .from("transfers")
      .select("fee_transaction_id, from_account_id, to_account_id")
      .eq("id", id)
      .maybeSingle();
    if (error) return transferFail("load the transfer", error);
    if (!data) return { formError: TRANSFER_GONE };
    old = data;
  }

  // Both places: the user's own (RLS) and still open, or Cash. A removed
  // account can stay on a transfer that already had it.
  const ids = [values.fromAccountId, values.toAccountId].filter((a): a is string => a != null);
  const { data: accounts, error: accountsError } = ids.length
    ? await supabase.from("accounts").select("id, name, removed_at").in("id", ids)
    : { data: [], error: null };
  if (accountsError) return transferFail("load accounts", accountsError);
  const places = [
    ["fromAccountId", values.fromAccountId],
    ["toAccountId", values.toAccountId],
  ] as const;
  for (const [field, place] of places) {
    if (place == null) continue;
    const account = accounts.find((a) => a.id === place);
    const keeps = old != null && (old.from_account_id === place || old.to_account_id === place);
    if (!account || (account.removed_at != null && !keeps)) {
      return { fieldErrors: { [field]: "Pick Cash or one of your open accounts." } };
    }
  }
  const nameOf = (place: string | null) => (place == null ? "Cash" : (accounts.find((a) => a.id === place)?.name ?? ""));

  // The fee's row: kept and changed, made, or deleted.
  let feeId = old?.fee_transaction_id ?? null;
  let madeFee: string | null = null;
  if (values.fee > 0) {
    const category = await bankFeesCategory();
    if ("formError" in category) return category;
    const period = await getOrCreatePeriod(supabase, budget, values.date);
    const fee = {
      period_id: period.id,
      category_id: category.id,
      amount: values.fee,
      date: values.date,
      // "Transfer fee: BPI → GCash", so Activity says what it was.
      note: `Transfer fee: ${transferLabel(nameOf(values.fromAccountId), nameOf(values.toAccountId))}`.slice(0, 100),
      account_id: values.fromAccountId,
    };
    if (feeId) {
      const { data, error } = await supabase.from("transactions").update(fee).eq("id", feeId).is("deleted_at", null).select("id");
      if (error) return transferFail("update the fee", error);
      // The fee was deleted on its own in Activity: make a new one.
      if (data.length === 0) feeId = null;
    }
    if (!feeId) {
      const { data, error } = await supabase.from("transactions").insert({ ...fee, type: "expense" }).select("id").single();
      if (error) return transferFail("save the fee", error);
      feeId = madeFee = data.id;
    }
  } else if (feeId) {
    // No fee any more: delete it (soft, like every transaction) and unlink it.
    const { error } = await supabase.from("transactions").update(softDelete()).eq("id", feeId);
    if (error) return transferFail("remove the fee", error);
    feeId = null;
  }

  const row = {
    from_account_id: values.fromAccountId,
    to_account_id: values.toAccountId,
    amount: values.amount,
    date: values.date,
    note: values.note,
    fee_transaction_id: feeId,
  };
  const { error } = id ? await supabase.from("transfers").update(row).eq("id", id) : await supabase.from("transfers").insert(row);
  if (error) {
    // Undo a fee made just now, so there's no fee without its transfer.
    if (madeFee) await supabase.from("transactions").update(softDelete()).eq("id", madeFee);
    return transferFail(id ? "update transfer" : "save transfer", error);
  }
  return { ok: true };
}

/**
 * Delete transfer (accounts.md §5): hard delete behind a confirm dialog
 * (only transactions and plan items are soft-deleted), and its fee with it.
 */
export async function deleteTransfer(id: string): Promise<{ ok?: true; formError?: string }> {
  await requireAppUser();
  if (!z.uuid().safeParse(id).success) return { formError: SOMETHING_WRONG };
  const supabase = await createClient();
  const { data, error } = await supabase.from("transfers").delete().eq("id", id).select("fee_transaction_id");
  if (error) return transferFail("delete transfer", error);
  if (data.length === 0) return { formError: TRANSFER_GONE };
  const feeId = data[0].fee_transaction_id;
  if (feeId) {
    const { error: feeError } = await supabase.from("transactions").update(softDelete()).eq("id", feeId);
    if (feeError) return transferFail("remove the fee", feeError);
  }
  return { ok: true };
}

/**
 * The Bank fees category (Dec 1): a default, but an ordinary category the
 * user can rename or delete, so it's found by name and made again if gone.
 */
async function bankFeesCategory(): Promise<{ id: string } | { formError: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("categories")
    .select("id")
    .eq("kind", "expense")
    .is("system_key", null)
    .ilike("name", "Bank fees")
    .limit(1)
    .maybeSingle();
  if (error) return transferFail("find Bank fees", error);
  if (data) return data;
  const { data: made, error: makeError } = await supabase
    .from("categories")
    .insert({ name: "Bank fees", kind: "expense", budget_group: "needs", icon: "landmark", color: "blue" })
    .select("id")
    .single();
  if (makeError) return transferFail("make Bank fees", makeError);
  return made;
}

function transferFail(what: string, error: { code?: string; message: string }): { formError: string } {
  console.error(`accounts: couldn't ${what}`, error.code, error.message);
  return { formError: SOMETHING_WRONG };
}
