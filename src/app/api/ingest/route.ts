import { NextResponse } from "next/server";
import { z } from "zod";
import { ORPCError } from "@orpc/server";
import { hasValidBearerSecret, requireWorkspaceOwner } from "@/server/auth-helpers";
import { ingestDocument } from "@/server/services/ingestion";

export const dynamic = "force-dynamic";

const IngestBodySchema = z.object({
  workspaceId: z.string().min(1),
  documentId: z.string().min(1),
});

function getErrorStatus(code: string): number {
  if (code === "UNAUTHORIZED") return 401;
  if (code === "FORBIDDEN") return 403;
  if (code === "NOT_FOUND") return 404;
  if (code === "BAD_REQUEST") return 400;
  return 500;
}

export async function POST(request: Request) {
  try {
    const rawBody: unknown = await request.json().catch(() => null);
    const parsed = IngestBodySchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Missing required fields: workspaceId and documentId" },
        { status: 400 }
      );
    }

    const { workspaceId, documentId } = parsed.data;
    const isWebhookAuthorized = hasValidBearerSecret(
      request.headers.get("authorization"),
      process.env.INGEST_WEBHOOK_SECRET
    );

    if (!isWebhookAuthorized) {
      await requireWorkspaceOwner(workspaceId);
    }

    const result = await ingestDocument({ workspaceId, documentId });
    return NextResponse.json({ success: result.success, chunksCount: result.chunksCount });
  } catch (error) {
    if (error instanceof ORPCError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: getErrorStatus(error.code) }
      );
    }

    console.error("Error in /api/ingest route handler:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to ingest document",
      },
      { status: 500 }
    );
  }
}
