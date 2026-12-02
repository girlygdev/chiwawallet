"use client";

import { Menu } from "@base-ui/react/menu";
import { LogOut } from "lucide-react";
import { useTransition } from "react";
import { logOut } from "@/app/(auth)/actions";

// The desktop profile chip as a menu button (owner, Dec 2): clicking it opens
// a menu above it with Log out. Base UI's Menu gives it the menu role, arrow
// keys, Esc and focus return. Log out is the same Server Action as Settings'
// button: this device only, then /login. Settings keeps its own button.
export function ProfileMenu({ name, initial }: { name: string; initial: string }) {
  const [pending, startTransition] = useTransition();

  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={`${name}, account menu`}
        className="flex min-h-[52px] w-full items-center gap-2.5 rounded-[12px] bg-bg px-3 py-2.5 text-left outline-link hover:bg-mint focus-visible:outline-2 focus-visible:outline-offset-2 data-popup-open:bg-mint"
      >
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-green-700 font-display text-base font-semibold text-white"
        >
          {initial}
        </span>
        <span className="min-w-0 truncate text-sm font-extrabold text-ink">{name}</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="start" sideOffset={6} className="z-50">
          <Menu.Popup className="flex min-w-52 flex-col rounded-[14px] border-[1.5px] border-line bg-surface p-1.5 shadow-xl outline-none">
            <Menu.Item
              disabled={pending}
              // The action redirects to /login, so nothing runs after it.
              onClick={() => startTransition(() => logOut())}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-3 text-[15px] font-bold text-ink outline-none select-none data-disabled:opacity-60 data-highlighted:bg-mint"
            >
              <LogOut aria-hidden size={20} />
              {pending ? "Logging out…" : "Log out"}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
