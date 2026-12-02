import { z } from "zod";
import { signUpSchema } from "@/lib/validation/auth";

// Settings › Profile (8c): the same name rules as sign-up, so a name that
// was fine then is fine now. The database also checks 1–40 characters.
export const profileSchema = signUpSchema.pick({ displayName: true });
export type ProfileInput = z.infer<typeof profileSchema>;
