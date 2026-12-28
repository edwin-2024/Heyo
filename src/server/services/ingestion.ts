import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { extractText } from "unpdf";
import { getEncoding } from "js-tiktoken";
import { prisma } from "@/server/db";
import { broadcastToPartyKit } from "@/server/party";
import { pickPublicWidgetSettings } from "@/server/auth-helpers";
import { getDocumentBuffer } from "@/server/storage";
import { generateEmbeddings } from "./embedding";

const CHUNK_SIZE = 500;
const CHUNK_OVERLAP = 50;
const INSERT_BATCH_SIZE = 50;

let cachedEncoder: ReturnType<typeof getEncoding> | null = null;

function getTokenEncoder() {
  if (!cachedEncoder) {
    cachedEncoder = getEncoding("cl100k_base");
  }
  return cachedEncoder;
}

/**
 * Extracts plain text from document buffers based on MIME type or file extension.
 */
export async function parseDocument(
  buffer: Buffer,
  contentType: string,
  fileName: string
): Promise<string> {
  const isPdf =
    contentType === "application/pdf" || fileName.toLowerCase().endsWith(".pdf");

  if (isPdf) {
    const { text } = await extractText(new Uint8Array(buffer), { mergePages: true });
    return text || "";
  }

  return buffer.toString("utf-8");
}

/**
 * Splits text into 500-token chunks with a 50-token sliding window overlap using js-tiktoken.
 * If text <= 500 tokens, returns a single chunk.
 */
export function chunkText(
  text: string
): { chunkIndex: number; content: string; tokenCount: number }[] {
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }

  const enc = getTokenEncoder();
  const tokens = enc.encode(trimmed);
  if (tokens.length === 0) {
    return [];
  }

  if (tokens.length <= CHUNK_SIZE) {
    return [
      {
        chunkIndex: 0,
        content: trimmed,
        tokenCount: tokens.length,
      },
    ];
  }

  const step = CHUNK_SIZE - CHUNK_OVERLAP;
  const chunks: { chunkIndex: number; content: string; tokenCount: number }[] = [];
  let chunkIndex = 0;

  for (let start = 0; start < tokens.length; start += step) {
    const end = Math.min(start + CHUNK_SIZE, tokens.length);
    const chunkTokens = tokens.slice(start, end);
    const content = enc.decode(chunkTokens);
    chunks.push({
      chunkIndex,
      content,
      tokenCount: chunkTokens.length,
    });
    chunkIndex++;
    if (end === tokens.length) {
      break;
    }
  }

  return chunks;
}

/**
 * Uses Groq to extract 3-4 natural visitor questions based on uploaded document content.
 */
async function generateSuggestedQuestions(
  chunks: { content: string }[]
): Promise<string[]> {
  const apiKey = process.env.GROQ_API_KEY;
  const sampleText = chunks
    .slice(0, 4)
    .map((c) => c.content)
    .join("\n\n")
    .slice(0, 3000);

  if (!apiKey || !sampleText.trim()) {
    return [];
  }

  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "openai/gpt-oss-20b",
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'Generate 3 to 4 concise, high-value FAQ questions that a website visitor or customer would ask based on the provided document text. Return strictly JSON with format: {"questions": ["question 1", "question 2", ...]}',
          },
          {
            role: "user",
            content: sampleText,
          },
        ],
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      console.warn(
        `[Ingestion] Groq suggested question generation status: ${res.status}`
      );
      return [];
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) return [];

    const parsed = JSON.parse(content) as { questions?: unknown };
    if (Array.isArray(parsed.questions)) {
      return parsed.questions
        .filter((q): q is string => typeof q === "string")
        .map((q) => q.trim())
        .filter((q) => q.length > 5 && q.endsWith("?"))
        .slice(0, 4);
    }
  } catch (err) {
    console.warn("[Ingestion] Error generating suggested questions from document:", err);
  }

  return [];
}

/**
 * Coordinates end-to-end ingestion of a document:
 * 1. Atomically claims document (skips duplicate concurrent ingestion).
 * 2. Fetches buffer from Neon Object Storage.
 * 3. Extracts text and chunks into 500-token blocks.
 * 4. Generates 384d vector embeddings before modifying stored chunks.
 * 5. Atomically replaces DocumentChunk rows in batched parameterized inserts and marks READY.
 * 6. Auto-populates suggested questions and broadcasts `settings:updated`.
 */
