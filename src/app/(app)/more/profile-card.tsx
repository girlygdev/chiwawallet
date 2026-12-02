import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Skeleton } from "@/components/skeleton";
import { describeSchedule, scheduleFromBudget } from "@/lib/periods";
import { requireAppUser } from "@/lib/require-app-user";

// More's profile card (more-and-categories.md §1, task 8c): the page's one
// sticker. The initial, name, email and pay schedule; it opens Profile.
export async function MoreProfileCard() {
  const { user, profile, budget } = await requireAppUser();
  const name = profile.display_name ?? "You";
  // First character as the initial; Array.from keeps emoji and accents whole.
  const initial = Array.from(name)[0]?.toUpperCase() ?? "?";

  return (
    <Link
      href="/settings/profile"
      className="flex items-center gap-3.5 rounded-[20px] border-2 border-sticker bg-surface p-4 shadow-sticker-sm outline-link focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <span
        aria-hidden
        className="flex size-14 shrink-0 items-center justify-center rounded-full bg-green-700 font-display text-2xl font-semibold text-white"
      >
        {initial}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-display text-xl font-semibold text-ink">{name}</span>
        <span className="truncate text-[13px] text-text-2">{user.email}</span>
        <span className="truncate text-[13px] text-text-3">{describeSchedule(scheduleFromBudget(budget))}</span>
      </span>
      <ChevronRight aria-hidden size={20} className="shrink-0 text-text-3" />
    </Link>
  );
}

export function MoreProfileCardSkeleton() {
  return <Skeleton className="h-[92px] rounded-[20px]" />;
}
