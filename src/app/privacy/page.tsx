import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";
import { PRIVACY } from "@/lib/legal-content";

export const metadata: Metadata = { title: "Privacy Notice · Chiwawallet" };

// Public, static (legal.md, task 8d). The wording is in lib/legal-content.ts.
export default function PrivacyPage() {
  return <LegalPage doc={PRIVACY} href="/privacy" />;
}
