import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfileCard } from "@/components/settings/profile-card";
import { PageHeader } from "@/components/shell/page-header";
import { PageShell } from "@/components/shell/page-shell";
import { Skeleton, SkeletonRegion } from "@/components/skeleton";
import { signInMethods } from "@/lib/profiles";
import { requireAppUser } from "@/lib/require-app-user";

export const metadata: Metadata = { title: "Profile · Chiwawallet" };

// The phone's Profile page (settings.md fix #4, task 8c), opened from the
// profile card on More: the desktop Profile section as its own page.
export default function ProfilePage() {
  return (
    <PageShell>
      <PageHeader title="Profile" mobile={{ backHref: "/more", backLabel: "Back to More" }} eyebrow="Settings" />
      <Suspense
        fallback={
          <SkeletonRegion className="w-full max-w-2xl">
            <Skeleton className="h-[420px] rounded-[20px]" />
          </SkeletonRegion>
        }
      >
        <ProfileContent />
      </Suspense>
    </PageShell>
  );
}

async function ProfileContent() {
  const { user, profile } = await requireAppUser();
  const methods = signInMethods(user.identities);
  return (
    <div className="w-full max-w-2xl rounded-[20px] border-[1.5px] border-line bg-surface p-[18px]">
      <ProfileCard
        name={profile.display_name ?? ""}
        email={user.email ?? ""}
        verified={user.email_confirmed_at != null}
        hasPassword={methods.email}
        methodsLine={methods.line}
      />
    </div>
  );
}
