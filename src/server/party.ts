let warnedMissingSecret = false;

export async function broadcastToPartyKit(
  roomId: string,
  event: { type: string; payload: unknown }
): Promise<boolean> {
  const secret = process.env.PARTYKIT_ADMIN_SECRET;

  if (!secret) {
    if (!warnedMissingSecret) {
      warnedMissingSecret = true;
      console.warn(
        "[PartyKit] PARTYKIT_ADMIN_SECRET is not set; skipping real-time broadcast."
      );
    }
    return false;
  }

  try {
    const host = process.env.NEXT_PUBLIC_PARTYKIT_HOST || "127.0.0.1:1999";
    const protocol =
      host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https";

    const response = await fetch(`${protocol}://${host}/party/${encodeURIComponent(roomId)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      console.error(
        `[PartyKit] Broadcast failed (${roomId}): ${response.status} ${response.statusText}`
      );
      return false;
    }
    return true;
  } catch (error) {
    console.error(`[PartyKit] Broadcast error (${roomId}):`, error);
    return false;
  }
}
