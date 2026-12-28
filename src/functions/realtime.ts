import crypto from "node:crypto";
import { attachDatabasePool, upgradeWebSocket } from "@neon/functions";
import { Pool, Client } from "pg";
import { verifyRealtimeToken } from "@/server/realtime-token";

interface RealtimeSocket {
  readyState: number;
  send(data: string): void;
  addEventListener(type: "message", handler: (event: { data: unknown }) => void): void;
  addEventListener(type: "close" | "error", handler: () => void): void;
}

type ListenerStatus =
  | "uninitialized"
  | "no_conn_str"
  | "connecting"
  | "listening"
  | "listen_failed"
  | "connect_failed"
  | "error"
  | "disconnected";

const rooms = new Map<string, Set<RealtimeSocket>>();

let pool: Pool | null = null;
let listener: Client | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let listenerStatus: ListenerStatus = "uninitialized";
let warnedMissingSecret = false;

const CHANNEL = "heyo_realtime_events";
const MAX_PG_NOTIFY_BYTES = 7800;

function verifyBearerSecret(authHeader: string | null, secret: string): boolean {
  const prefix = "Bearer ";
  if (!authHeader || !authHeader.startsWith(prefix)) {
    return false;
  }
  const supplied = Buffer.from(authHeader.slice(prefix.length), "utf8");
  const expected = Buffer.from(secret, "utf8");
  if (supplied.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(supplied, expected);
}

function getPool(): Pool | null {
  const connStr = process.env.DATABASE_URL;
  if (!connStr) return null;
  if (!pool) {
    pool = new Pool({ connectionString: connStr, max: 3 });
    attachDatabasePool(pool);
  }
  return pool;
}

function scheduleReconnect() {
  if (reconnectTimer) {
    return;
  }
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    initListener();
  }, 3000);
  if (typeof reconnectTimer.unref === "function") {
    reconnectTimer.unref();
  }
}

function teardownListener(status: ListenerStatus) {
  const active = listener;
  listener = null;
  listenerStatus = status;
  if (active) {
    active.removeAllListeners();
    active.end().catch(() => {
      // Ignore cleanup errors on dead sockets.
    });
  }
  scheduleReconnect();
}

const INSTANCE_ID = crypto.randomUUID();

function initListener() {
  const directConnStr = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!directConnStr || listener) {
    if (!directConnStr) listenerStatus = "no_conn_str";
    return;
  }

  try {
    listenerStatus = "connecting";
    const client = new Client({ connectionString: directConnStr });
    listener = client;

    client.on("error", (err) => {
      console.error("[realtime listener error]", err.message);
      if (listener === client) {
        teardownListener("error");
      }
    });

    client.on("end", () => {
      if (listener === client) {
        teardownListener("disconnected");
      }
    });

    client.on("notification", (msg) => {
      if (!msg.payload) return;
      try {
        const parsed = JSON.parse(msg.payload) as {
          roomId?: unknown;
          body?: unknown;
          originId?: unknown;
        };
        if (parsed.originId === INSTANCE_ID) return;
        if (typeof parsed.roomId !== "string" || parsed.body === undefined) return;

        const sockets = rooms.get(parsed.roomId);
        if (sockets && sockets.size > 0) {
          const msgStr =
            typeof parsed.body === "string" ? parsed.body : JSON.stringify(parsed.body);
          for (const socket of sockets) {
            if (socket.readyState === 1 /* OPEN */) {
              try {
                socket.send(msgStr);
              } catch {
                // Ignore send errors on closing sockets.
              }
            }
          }
        }
      } catch (err) {
        console.error("[realtime notification parse error]", err);
      }
    });

    client
      .connect()
      .then(() => {
        if (listener !== client) return;
        return client
          .query(`LISTEN ${CHANNEL}`)
          .then(() => {
            if (listener === client) {
              listenerStatus = "listening";
            }
          })
          .catch((err) => {
            console.error("[realtime LISTEN failed]", err);
            if (listener === client) {
              teardownListener("listen_failed");
            }
          });
      })
      .catch((err) => {
        console.error("[realtime connect failed]", err);
        if (listener === client) {
          teardownListener("connect_failed");
        }
      });
  } catch (err) {
    console.error("[realtime initListener error]", err);
    teardownListener("error");
  }
}

initListener();

// Keep-alive heartbeat every 25 seconds to prevent proxy idle drops.
if (typeof setInterval !== "undefined") {
  const timer = setInterval(() => {
    for (const sockets of rooms.values()) {
      for (const socket of sockets) {
        if (socket.readyState === 1 /* OPEN */) {
          try {
            socket.send(JSON.stringify({ type: "ping" }));
          } catch {
            // Ignore send errors on closing sockets.
          }
        }
      }
    }
  }, 25_000);
  if (typeof timer.unref === "function") {
    timer.unref();
  }
}

function safeDecodeURIComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function parseRoomId(urlStr: string): string | null {
  const url = new URL(urlStr);
  const path = url.pathname;
  const partyMatch = path.match(/^\/party\/([^/]+)/);
  if (partyMatch) return safeDecodeURIComponent(partyMatch[1]);
  const partiesMatch = path.match(/^\/parties\/[^/]+\/([^/]+)/);
  if (partiesMatch) return safeDecodeURIComponent(partiesMatch[1]);
  return null;
}

async function broadcast(
  roomId: string,
  body: unknown,
  excludeSocket?: RealtimeSocket
): Promise<void> {
  const sockets = rooms.get(roomId);
  const msgStr = typeof body === "string" ? body : JSON.stringify(body);
  if (sockets) {
    for (const socket of sockets) {
      if (socket === excludeSocket) continue;
      if (socket.readyState === 1 /* OPEN */) {
        try {
          socket.send(msgStr);
        } catch {
          // Ignore send errors on closing sockets.
        }
      }
    }
  }

  const p = getPool();
  if (p) {
    try {
      const payload = JSON.stringify({ roomId, body, originId: INSTANCE_ID });
      const byteLength = Buffer.byteLength(payload, "utf8");
      if (byteLength < MAX_PG_NOTIFY_BYTES) {
        await p.query("SELECT pg_notify($1, $2)", [CHANNEL, payload]);
      } else {
        console.warn(
          `[realtime pg_notify] skipped oversize payload (${byteLength} bytes) for room ${roomId}`
        );
      }
    } catch (err) {
      console.error("[realtime pg_notify error]", err);
    }
  }
}

export default {
  async fetch(req: Request): Promise<Response> {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(req.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return new Response(
        JSON.stringify({
          ok: true,
          status: "healthy",
          hasDbUrl: !!process.env.DATABASE_URL,
          hasUnpooled: !!process.env.DATABASE_URL_UNPOOLED,
          listenerStatus,
          roomsCount: rooms.size,
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        }
      );
    }

    const roomId = parseRoomId(req.url);
    if (!roomId) {
      return new Response(JSON.stringify({ error: "Invalid room route" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    if (req.method === "POST") {
      const expectedSecret = process.env.PARTYKIT_ADMIN_SECRET;
      if (!expectedSecret) {
        if (!warnedMissingSecret) {
          warnedMissingSecret = true;
          console.warn(
            "[realtime] PARTYKIT_ADMIN_SECRET is not set; rejecting POST broadcasts."
          );
        }
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }

      if (!verifyBearerSecret(req.headers.get("authorization"), expectedSecret)) {
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }

      try {
        const body: unknown = await req.json();
        await broadcast(roomId, body);

        return new Response(
          JSON.stringify({ ok: true, localSockets: rooms.get(roomId)?.size ?? 0 }),
          {
            status: 200,
            headers: { "Content-Type": "application/json", ...corsHeaders },
          }
        );
      } catch {
        return new Response("Bad Request", { status: 400, headers: corsHeaders });
      }
    }

    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response(JSON.stringify({ ok: true, roomId }), {
        status: 200,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    if (roomId.startsWith("inbox_")) {
      const expectedSecret = process.env.PARTYKIT_ADMIN_SECRET;
      const token = url.searchParams.get("token");
      if (
        !expectedSecret ||
        !(await verifyRealtimeToken({ roomId, token, secret: expectedSecret }))
      ) {
        if (!expectedSecret && !warnedMissingSecret) {
          warnedMissingSecret = true;
          console.warn(
            "[realtime] PARTYKIT_ADMIN_SECRET is not set; rejecting inbox WebSocket upgrades."
          );
        }
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }
    }

    const { socket, response } = upgradeWebSocket(req) as {
      socket: RealtimeSocket;
      response: Response;
    };

    if (!rooms.has(roomId)) {
      rooms.set(roomId, new Set());
    }
    const roomSockets = rooms.get(roomId)!;
    roomSockets.add(socket);

    let lastTypingBroadcastAt = 0;
    socket.addEventListener("message", async (event) => {
      // Public settings rooms are server-broadcast only.
      if (roomId.startsWith("settings_")) return;
      try {
        const raw = typeof event.data === "string" ? event.data : "";
        if (!raw || raw.length > 512) return;
        const data = JSON.parse(raw) as {
          type?: unknown;
          payload?: { sender?: unknown } | null;
        };
        if (data && data.type === "typing") {
          const now = Date.now();
          if (now - lastTypingBroadcastAt < 1000) return;
          lastTypingBroadcastAt = now;
          const rawSender = data.payload?.sender;
          const safeSender =
            rawSender === "visitor" || rawSender === "operator" || rawSender === "bot"
              ? rawSender
              : undefined;
          await broadcast(
            roomId,
            safeSender ? { type: "typing", payload: { sender: safeSender } } : { type: "typing" },
            socket
          );
        }
      } catch {
        // Ignore malformed client frames.
      }
    });

    const cleanup = () => {
      roomSockets.delete(socket);
      if (roomSockets.size === 0) {
        rooms.delete(roomId);
      }
    };

    socket.addEventListener("close", cleanup);
    socket.addEventListener("error", cleanup);

    return response;
  },
};
