import { describe, expect, it } from "vitest";
import { signInMethods } from "@/lib/profiles";
import { profileSchema } from "@/lib/validation/profile";

function firstError(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.success ? null : (result.error?.issues[0]?.message ?? null);
}

describe("profileSchema: Settings › Profile (8c)", () => {
  it("trims the name", () => {
    expect(profileSchema.parse({ displayName: "  Ana  " })).toEqual({ displayName: "Ana" });
  });

  it("needs a name, like sign-up", () => {
    expect(firstError(profileSchema.safeParse({ displayName: "   " }))).toBe("Tell us what to call you.");
  });

  it("keeps it to 40 characters, like the database check", () => {
    expect(profileSchema.safeParse({ displayName: "a".repeat(40) }).success).toBe(true);
    expect(firstError(profileSchema.safeParse({ displayName: "a".repeat(41) }))).toBe("Keep it to 40 characters or fewer.");
  });
});

describe("signInMethods: how someone signs in (8c)", () => {
  it("email only", () => {
    expect(signInMethods([{ provider: "email" }])).toEqual({ email: true, google: false, line: "Signed in with email · Google not connected" });
  });

  it("Google only: no password yet", () => {
    expect(signInMethods([{ provider: "google" }])).toEqual({ email: false, google: true, line: "Signed in with Google · No password yet" });
  });

  it("both", () => {
    expect(signInMethods([{ provider: "email" }, { provider: "google" }]).line).toBe("Signed in with email · Google connected");
  });

  it("no identities listed reads as email", () => {
    expect(signInMethods(undefined).email).toBe(true);
  });
});
