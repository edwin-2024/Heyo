import { signIn } from "@/lib/auth/client";

export type SocialSignInResult =
  | { ok: true }
  | { ok: false; error: string };

type SocialSignInFn = (opts: {
  provider: "google";
  callbackURL: string;
}) => Promise<{ error?: { message?: string | null } | null } | undefined | void>;

/**
 * Initiates Google OAuth via `signIn.social` and normalizes both thrown
 * exceptions and `{ error }` responses returned when `throw: false` is active.
 */
export async function startGoogleOAuth(
  callbackURL = "/dashboard",
  fallbackMessage = "Failed to initiate Google sign in.",
  socialSignIn: SocialSignInFn = signIn.social
): Promise<SocialSignInResult> {
  try {
    const res = await socialSignIn({
      provider: "google",
      callbackURL,
    });

    if (res && "error" in res && res.error) {
      return {
        ok: false,
        error: res.error.message || fallbackMessage,
      };
    }

    return { ok: true };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message || fallbackMessage : fallbackMessage,
    };
  }
}
