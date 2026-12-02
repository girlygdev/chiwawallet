import { headers } from "next/headers";

// Full URL for an email link to land on. It must be covered by Supabase →
// Authentication → URL Configuration → Redirect URLs, or Supabase ignores it.
// Server only (reads the request headers). Shared by the auth and Settings
// actions (moved out of (auth)/actions.ts in 8c).
export async function appUrl(path: string) {
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  return `${origin}${path}`;
}
