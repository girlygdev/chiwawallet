import { ChevronRight, FileText, Mail, Shapes, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ProfileCard } from "@/components/settings/profile-card";
import { type SettingsLink, SettingsNav } from "@/components/settings/settings-nav";
import { SettingsSection } from "@/components/settings/settings-section";
import { LogOutButton } from "@/components/shell/log-out-button";
import { PageHeader } from "@/components/shell/page-header";
import { PageShell } from "@/components/shell/page-shell";
import { Skeleton, SkeletonRegion } from "@/components/skeleton";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { CATEGORIES_HREF } from "@/lib/categories";
import { consentLine, PRIVACY_EMAIL } from "@/lib/legal";
import { signInMethods } from "@/lib/profiles";
import { requireAppUser } from "@/lib/require-app-user";

export const metadata: Metadata = { title: "Settings · Chiwawallet" };

// Settings (settings.md §1, task 8c): a section menu on desktop and one card
// per section, each saving on its own. Phones see the same cards stacked;
// More links to them. Privacy & data came in 8d; Budget joins in 8l;
// Reminders stay hidden until push notifications (v1.1, owner Dec 2).
const LINKS: SettingsLink[] = [
  { id: "profile", label: "Profile" },
  { id: "categories", label: "Categories" },
  { id: "appearance", label: "Appearance" },
  { id: "privacy", label: "Privacy & data" },
  { id: "account", label: "Account" },
];

const ROW =
  "flex min-h-14 items-center gap-3 rounded-2xl border-[1.5px] border-line px-3.5 py-3 outline-link hover:bg-bg focus-visible:outline-2 focus-visible:outline-offset-2";
const TILE = "flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-mint text-link-hover";

export default function SettingsPage() {
  return (
    <PageShell>
      <PageHeader title="Settings" mobile={{ backHref: "/more", backLabel: "Back to More" }} />
      <div className="flex w-full max-w-4xl gap-6">
        <SettingsNav links={LINKS} />
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {/* Cache Components: the profile and email need the login (cookies). */}
          <Suspense fallback={<ProfileSkeleton />}>
            <ProfileSection />
          </Suspense>

          <SettingsSection id="categories" title="Categories" hint="Names, icons and 50/30/20 groups">
            <Link href={CATEGORIES_HREF} className={ROW}>
              <span className={TILE}>
                <Shapes aria-hidden size={20} />
              </span>
              <span className="flex-1 font-extrabold text-ink">Manage categories</span>
              <ChevronRight aria-hidden size={20} className="shrink-0 text-text-3" />
            </Link>
          </SettingsSection>

          <SettingsSection id="appearance" title="Appearance" hint="Light, dark or match your device">
            <ThemeToggle variant="labels" saveToProfile />
          </SettingsSection>

          <Suspense fallback={<SectionSkeleton />}>
            <PrivacySection />
          </Suspense>

          <SettingsSection id="account" title="Account" hint="Log out on this device only">
            <div className="w-full max-w-sm">
              <LogOutButton />
            </div>
          </SettingsSection>
        </div>
      </div>
    </PageShell>
  );
}

async function ProfileSection() {
  const { user, profile } = await requireAppUser();
  const methods = signInMethods(user.identities);
  return (
    <SettingsSection id="profile" title="Profile">
      <ProfileCard
        name={profile.display_name ?? ""}
        email={user.email ?? ""}
        verified={user.email_confirmed_at != null}
        hasPassword={methods.email}
        methodsLine={methods.line}
      />
    </SettingsSection>
  );
}

// Privacy & data (settings.md §1, task 8d): the consent line from
// profiles.consent_at, the legal pages and the contact address. Download CSV
// joins it in 8e.
async function PrivacySection() {
  const { profile } = await requireAppUser();
  return (
    <SettingsSection id="privacy" title="Privacy & data">
      <p className="text-[15px] leading-[1.6] text-text-2">
        {consentLine(profile.consent_at)} Your data is only used to run Chiwawallet and is never sold.
      </p>
      <div className="flex flex-col gap-2">
        <Link href="/privacy" className={ROW}>
          <span className={TILE}>
            <ShieldCheck aria-hidden size={20} />
          </span>
          <span className="flex-1 font-extrabold text-ink">Privacy Notice</span>
          <ChevronRight aria-hidden size={20} className="shrink-0 text-text-3" />
        </Link>
        <Link href="/terms" className={ROW}>
          <span className={TILE}>
            <FileText aria-hidden size={20} />
          </span>
          <span className="flex-1 font-extrabold text-ink">Terms of Use</span>
          <ChevronRight aria-hidden size={20} className="shrink-0 text-text-3" />
        </Link>
        <a href={`mailto:${PRIVACY_EMAIL}?subject=${encodeURIComponent("About my Chiwawallet data")}`} className={ROW}>
          <span className={TILE}>
            <Mail aria-hidden size={20} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-extrabold text-ink">Contact us about your data</span>
            <span className="truncate text-[13px] text-text-3">{PRIVACY_EMAIL}</span>
          </span>
        </a>
      </div>
    </SettingsSection>
  );
}

function SectionSkeleton() {
  return (
    <SkeletonRegion className="w-full">
      <Skeleton className="h-[300px] rounded-[20px]" />
    </SkeletonRegion>
  );
}

function ProfileSkeleton() {
  return (
    <SkeletonRegion className="w-full">
      <Skeleton className="h-[420px] rounded-[20px]" />
    </SkeletonRegion>
  );
}
