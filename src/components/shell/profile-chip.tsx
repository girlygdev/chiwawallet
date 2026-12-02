import { getCurrentProfile } from "@/lib/current-profile";
import { ProfileMenu } from "./profile-menu";

// Bottom of the desktop sidebar (app-shell.md §2): an initial circle and the
// display name, as a button that opens a menu with Log out (owner, Dec 2).
// The name is read here on the server; the menu itself is a client component.
export async function ProfileChip() {
  const profile = await getCurrentProfile();
  const name = profile?.display_name ?? "You";
  // First character as the initial; Array.from keeps emoji and accents whole.
  const initial = Array.from(name)[0]?.toUpperCase() ?? "?";

  return <ProfileMenu name={name} initial={initial} />;
}

// Same size as the chip while the profile loads, so nothing jumps.
export function ProfileChipSkeleton() {
  return <div aria-hidden className="h-[52px] rounded-[12px] bg-track" />;
}
