import { signIn } from "@/lib/auth/client";
import { formatAuthError, type AuthErrorLike } from "@/lib/auth/errors";

export type SocialSignInResult =
  | { ok: true }
  | { ok: false; error: string };

type SocialSignInResponse = {
  error?: AuthErrorLike | null;
  data?: { url?: string | null; redirect?: boolean } | null;
};

type SocialSignInFn = (opts: {
  provider: "google";
  callbackURL: string;
}) => Promise<SocialSignInResponse | undefined | void>;

function isSafeRedirectUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return (
      value.startsWith("/") &&
      !value.startsWith("//") &&
      !value.startsWith("/\\")
    );
  }
}

/**
 * Initiates Google OAuth via `signIn.social` and normalizes thrown
 * exceptions, `{ error }` responses (`throw: false`), and non-redirecting
 * responses missing a safe OAuth URL so callers never leave loading state stuck.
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
        error: formatAuthError(res.error, fallbackMessage),
      };
    }

    if (res && "data" in res) {
      const redirectUrl = res.data?.url?.trim();
      if (!redirectUrl || !isSafeRedirectUrl(redirectUrl)) {
        return {
          ok: false,
          error: fallbackMessage,
        };
      }
    }

    return { ok: true };
  } catch (err: unknown) {
    return {
      ok: false,
      error: formatAuthError(
        err instanceof Error ? { message: err.message } : null,
        fallbackMessage
      ),
    };
  }
}
