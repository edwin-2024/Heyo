import crypto from "node:crypto";
import { ingestDocument } from "@/server/services/ingestion";
import { prisma } from "@/server/db";

interface S3Record {
  s3?: {
    object?: {
      key?: string;
    };
  };
}

interface IngestWebhookBody {
  workspaceId?: string;
  documentId?: string;
  objectKey?: string;
  data?: { key?: string };
  records?: S3Record[];
  Records?: S3Record[];
}

let warnedMissingSecret = false;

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

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json" },
      });
    }

    const webhookSecret = process.env.INGEST_WEBHOOK_SECRET;
    if (webhookSecret) {
      if (!verifyBearerSecret(request.headers.get("authorization"), webhookSecret)) {
        return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
    } else if (process.env.NODE_ENV === "production" && !warnedMissingSecret) {
      warnedMissingSecret = true;
      console.warn(
        "[Ingest Function] INGEST_WEBHOOK_SECRET is not set in production; requests are unauthenticated."
      );
    }

    try {
      const body = (await request.json().catch(() => ({}))) as IngestWebhookBody;
      let workspaceId = typeof body.workspaceId === "string" ? body.workspaceId : undefined;
      let documentId = typeof body.documentId === "string" ? body.documentId : undefined;

      // Handle storage event payloads if documentId not explicitly passed.
      if (!documentId) {
        const objectKey =
          body.objectKey ||
          body.data?.key ||
          body.records?.[0]?.s3?.object?.key ||
          body.Records?.[0]?.s3?.object?.key;

        if (typeof objectKey === "string" && objectKey.length > 0) {
          const doc = await prisma.document.findFirst({
            where: { storagePath: objectKey },
          });
          if (doc) {
            workspaceId = doc.workspaceId;
            documentId = doc.id;
          }
        }
      }

      if (!workspaceId || !documentId) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: "Missing required fields: workspaceId and documentId",
          }),
          {
            status: 400,
            headers: { "Content-Type": "application/json" },
          }
        );
      }

      const result = await ingestDocument({ workspaceId, documentId });

      return new Response(
        JSON.stringify({
          ok: result.success,
          chunksCount: result.chunksCount,
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      );
    } catch (error) {
      console.error("Neon function ingest worker error:", error);
      return new Response(
        JSON.stringify({
          ok: false,
          error: error instanceof Error ? error.message : "Internal server error",
        }),
        {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }
      );
    }
  },
};
