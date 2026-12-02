import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@/lib/supabase/types";

export type Profile = Tables<"profiles">;

// The logged-in user's profile, or null if there isn't one (logged out, or
// the database couldn't be reached). RLS only returns the caller's own row,
// so no user ID filter is needed; maybeSingle() turns "no row" into null.
export async function getMyProfile(supabase: SupabaseClient<Database>): Promise<Profile | null> {
  const { data, error } = await supabase.from("profiles").select("*").maybeSingle();
  if (error) {
    console.error("getMyProfile failed", error.code, error.message);
    return null;
  }
  return data;
}

/**
 * How someone signs in, from their Supabase auth identities (Settings ›
 * Profile, 8c). `email` means they have a password; a Google-only account
 * doesn't, so its Change password button reads "Set a password". With no
 * identities listed, assume email (sign-up's default).
 */
export function signInMethods(identities: { provider: string }[] | undefined): {
  email: boolean;
  google: boolean;
  line: string;
} {
  const providers = new Set((identities ?? []).map((i) => i.provider));
  const google = providers.has("google");
  const email = providers.has("email") || !google;
  const line = email
    ? `Signed in with email · Google ${google ? "connected" : "not connected"}`
    : "Signed in with Google · No password yet";
  return { email, google, line };
}
