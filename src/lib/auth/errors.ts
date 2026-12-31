export interface AuthErrorLike {
  code?: string | null;
  message?: string | null;
  error?: string | null;
  status?: number | null;
}

const INVALID_ORIGIN_PATTERN =
  /origin is not a trusted domain|\binvalid[_ ]origin\b/i;
const INVALID_CALLBACK_PATTERN = /invalid callbackurl|invalid_callback_?url/i;
const BARE_HTTP_403_PATTERN = /^HTTP 403(?:\s+Forbidden)?$/i;

/**
 * Extracts structured `{ code, message, error, status }` fields from thrown
 * `AuthApiError` instances, standard `Error` objects, or plain error shapes.
 */
export function toAuthErrorLike(err: unknown): AuthErrorLike | null {
  if (!err || typeof err !== "object") {
    return null;
  }

  const record = err as Record<string, unknown>;
  const code = typeof record.code === "string" ? record.code : null;
  const message = typeof record.message === "string" ? record.message : null;
  const error = typeof record.error === "string" ? record.error : null;
  const status =
    typeof record.status === "number"
      ? record.status
      : typeof record.statusCode === "number"
        ? record.statusCode
        : null;

  if (code === null && message === null && error === null && status === null) {
    return null;
  }

  return { code, message, error, status };
}

/**
 * Formats Neon Auth / Better Auth errors into clear, actionable messages so
 * users never see bare transport strings like "HTTP 403".
 */
export function formatAuthError(
  error: AuthErrorLike | null | undefined,
  fallbackMessage: string,
  currentOrigin?: string
): string {
  const code =
    typeof error?.code === "string" ? error.code.trim().toUpperCase() : "";
  const msgField =
    typeof error?.message === "string" ? error.message.trim() : "";
  const errField =
    typeof error?.error === "string" ? error.error.trim() : "";
  const rawMessage =
    msgField && !BARE_HTTP_403_PATTERN.test(msgField)
      ? msgField
      : errField || msgField;
  const originHint =
    (typeof currentOrigin === "string" ? currentOrigin.trim() : "") ||
    (typeof window !== "undefined" ? window.location.origin : "");

  const originSuffix = originHint ? ` (${originHint})` : "";

  if (
    code === "INVALID_ORIGIN" ||
    INVALID_ORIGIN_PATTERN.test(rawMessage)
  ) {
    const cliHint =
      process.env.NODE_ENV !== "production"
        ? ` (or run: neon neon-auth domain add ${originHint || "<origin>"})`
        : "";
    return `This domain${originSuffix} is not registered in Neon Auth Trusted Domains. Add it in Neon Console → Auth → Trusted Domains${cliHint}.`;
  }

  if (
    code === "INVALID_CALLBACKURL" ||
    code === "INVALID_CALLBACK_URL" ||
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
  if (response.status < 400) {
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
  headers.delete("transfer-encoding");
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
