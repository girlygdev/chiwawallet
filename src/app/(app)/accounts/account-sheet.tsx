"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { AccountForm, type EditableAccount } from "@/components/accounts/account-form";
import { ConfirmDelete } from "@/components/confirm-delete";
import { Sheet } from "@/components/sheet";
import { accountKindLabel } from "@/lib/accounts";
import { formatPeso } from "@/lib/money";
import { addAccount, deleteAccount, updateAccount } from "./actions";

export type SheetAccount = EditableAccount & {
  /** What it holds now (accountBalances()). */
  balance: number;
  /** Bills paid from it, which go back to Cash if it's removed. */
  bills: number;
};

// New / Edit account and the Delete dialog, following the page address like
// Bills, so the + button and each row can be plain links:
//   /accounts?add=1          New account
//   /accounts?edit=<id>      Edit account
//   /accounts?delete=<id>    Delete (or Remove) account?
// Closing clears the address.
export function AccountSheet({ accounts }: { accounts: SheetAccount[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const find = (key: string) => accounts.find((a) => a.id === params.get(key));
  const editing = find("edit");
  const deleting = find("delete");
  const adding = params.get("add") != null;
  const sheetOpen = adding || editing != null;
  const close = () => router.replace(pathname, { scroll: false });

  return (
    <>
      <Sheet
        open={sheetOpen}
        onOpenChange={(next) => !next && close()}
        title={editing ? "Edit account" : "New account"}
        description="A debit card or e-wallet that holds money."
      >
        {sheetOpen && (
          <AccountForm
            // A fresh form per account, so its fields start from that account.
            key={editing?.id ?? "add"}
            account={editing}
            onSave={(input) => (editing ? updateAccount(editing.id, input) : addAccount(input))}
            onDeleteRequest={editing ? () => router.replace(`${pathname}?delete=${editing.id}`, { scroll: false }) : undefined}
            onDone={close}
          />
        )}
      </Sheet>

      {deleting && <DeleteAccountDialog key={deleting.id} account={deleting} onClose={close} />}
    </>
  );
}

// "Delete BPI?" or "Remove BPI?" (accounts.md §4, delete-pattern.md level
// 2). Never used: deleted. Used: removed, keeping its history. Keep it is
// focused first; there's no undo.
function DeleteAccountDialog({ account, onClose }: { account: SheetAccount; onClose: () => void }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const verb = account.used ? "Remove" : "Delete";

  const confirm = () => {
    setError(undefined);
    startTransition(async () => {
      const result = await deleteAccount(account.id);
      if (result.formError) return setError(result.formError);
      router.refresh();
      onClose();
    });
  };

  return (
    <ConfirmDelete
      open
      onOpenChange={(next) => !next && !pending && onClose()}
      title={`${verb} ${account.name}?`}
      description={
        account.used
          ? "Past transactions stay in Activity. You won't be able to pick it again."
          : "It disappears from your accounts."
      }
      confirmLabel={`${verb} account`}
      pendingLabel={account.used ? "Removing…" : "Deleting…"}
      onConfirm={confirm}
      pending={pending}
      error={error}
    >
      {/* The item itself (delete-pattern.md §2.2). */}
      <div className="flex items-center justify-between gap-3 rounded-[14px] bg-bg px-4 py-3">
        <div className="min-w-0">
          <p className="truncate font-extrabold">{account.name}</p>
          <p className="text-[13px] text-text-3">{accountKindLabel(account.kind)}</p>
        </div>
        <p className="shrink-0 font-display text-lg font-semibold">{formatPeso(account.balance)}</p>
      </div>

      {/* The effect in pesos (§2.3). */}
      <ul className="flex flex-col gap-1 text-sm">
        {!account.used && account.startingBalance > 0 && (
          <li>
            Your money goes down by <span className="font-extrabold">{formatPeso(account.startingBalance)}</span>, its starting balance.
          </li>
        )}
        {account.used && account.balance !== 0 && (
          <li>
            <span className="font-extrabold">{formatPeso(account.balance)}</span> is still in it and still counts in your total.
          </li>
        )}
        {account.bills > 0 && (
          <li>
            {account.bills === 1 ? "1 bill" : `${account.bills} bills`} will be paid from Cash.
          </li>
        )}
      </ul>
    </ConfirmDelete>
  );
}
