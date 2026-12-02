"use server";

import { revalidatePath } from "next/cache";
import { appUrl } from "@/lib/app-url";
import { createClient } from "@/lib/supabase/server";
import { type ProfileInput, profileSchema } from "@/lib/validation/profile";

export type ProfileResult = {
  ok?: true;
  fieldErrors?: Partial<Record<keyof ProfileInput, string>>;
  formError?: string;
};

const SOMETHING_WRONG = "Something went wrong on our side. Please try again.";

/**
 * Settings › Profile (8c): saves "What should we call you?". Checked again
 * here with the same Zod rules as the form. RLS and the column grant only
 * let users change their own display_name.
 */
export async function updateDisplayName(input: ProfileInput): Promise<ProfileResult> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    return { fieldErrors: { displayName: parsed.error.issues[0]?.message } };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { formError: "Your session ended. Log in again." };

  const { error } = await supabase
    .from("profiles")
    .update({ display_name: parsed.data.displayName })
    .eq("user_id", user.id);
  if (error) {
    console.error("updateDisplayName failed", error.code, error.message);
    return { formError: SOMETHING_WRONG };
  }

  // The name shows in the sidebar chip, the greetings and More: refresh them all.
  revalidatePath("/", "layout");
  return { ok: true };
}

export type PasswordEmailResult = { ok?: true; formError?: string };

/**
 * Change password (or Set a password, for Google-only accounts): emails the
 * logged-in user a reset link, the same one Forgot password sends. It only
 * ever goes to the account's own address, so someone holding a stolen
 * session can't change the password without the inbox (owner, Dec 2).
 */
export async function sendPasswordEmail(): Promise<PasswordEmailResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return { formError: "Your session ended. Log in again." };

  const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
    redirectTo: await appUrl("/auth/reset"),
  });
  if (error) {
    if (error.code === "over_email_send_rate_limit" || error.code === "over_request_rate_limit") {
      return { formError: "We just sent one. Wait a minute, then try again." };
    }
    console.error("sendPasswordEmail failed", error.code, error.message);
    return { formError: SOMETHING_WRONG };
  }
  return { ok: true };
}
