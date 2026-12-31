export interface AuthErrorLike {
  code?: string | null;
  message?: string | null;
  error?: string | null;
  status?: number | null;
}

const INVALID_ORIGIN_PATTERN = /origin is not a trusted domain|invalid_origin/i;
const INVALID_CALLBACK_PATTERN = /invalid callbackurl|invalid_callbackurl/i;
const BARE_HTTP_403_PATTERN = /^HTTP 403\b/i;

/**
 * Formats Neon Auth / Better Auth errors into clear, actionable messages so
 * users never see bare transport strings like "HTTP 403".
 */
export function formatAuthError(
  error: AuthErrorLike | null | undefined,
  fallbackMessage: string,
  currentOrigin?: string
): string {
  const code = error?.code?.trim().toUpperCase() || "";
  const rawMessage = error?.message?.trim() || error?.error?.trim() || "";
  const originHint =
    currentOrigin ||
    (typeof window !== "undefined" ? window.location.origin : "");

  const originSuffix = originHint ? ` (${originHint})` : "";

  if (
    code === "INVALID_ORIGIN" ||
    INVALID_ORIGIN_PATTERN.test(rawMessage)
  ) {
    return `This domain${originSuffix} is not registered in Neon Auth Trusted Domains. Add it in Neon Console → Auth → Trusted Domains (or run: neon neon-auth domain add ${originHint || "<origin>"}).`;
  }

  if (
    code === "INVALID_CALLBACKURL" ||
    INVALID_CALLBACK_PATTERN.test(rawMessage)
  ) {
    return `The sign-in callback URL for this domain${originSuffix} is not allowed. Verify it is added to Neon Auth Trusted Domains.`;
  }

  if (rawMessage && !BARE_HTTP_403_PATTERN.test(rawMessage)) {
    return rawMessage;
  }

  if (error?.status === 403 || BARE_HTTP_403_PATTERN.test(rawMessage)) {
    return `Authentication was blocked (HTTP 403) for this domain${originSuffix}. Check that it is registered in Neon Auth Trusted Domains.`;
  }

  return fallbackMessage;
}

/**
 * Normalizes non-OK JSON responses from Neon Auth so `{ error, code }` bodies
 * without a `message` field also expose `message`. Leaves HTTP status, code,
 * and access-control decisions completely untouched.
 */
export async function normalizeAuthErrorResponse(
  response: Response
): Promise<Response> {
  if (response.ok) {
    return response;
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return response;
  }

  let parsed: unknown;
  try {
    parsed = await response.clone().json();
  } catch {
    return response;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return response;
  }

  const body = parsed as Record<string, unknown>;
  const existingMessage =
    typeof body.message === "string" ? body.message.trim() : "";
  const upstreamError =
    typeof body.error === "string" ? body.error.trim() : "";

  if (existingMessage || !upstreamError) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.set("content-type", "application/json; charset=utf-8");

  return new Response(
    JSON.stringify({
      ...body,
      message: upstreamError,
    }),
    {
      status: response.status,
      statusText: response.statusText,
      headers,
    }
  );
}
