const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export const DEFAULT_REALTIME_TOKEN_TTL_MS = 15 * 60 * 1000;

const BASE64URL_REGEX = /^[A-Za-z0-9_-]+$/;
const DIGITS_REGEX = /^\d+$/;

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(input: string): Uint8Array | null {
  if (!input || !BASE64URL_REGEX.test(input)) {
    return null;
  }
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  if (padLen === 3) {
    return null;
  }
  try {
    const binary = atob(padded + "=".repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function constantTimeEqualStrings(a: string, b: string): boolean {
  const bytesA = textEncoder.encode(a);
  const bytesB = textEncoder.encode(b);
  if (bytesA.length !== bytesB.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

async function computeHmacSignature(
  roomId: string,
  expiresEncoded: string,
  secret: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const payload = textEncoder.encode(`${roomId}\n${expiresEncoded}`);
  const signature = await crypto.subtle.sign("HMAC", key, payload);
  return base64UrlEncode(new Uint8Array(signature));
}

/**
 * Signs a room-bound HMAC-SHA256 WebSocket ticket using edge-safe Web Crypto.
 * Token format: `<base64url(expiresAtMs)>.<base64url(hmac)>`.
 */
export async function signRealtimeToken({
  roomId,
  secret,
  ttlMs = DEFAULT_REALTIME_TOKEN_TTL_MS,
  nowMs = Date.now(),
}: {
  roomId: string;
  secret: string;
  ttlMs?: number;
  nowMs?: number;
}): Promise<{ token: string; expiresAt: number }> {
  if (!roomId) {
    throw new Error("roomId is required to sign a realtime token.");
  }
  if (!secret) {
    throw new Error("secret is required to sign a realtime token.");
  }
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new Error("ttlMs must be a positive finite number.");
  }
  if (!Number.isFinite(nowMs)) {
    throw new Error("nowMs must be a finite number.");
  }

  const expiresAt = Math.floor(nowMs + ttlMs);
  const expiresEncoded = base64UrlEncode(textEncoder.encode(String(expiresAt)));
  const signatureEncoded = await computeHmacSignature(roomId, expiresEncoded, secret);

  return {
    token: `${expiresEncoded}.${signatureEncoded}`,
    expiresAt,
  };
}

/**
 * Verifies a room-bound HMAC-SHA256 WebSocket ticket using constant-time
 * comparison and strict expiry enforcement.
 */
export async function verifyRealtimeToken({
  roomId,
  token,
  secret,
  nowMs = Date.now(),
}: {
  roomId: string;
  token: string | null | undefined;
  secret: string | null | undefined;
  nowMs?: number;
}): Promise<boolean> {
  if (!roomId || !token || !secret || !Number.isFinite(nowMs)) {
    return false;
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return false;
  }

  const [expiresEncoded, providedSig] = parts;
  if (!expiresEncoded || !providedSig || !BASE64URL_REGEX.test(providedSig)) {
    return false;
  }

  const expiresBytes = base64UrlDecode(expiresEncoded);
  if (!expiresBytes) {
    return false;
  }

  const expiresStr = textDecoder.decode(expiresBytes);
  if (!DIGITS_REGEX.test(expiresStr)) {
    return false;
  }

  const expiresAt = Number(expiresStr);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= nowMs) {
    return false;
  }

  // Reject non-canonical base64url encodings of the expiry timestamp.
  if (base64UrlEncode(textEncoder.encode(String(expiresAt))) !== expiresEncoded) {
    return false;
  }

  const expectedSig = await computeHmacSignature(roomId, expiresEncoded, secret);
  return constantTimeEqualStrings(providedSig, expectedSig);
}
