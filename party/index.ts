import type * as Party from "partykit/server";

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
      const expectedSecret = process.env.PARTYKIT_ADMIN_SECRET;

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
