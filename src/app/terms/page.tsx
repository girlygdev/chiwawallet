import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";
import { TERMS } from "@/lib/legal-content";

export const metadata: Metadata = { title: "Terms of Use · Chiwawallet" };

// Public, static (legal.md, task 8d). The wording is in lib/legal-content.ts.
export default function TermsPage() {
  return <LegalPage doc={TERMS} href="/terms" />;
}
