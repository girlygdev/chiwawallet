"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { BadgeCheck, KeyRound } from "lucide-react";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { sendPasswordEmail, updateDisplayName } from "@/app/(app)/settings/actions";
import { FormError } from "@/components/auth/form-error";
import { SubmitButton } from "@/components/auth/submit-button";
import { TextField } from "@/components/auth/text-field";
import { useAppToast } from "@/components/transactions/add-transaction-provider";
import { type ProfileInput, profileSchema } from "@/lib/validation/profile";

const LABEL = "text-sm font-bold text-ink";

/**
 * Settings › Profile (settings.md §1, task 8c): the name form, the email
 * (read only, "Contact us to change your email", fix #6), Change password
 * as an emailed link, and how they sign in. Used on the desktop Settings
 * page and the phone's /settings/profile page.
 */
export function ProfileCard({
  name,
  email,
  verified,
  hasPassword,
  methodsLine,
}: {
  name: string;
  email: string;
  verified: boolean;
  /** signInMethods().email: Google-only accounts get "Set a password". */
  hasPassword: boolean;
  /** signInMethods().line: "Signed in with email · Google not connected". */
  methodsLine: string;
}) {
  const showToast = useAppToast();
  const [formError, setFormError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isDirty },
  } = useForm<ProfileInput>({
    resolver: zodResolver(profileSchema),
    mode: "onTouched",
    defaultValues: { displayName: name },
  });

  const onSubmit = (values: ProfileInput) => {
    setFormError(undefined);
    startTransition(async () => {
      const result = await updateDisplayName(values);
      if (result.ok) {
        // The saved (trimmed) name becomes the new starting point, so Save
        // turns off again until the next change. Focus stays put.
        reset({ displayName: values.displayName.trim() });
        showToast({ id: Date.now(), text: "Name saved" });
        return;
      }
      if (result.formError) setFormError(result.formError);
      const message = result.fieldErrors?.displayName;
      if (message) setError("displayName", { message }, { shouldFocus: true });
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3">
        <TextField
          id="displayName"
          label="What should we call you?"
          autoComplete="nickname"
          placeholder="e.g. Ana"
          error={errors.displayName?.message}
          {...register("displayName")}
        />
        <FormError message={formError} />
        <SubmitButton pending={pending} pendingLabel="Saving…" disabled={!isDirty} className="h-12 text-base md:w-auto md:self-start md:px-6">
          Save name
        </SubmitButton>
      </form>

      <div className="flex flex-col gap-1.5 border-t border-line pt-4">
        <p className={LABEL}>Email</p>
        <p className="flex flex-wrap items-center gap-2 text-base font-semibold break-all text-ink">
          {email}
          {verified && (
            <span className="inline-flex items-center gap-1 rounded-full bg-mint px-2 py-0.5 text-xs font-extrabold text-link-hover">
              <BadgeCheck aria-hidden size={14} />
              Verified
            </span>
          )}
        </p>
        <p className="text-[13px] text-text-3">Contact us to change your email.</p>
      </div>

      <div className="flex flex-col gap-2 border-t border-line pt-4">
        <p className={LABEL}>Password</p>
        <PasswordButton hasPassword={hasPassword} email={email} />
        <p className="text-[13px] text-text-3">{methodsLine}</p>
      </div>
    </div>
  );
}

// Sends the reset link to the account's own email; no new password is typed here.
function PasswordButton({ hasPassword, email }: { hasPassword: boolean; email: string }) {
  const [state, setState] = useState<{ sent?: true; error?: string }>({});
  const [pending, startTransition] = useTransition();

  const send = () =>
    startTransition(async () => {
      const result = await sendPasswordEmail();
      setState(result.ok ? { sent: true } : { error: result.formError });
    });

  return (
    <>
      <button
        type="button"
        onClick={send}
        disabled={pending}
        aria-describedby="password-status"
        className="flex h-11 items-center justify-center gap-2 self-start rounded-[12px] border-[1.5px] border-line bg-surface px-4 text-[15px] font-bold text-ink outline-link hover:bg-mint focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
      >
        <KeyRound aria-hidden size={18} />
        {pending ? "Sending…" : hasPassword ? "Change password" : "Set a password"}
      </button>
      {/* Announced when it changes, without moving focus. */}
      <p id="password-status" aria-live="polite" className="text-[13px] font-bold">
        {state.sent && <span className="text-link-hover">We sent a link to {email}. It works for 1 hour.</span>}
        {state.error && <span className="text-bad-fg">{state.error}</span>}
      </p>
    </>
  );
}
