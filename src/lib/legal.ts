import { format, parseISO } from "date-fns";
import { todayInManila } from "@/lib/periods";

// The Privacy Notice and Terms version: their "Last updated" date (legal.md).
// Saved as profiles.consent_version whenever someone agrees, so we know which
// text each person accepted. Change it only when the notice changes in a way
// that matters; users who agreed to an older version will then be asked again.
// Kept at Nov 14 when the real pages replaced the placeholders (owner, Dec 2):
// they say what the sign-up screen already promised.
export const CONSENT_VERSION = "2026-11-14";

/** The contact for data requests ("Contact us about your data", the Privacy Notice). */
export const PRIVACY_EMAIL = "girlygado.dev@gmail.com";

/** "Nov 14, 2026": the legal pages' "Last updated" date, from the version. */
export function lastUpdated(): string {
  return format(parseISO(CONSENT_VERSION), "MMM d, yyyy");
}

/**
 * Settings › Privacy & data (settings.md §1, 8d): the day they agreed, from
 * profiles.consent_at (a timestamp), read as a Manila date.
 */
export function consentLine(consentAt: string | null): string {
  if (!consentAt) return "We don't have a record of your consent yet.";
  const day = format(parseISO(todayInManila(new Date(consentAt))), "MMM d, yyyy");
  return `You agreed to the Privacy Notice on ${day}.`;
}
