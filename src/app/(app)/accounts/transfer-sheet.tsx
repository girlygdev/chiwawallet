"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { type EditableTransfer, TransferForm, type TransferPlace } from "@/components/accounts/transfer-form";
import { ConfirmDelete } from "@/components/confirm-delete";
import { Sheet } from "@/components/sheet";
import { transferLabel } from "@/lib/accounts";
import { formatPeso } from "@/lib/money";
import { formatShortDate } from "@/lib/periods";
import { deleteTransfer, saveTransfer, updateTransfer } from "./actions";

// Transfer, Edit transfer and the Delete dialog (accounts.md §5), following
// the page address like the account sheet:
//   /accounts?transfer=new            Move money
//   /accounts?transfer=<id>           Edit transfer
//   /accounts?deleteTransfer=<id>     Delete this transfer?
// Closing clears the address.
export function TransferSheet({
  places,
  transfers,
  today,
  firstPeriodStart,
}: {
  places: TransferPlace[];
  transfers: EditableTransfer[];
  today: string;
  firstPeriodStart: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const param = params.get("transfer");
  const editing = transfers.find((t) => t.id === param);
  const deleting = transfers.find((t) => t.id === params.get("deleteTransfer"));
  const sheetOpen = param === "new" || editing != null;
  const close = () => router.replace(pathname, { scroll: false });
  const nameOf = (id: string | null) => places.find((p) => p.id === id)?.name ?? "";

  return (
    <>
      <Sheet
        open={sheetOpen}
        onOpenChange={(next) => !next && close()}
        title={editing ? "Edit transfer" : "Move money"}
        description="Between Cash, your cards and e-wallets. Your total stays the same."
      >
        {sheetOpen && (
          <TransferForm
            // A fresh form per transfer, so its fields start from that transfer.
            key={editing?.id ?? "new"}
            places={places}
            transfer={editing}
            today={today}
            firstPeriodStart={firstPeriodStart}
            onSave={(input) => (editing ? updateTransfer(editing.id, input) : saveTransfer(input))}
            onDeleteRequest={editing ? () => router.replace(`${pathname}?deleteTransfer=${editing.id}`, { scroll: false }) : undefined}
            onDone={close}
          />
        )}
      </Sheet>

      {deleting && (
        <DeleteTransferDialog
          key={deleting.id}
          transfer={deleting}
          label={transferLabel(nameOf(deleting.fromAccountId), nameOf(deleting.toAccountId))}
          onClose={close}
        />
      )}
    </>
  );
}

// "Delete this transfer?" (delete-pattern.md level 2): a hard delete, so
// Keep it is focused first and there's no undo. Its fee goes with it.
function DeleteTransferDialog({ transfer, label, onClose }: { transfer: EditableTransfer; label: string; onClose: () => void }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const confirm = () => {
    setError(undefined);
    startTransition(async () => {
      const result = await deleteTransfer(transfer.id);
      if (result.formError) return setError(result.formError);
      router.refresh();
      onClose();
    });
  };

  return (
    <ConfirmDelete
      open
      onOpenChange={(next) => !next && !pending && onClose()}
      title="Delete this transfer?"
      description="The money goes back to where it came from."
      confirmLabel="Delete transfer"
      onConfirm={confirm}
      pending={pending}
      error={error}
    >
      {/* The item itself (delete-pattern.md §2.2). */}
      <div className="flex items-center justify-between gap-3 rounded-[14px] bg-bg px-4 py-3">
        <div className="min-w-0">
          <p className="truncate font-extrabold">{label}</p>
          <p className="text-[13px] text-text-3">{formatShortDate(transfer.date)}</p>
        </div>
        <p className="shrink-0 font-display text-lg font-semibold">{formatPeso(transfer.amount)}</p>
      </div>
      {transfer.fee > 0 && (
        <p className="text-sm">
          Its <span className="font-extrabold">{formatPeso(transfer.fee)}</span> fee is deleted too.
        </p>
      )}
    </ConfirmDelete>
  );
}
