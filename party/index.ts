import type * as Party from "partykit/server";
import { verifyRealtimeToken } from "../src/server/realtime-token";

function safeDecodeURIComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function getAdminSecret(env?: Record<string, unknown>): string | undefined {
  const envSecret = env?.PARTYKIT_ADMIN_SECRET;
  if (typeof envSecret === "string" && envSecret.length > 0) {
    return envSecret;
  }
  if (typeof process !== "undefined" && process.env.PARTYKIT_ADMIN_SECRET) {
    return process.env.PARTYKIT_ADMIN_SECRET;
  }
  return undefined;
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export default class HeyoPartyServer implements Party.Server {
  static options = { hibernate: true };

  static async onBeforeConnect(req: Party.Request, lobby: Party.Lobby) {
    const roomId = safeDecodeURIComponent(lobby.id);
    if (!roomId) {
      return new Response("Bad Request", { status: 400 });
    }

    if (roomId.startsWith("inbox_")) {
      const secret = getAdminSecret(lobby.env);
      if (!secret) {
        console.warn(
          "[partykit] PARTYKIT_ADMIN_SECRET is not set; rejecting inbox WebSocket upgrade."
        );
        return new Response("Unauthorized", { status: 401 });
      }

      const url = new URL(req.url);
      const token = url.searchParams.get("token");
      const valid = await verifyRealtimeToken({ roomId, token, secret });
      if (!valid) {
        return new Response("Unauthorized", { status: 401 });
      }
    }

    return req;
  }

  constructor(readonly room: Party.Room) {}

  async onRequest(req: Party.Request) {
    if (req.method === "OPTIONS" || req.method === "GET") {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (req.method === "POST") {
      const authHeader = req.headers.get("authorization");
      const expectedSecret = getAdminSecret(this.room.env);

      if (!expectedSecret) {
        console.warn("[partykit] PARTYKIT_ADMIN_SECRET is not set; rejecting POST.");
        return new Response("Unauthorized", { status: 401 });
      }

      const expectedHeader = `Bearer ${expectedSecret}`;
      if (!authHeader || !constantTimeEquals(authHeader, expectedHeader)) {
        return new Response("Unauthorized", { status: 401 });
      }

      try {
        const body: unknown = await req.json();
        this.room.broadcast(JSON.stringify(body));
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      } catch {
        return new Response("Bad Request", { status: 400 });
      }
    }

    return new Response("Method Not Allowed", { status: 405 });
  }

  onConnect(conn: Party.Connection) {
    console.log(`[partykit] Connected to ${this.room.id}: ${conn.id}`);
  }

  onMessage(message: string, sender: Party.Connection) {
    try {
      const data = JSON.parse(message) as { type?: unknown };
      if (data.type === "typing") {
        this.room.broadcast(message, [sender.id]);
      }
    } catch {
      // Ignore malformed client frames.
    }
  }
}