export async function ingestDocument({
  workspaceId,
  documentId,
}: {
  workspaceId: string;
  documentId: string;
}): Promise<{ success: boolean; chunksCount: number }> {
  // Atomic claim guard prevents duplicate concurrent ingestion while allowing stale-lease recovery.
  const staleProcessingCutoff = new Date(Date.now() - 5 * 60_000);
  const claim = await prisma.document.updateMany({
    where: {
      id: documentId,
      workspaceId,
      OR: [
        { status: { not: "PROCESSING" } },
        { updatedAt: { lt: staleProcessingCutoff } },
      ],
    },
    data: {
      status: "PROCESSING",
      updatedAt: new Date(),
    },
  });

  if (claim.count === 0) {
    const existing = await prisma.document.findUnique({
      where: { id: documentId },
      select: { id: true, workspaceId: true, status: true, chunksCount: true },
    });

    if (!existing || existing.workspaceId !== workspaceId) {
      throw new Error(`Document not found: ${documentId} for workspace: ${workspaceId}`);
    }

    return { success: false, chunksCount: existing.chunksCount };
  }

  const document = await prisma.document.findUnique({
    where: { id: documentId },
  });

  if (!document || document.workspaceId !== workspaceId) {
    throw new Error(`Document not found: ${documentId} for workspace: ${workspaceId}`);
  }

  try {
    const buffer = await getDocumentBuffer(document.storagePath);
    const text = await parseDocument(buffer, document.contentType, document.fileName);
    const chunks = chunkText(text);

    if (chunks.length === 0) {
      await prisma.document.update({
        where: { id: documentId },
        data: { status: "FAILED", chunksCount: 0, updatedAt: new Date() },
      });
      return { success: false, chunksCount: 0 };
    }

    // Compute embeddings BEFORE deleting existing chunks so failures never lose live RAG data.
    const embeddings = await generateEmbeddings(chunks.map((c) => c.content));

    if (embeddings.length !== chunks.length) {
      throw new Error(
        `Embedding count mismatch: expected ${chunks.length}, got ${embeddings.length}`
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.documentChunk.deleteMany({
        where: { documentId },
      });

      for (let i = 0; i < chunks.length; i += INSERT_BATCH_SIZE) {
        const batch = chunks.slice(i, i + INSERT_BATCH_SIZE);
        const rows = batch.map((chunk, offset) => {
          const vector = embeddings[i + offset];
          const vectorStr = `[${vector.join(",")}]`;
          const chunkId = crypto.randomUUID();
          return Prisma.sql`(${chunkId}, ${workspaceId}, ${documentId}, ${chunk.chunkIndex}, ${chunk.content}, ${vectorStr}::vector, ${chunk.tokenCount}, NOW())`;
        });

        await tx.$executeRaw(
          Prisma.sql`INSERT INTO "DocumentChunk" ("id", "workspaceId", "documentId", "chunkIndex", "content", "embedding", "tokenCount", "createdAt") VALUES ${Prisma.join(rows)}`
        );
      }

      await tx.document.update({
        where: { id: documentId },
        data: {
          status: "READY",
          chunksCount: chunks.length,
          updatedAt: new Date(),
        },
      });
    });

    // Auto-populate suggested questions into WidgetSettings without failing ingestion on error.
    try {
      const generatedQuestions = await generateSuggestedQuestions(chunks);
      if (generatedQuestions.length > 0) {
        const settings = await prisma.widgetSettings.findUnique({
          where: { workspaceId },
        });

        let currentList: string[] = [];
        if (settings?.suggestedQuestions) {
          try {
            const parsed: unknown = JSON.parse(settings.suggestedQuestions);
            if (Array.isArray(parsed)) {
              currentList = parsed.filter((q): q is string => typeof q === "string");
            }
          } catch {
            currentList = [];
          }
        }

        const combined = Array.from(
          new Set([...currentList, ...generatedQuestions])
        ).slice(0, 4);

        const updatedSettings = await prisma.widgetSettings.upsert({
          where: { workspaceId },
          update: {
            suggestedQuestions: JSON.stringify(combined),
          },
          create: {
            workspaceId,
            suggestedQuestions: JSON.stringify(combined),
          },
        });

        await broadcastToPartyKit(`settings_${workspaceId}`, {
          type: "settings:updated",
          payload: {
            workspaceId,
            settings: pickPublicWidgetSettings(updatedSettings),
          },
        });
      }
    } catch (suggestErr) {
      console.warn(
        "[Ingestion] Could not auto-populate suggested questions:",
        suggestErr
      );
    }

    return { success: true, chunksCount: chunks.length };
  } catch (error) {
    console.error(`Failed to ingest document ${documentId}:`, error);
    await prisma.document
      .update({
        where: { id: documentId },
        data: { status: "FAILED", updatedAt: new Date() },
      })
      .catch((err) => console.error("Failed to update status to FAILED:", err));
    throw error;
  }
}
