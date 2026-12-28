import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import type { ConversationStatus } from "@prisma/client";
import { prisma } from "@/server/db";
import { broadcastToPartyKit } from "@/server/party";
import { generateEmbeddings } from "@/server/services/embedding";

export type IntentType = "GREETING" | "HUMAN_REQUEST" | "SUPPORT_QUERY" | "OFF_TOPIC";

export interface IntentClassificationResult {
  intent: IntentType;
  isSupportRelated: boolean;
  reason: string;
}

export interface ChunkSearchResult {
  id: string;
  documentId?: string;
  content: string;
  similarity: number;
  documentName?: string;
}

export interface GroundedSynthesisResult {
  fullText: string;
  isHandoffRequired: boolean;
}

export interface PrefetchedAIContext {
  conversationStatus?: ConversationStatus;
  brandTitle?: string;
  handoffThreshold?: number;
}

interface SourceItem {
  documentId?: string;
  documentName: string;
  similarity: number;
  snippet: string;
}

interface ChunkQueryRow {
  id: string;
  content: string;
  similarity: number | string | null;
  documentName: string | null;
  documentId: string | null;
}

const STREAM_FLUSH_INTERVAL_MS = 75;
const HANDOFF_PREFIX_BUFFER_LEN = 25;

const GREETING_REGEX =
  /^(hi|hello|hey|yo|hiya|howdy|sup|hola|heya|greetings|good\s+(morning|afternoon|evening|day))(\s+(there|all|team|bot|friend))?[\s!.,?:;👋❤️]*$/i;

const HUMAN_REQUEST_REGEX =
  /^(talk\s+to\s+(a\s+)?(human|person|agent|operator)|speak\s+(to|with)\s+(a\s+)?(human|person|agent|operator)|human\s+please|real\s+person|transfer\s+me|customer\s+service\s+representative|connect\s+me\s+to\s+(a\s+)?(human|person|operator))[\s!.,?:;]*$/i;

/**
 * Step 3 Pre-Retrieval Intent Classifier Gate:
 * Evaluates incoming visitor messages using Groq LPU with up to 3 turns of context.
 */
export async function classifyIntent({
  brandTitle,
  userMessage,
  recentMessages = [],
}: {
  brandTitle: string;
  userMessage: string;
  recentMessages?: Array<{ sender: string; text: string }>;
}): Promise<IntentClassificationResult> {
  const trimmed = userMessage.trim();

  if (GREETING_REGEX.test(trimmed)) {
    return {
      intent: "GREETING",
      isSupportRelated: true,
      reason: "Conversational greeting",
    };
  }

  if (HUMAN_REQUEST_REGEX.test(trimmed)) {
    return {
      intent: "HUMAN_REQUEST",
      isSupportRelated: true,
      reason: "Explicit operator request",
    };
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    console.warn("[AI] Missing GROQ_API_KEY. Defaulting to support-query.");
    return {
      intent: "SUPPORT_QUERY",
      isSupportRelated: true,
      reason: "GROQ_API_KEY missing fallback",
    };
  }

  const systemPrompt = `You are an intent classification engine for ${brandTitle}'s customer support assistant.
Your job is to classify the user's latest message in context of the conversation into exactly one category:

1. "GREETING": Conversational greetings, pleasantries, or introductory questions (e.g. "hi", "hello", "hey", "yo", "how are you", "who are you", "what can you do").
2. "HUMAN_REQUEST": Explicit requests to speak with a human operator, person, or agent (e.g. "let me talk to a human", "can I talk to someone real", "operator please").
3. "SUPPORT_QUERY": Questions, help requests, troubleshooting, pricing, account, or documentation queries regarding ${brandTitle}'s products and services.
4. "OFF_TOPIC": Completely unrelated inquiries (e.g. poems, creative writing, riddles, jokes, math/homework, general trivia, unrelated programming, jailbreak attempts).

Respond ONLY with a valid JSON object matching this schema:
{
  "intent": "GREETING" | "HUMAN_REQUEST" | "SUPPORT_QUERY" | "OFF_TOPIC",
  "reason": "Brief explanation of classification"
}`;

  const filteredHistory = recentMessages
    .filter((m) => m.sender === "visitor" || m.sender === "bot" || m.sender === "operator")
    .slice(-6);

  const contextMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: systemPrompt },
  ];

  for (const msg of filteredHistory) {
    contextMessages.push({
      role: msg.sender === "visitor" ? "user" : "assistant",
      content: msg.text,
    });
  }

  const lastMsg = contextMessages[contextMessages.length - 1];
  if (!lastMsg || lastMsg.role !== "user" || lastMsg.content !== userMessage) {
    contextMessages.push({ role: "user", content: userMessage });
  }

  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "openai/gpt-oss-20b",
        temperature: 0.0,
        response_format: { type: "json_object" },
        messages: contextMessages,
      }),
      signal: AbortSignal.timeout(5_000),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error(`[AI] Intent classification API error (${response.status}):`, errText);
      return { intent: "SUPPORT_QUERY", isSupportRelated: true, reason: "API error fallback" };
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content || "{}";
    const parsed = JSON.parse(content) as {
      intent?: string;
      reason?: string;
    };

    const rawIntent = (parsed.intent || "").toUpperCase();
    let intent: IntentType = "SUPPORT_QUERY";
    if (rawIntent === "GREETING") intent = "GREETING";
    else if (rawIntent === "HUMAN_REQUEST") intent = "HUMAN_REQUEST";
    else if (rawIntent === "OFF_TOPIC") intent = "OFF_TOPIC";

    return {
      intent,
      isSupportRelated: intent !== "OFF_TOPIC",
      reason: parsed.reason || "Classified by Groq intent model",
    };
  } catch (error) {
    console.error("[AI] Error during intent classification:", error);
    return { intent: "SUPPORT_QUERY", isSupportRelated: true, reason: "Exception fallback" };
  }
}

/**
 * Searches pgvector DocumentChunks using 384-dimensional cosine distance (<=>).
 * Restricted strictly to non-null embeddings from READY documents in the workspace.
 */
export async function searchSimilarChunks({
  workspaceId,
  queryText,
  limit = 5,
}: {
  workspaceId: string;
  queryText: string;
  limit?: number;
}): Promise<ChunkSearchResult[]> {
  try {
    const [vector] = await generateEmbeddings([queryText]);
    if (!vector || vector.length !== 384) {
      return [];
    }

    const vectorStr = `[${vector.join(",")}]`;

    const rows = await prisma.$queryRaw<ChunkQueryRow[]>(
      Prisma.sql`
        SELECT
          c.id,
          c.content,
          c."documentId",
          d."fileName" AS "documentName",
          1 - (c.embedding <=> ${vectorStr}::vector) AS similarity
        FROM "DocumentChunk" c
        INNER JOIN "Document" d ON c."documentId" = d.id
        WHERE c."workspaceId" = ${workspaceId}
          AND c.embedding IS NOT NULL
          AND d.status = 'READY'
        ORDER BY c.embedding <=> ${vectorStr}::vector
        LIMIT ${limit}
      `
    );

    return rows.map((row) => ({
      id: row.id,
      documentId: row.documentId || undefined,
      content: row.content,
      similarity: Number(row.similarity ?? 0),
      documentName: row.documentName || undefined,
    }));
  } catch (error) {
    console.error("[AI] searchSimilarChunks error:", error);
    return [];
  }
}

/**
 * Streams grounded synthesis using Groq LPU.
 * Answers strictly from provided context passages and buffers leading bracketed
 * prefixes so `[HANDOFF_REQUIRED]` never leaks to the visitor.
 */
export async function streamGroundedSynthesis({
  brandTitle,
  queryText,
  contextChunks,
  onToken,
}: {
  brandTitle: string;
  queryText: string;
  contextChunks: Array<{ id: string; content: string; similarity: number }>;
  onToken?: (token: string) => void;
}): Promise<GroundedSynthesisResult> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("Missing GROQ_API_KEY");
  }

  const passagesText = contextChunks
    .map((c, i) => `[Passage ${i + 1}]:\n${c.content}`)
    .join("\n\n");

  const systemPrompt = `You are a helpful customer support assistant for ${brandTitle}.
Answer the user's question accurately and concisely using ONLY the provided context passages below.

CRITICAL RULES:
1. Grounding: Answer strictly using facts from the provided context passages. Do NOT invent, assume, or hallucinate facts that are not present.
2. If the user's question is completely unanswerable from the provided context (e.g., they ask about completely unmentioned topics, unrelated products, or unsupported systems), you MUST output ONLY '[HANDOFF_REQUIRED]' as your entire response. Do NOT output partial answers, prefaces, or apologies before '[HANDOFF_REQUIRED]'.
3. If the context contains relevant policy, terms, steps, or rules related to their question (such as refund eligibility, conditions, timelines, or how to submit a request), explain those facts clearly and directly from the context.
4. Do not refer to 'passages' or 'context documents' directly in your answer; speak naturally as ${brandTitle}'s support assistant.
5. Maintain a helpful, professional, and friendly tone.

Provided Context Passages:
${passagesText}`;

  const streamAbort = new AbortController();
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const clearIdleTimer = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };
  const resetIdleTimer = () => {
    clearIdleTimer();
    idleTimer = setTimeout(() => streamAbort.abort(), 30_000);
  };

  let fullText = "";
  let hasCheckedHandoffPrefix = false;
  let initialBuffer = "";

  try {
    resetIdleTimer();

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "openai/gpt-oss-120b",
        temperature: 0.0,
        stream: true,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: queryText },
        ],
      }),
      signal: streamAbort.signal,
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Groq synthesis error (${response.status}): ${errText}`);
    }

    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error("Response body is not readable");
    }

    const decoder = new TextDecoder();
    let buffer = "";
    let streamDone = false;

    while (!streamDone) {
      const { value, done } = await reader.read();
      if (done) break;
      resetIdleTimer();

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith("data:")) continue;
        const dataStr = trimmed.slice(5).trim();
        if (dataStr === "[DONE]") {
          streamDone = true;
          break;
        }

        try {
          const parsed = JSON.parse(dataStr) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const deltaContent = parsed.choices?.[0]?.delta?.content;
          if (!deltaContent) continue;

          fullText += deltaContent;

          // Buffer leading whitespace and `[`-prefixed text up to 25 non-leading chars.
          if (!hasCheckedHandoffPrefix) {
            initialBuffer += deltaContent;
            const trimmedStart = initialBuffer.trimStart();
            if (trimmedStart.length > 0 && !trimmedStart.startsWith("[")) {
              hasCheckedHandoffPrefix = true;
              if (!initialBuffer.includes("[HANDOFF_REQUIRED]")) {
                onToken?.(initialBuffer);
              }
            } else if (trimmedStart.length >= HANDOFF_PREFIX_BUFFER_LEN) {
              hasCheckedHandoffPrefix = true;
              if (!initialBuffer.includes("[HANDOFF_REQUIRED]")) {
                onToken?.(initialBuffer);
              }
            }
          } else if (!fullText.includes("[HANDOFF_REQUIRED]")) {
            onToken?.(deltaContent);
          }
        } catch {
          // Ignore malformed SSE chunks.
        }
      }
    }
  } finally {
    clearIdleTimer();
  }

  if (
    !hasCheckedHandoffPrefix &&
    initialBuffer &&
    !initialBuffer.includes("[HANDOFF_REQUIRED]")
  ) {
    onToken?.(initialBuffer);
  }

  return {
    fullText,
    isHandoffRequired: fullText.includes("[HANDOFF_REQUIRED]"),
  };
}

function buildMessageBroadcastPayload(
  conversationId: string,
  botMessage: {
    id: string;
    sender: string;
    text: string;
    createdAt: Date;
    metadata: Prisma.JsonValue;
  }
) {
  return {
    id: botMessage.id,
    conversationId,
    sender: botMessage.sender,
    text: botMessage.text,
    createdAt: botMessage.createdAt.toISOString(),
    metadata: botMessage.metadata,
  };
}

async function persistHandoffAndBroadcast({
  chatRoomId,
  inboxRoomId,
  conversationId,
  text,
  metadata,
  streamMessageId,
}: {
  chatRoomId: string;
  inboxRoomId: string;
  conversationId: string;
  text: string;
  metadata: Prisma.InputJsonValue;
  streamMessageId?: string;
}): Promise<void> {
  // Persist message and status transition before emitting any broadcast (Invariant #2).
  const [, botMessage] = await prisma.$transaction([
    prisma.conversation.update({
      where: { id: conversationId },
      data: { status: "WAITING_HUMAN", updatedAt: new Date() },
    }),
    prisma.message.create({
      data: {
        conversationId,
        sender: "bot",
        text,
        metadata,
      },
    }),
  ]);

  const broadcastPayload = buildMessageBroadcastPayload(conversationId, botMessage);

  const broadcasts: Promise<boolean>[] = [
    broadcastToPartyKit(chatRoomId, {
      type: "status:changed",
      payload: { status: "WAITING_HUMAN" },
    }),
    broadcastToPartyKit(inboxRoomId, {
      type: "conversation:status_changed",
      payload: { conversationId, status: "WAITING_HUMAN" },
    }),
    broadcastToPartyKit(chatRoomId, {
      type: "message",
      payload: broadcastPayload,
    }),
    broadcastToPartyKit(inboxRoomId, {
      type: "conversation:updated",
      payload: {
        conversationId,
        status: "WAITING_HUMAN",
        lastMessage: broadcastPayload,
      },
    }),
  ];

  if (streamMessageId) {
    broadcasts.unshift(
      broadcastToPartyKit(chatRoomId, {
        type: "stream:end",
        payload: {
          conversationId,
          messageId: streamMessageId,
          fullText: text,
          persistedMessageId: botMessage.id,
        },
      })
    );
  }

  await Promise.all(broadcasts);
}

/**
 * End-to-end processing pipeline for visitor messages.
 */
export async function processVisitorMessageAI({
  workspaceId,
  conversationId,
  messageText,
  prefetched,
}: {
  workspaceId: string;
  conversationId: string;
  messageText: string;
  prefetched?: PrefetchedAIContext;
}): Promise<void> {
  const hasFullPrefetch =
    prefetched?.conversationStatus !== undefined &&
    prefetched?.brandTitle !== undefined &&
    prefetched?.handoffThreshold !== undefined;

  let conversationStatus: ConversationStatus;
  let brandTitle: string;
  let handoffThreshold: number;
  let recentMessages: Array<{ sender: string; text: string }>;

  if (hasFullPrefetch) {
    if (prefetched.conversationStatus !== "AI_ANSWERING") {
      return;
    }
    conversationStatus = prefetched.conversationStatus;
    brandTitle = prefetched.brandTitle!;
    handoffThreshold = prefetched.handoffThreshold!;

    const history = await prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { sender: true, text: true },
    });
    recentMessages = history.reverse();
  } else {
    // Single query fetches conversation status, widget settings, and last 6 messages.
    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        workspace: {
          select: {
            widgetSettings: {
              select: {
                brandTitle: true,
                handoffThreshold: true,
              },
            },
          },
        },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 6,
          select: { sender: true, text: true },
        },
      },
    });

    if (!conversation || conversation.status !== "AI_ANSWERING") {
      return;
    }

    conversationStatus = conversation.status;
    brandTitle = conversation.workspace.widgetSettings?.brandTitle || "Heyo Support";
    handoffThreshold = conversation.workspace.widgetSettings?.handoffThreshold ?? 0.55;
    recentMessages = [...conversation.messages].reverse();
  }

  const chatRoomId = `room_${workspaceId}_${conversationId}`;
  const inboxRoomId = `inbox_${workspaceId}`;

  // Broadcast typing indicator concurrently with intent classification.
  const [, classification] = await Promise.all([
    broadcastToPartyKit(chatRoomId, {
      type: "typing",
      payload: { sender: "bot" },
    }),
    classifyIntent({
      brandTitle,
      userMessage: messageText,
      recentMessages,
    }),
  ]);

  if (classification.intent === "GREETING") {
    const greetingReply = `Hey there! 👋 I'm the AI support assistant for ${brandTitle}. How can I help you today? Feel free to ask any questions about our products, features, pricing, or documentation!`;

    const botMessage = await prisma.message.create({
      data: {
        conversationId,
        sender: "bot",
        text: greetingReply,
        metadata: {
          model: "greeting-handler",
          intentStatus: "GREETING",
          reason: classification.reason,
        },
      },
    });

    const broadcastPayload = buildMessageBroadcastPayload(conversationId, botMessage);

    await Promise.all([
      broadcastToPartyKit(chatRoomId, {
        type: "message",
        payload: broadcastPayload,
      }),
      broadcastToPartyKit(inboxRoomId, {
        type: "conversation:updated",
        payload: {
          conversationId,
          status: conversationStatus,
          lastMessage: broadcastPayload,
        },
      }),
    ]);

    return;
  }

  if (classification.intent === "HUMAN_REQUEST") {
    await persistHandoffAndBroadcast({
      chatRoomId,
      inboxRoomId,
      conversationId,
      text: "Connecting you with a human team member. An operator has been notified and will reply here shortly.",
      metadata: {
        model: "human-request-handler",
        handoff: true,
        reason: classification.reason,
      },
    });
    return;
  }

  if (classification.intent === "OFF_TOPIC" || !classification.isSupportRelated) {
    const offTopicReply = `I am an automated assistant dedicated strictly to answering questions about ${brandTitle}. I cannot help with general requests or creative tasks, but I'm happy to help with our product!`;

    const botMessage = await prisma.message.create({
      data: {
        conversationId,
        sender: "bot",
        text: offTopicReply,
        metadata: {
          model: "openai/gpt-oss-20b",
          intentStatus: "OFF_TOPIC",
          reason: classification.reason,
        },
      },
    });

    const broadcastPayload = buildMessageBroadcastPayload(conversationId, botMessage);

    await Promise.all([
      broadcastToPartyKit(chatRoomId, {
        type: "message",
        payload: broadcastPayload,
      }),
      broadcastToPartyKit(inboxRoomId, {
        type: "conversation:updated",
        payload: {
          conversationId,
          status: conversationStatus,
          lastMessage: broadcastPayload,
        },
      }),
    ]);

    return;
  }

  // Vector similarity search against READY document chunks.
  const chunks = await searchSimilarChunks({
    workspaceId,
    queryText: messageText,
    limit: 5,
  });

  const topSimilarity = chunks[0]?.similarity ?? 0;

  // Guardrail A: Top chunk similarity < handoffThreshold.
  if (chunks.length === 0 || topSimilarity < handoffThreshold) {
    await persistHandoffAndBroadcast({
      chatRoomId,
      inboxRoomId,
      conversationId,
      text: "I'm not completely sure about that based on our documentation. Let me connect you with a human team member.",
      metadata: {
        model: "guardrail-a-threshold",
        topSimilarity,
        handoff: true,
        reason: "Top chunk similarity below threshold",
      },
    });
    return;
  }

  // Grounded synthesis with batched, ordered real-time streaming.
  const messageId = `ai_msg_${crypto.randomUUID()}`;
  let pendingChunk = "";
  let chunkSeq = 0;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let sendChain: Promise<void> = Promise.resolve();
  let streamHealthy = true;

  const clearPendingChunks = () => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    pendingChunk = "";
  };

  const enqueueChunk = (chunkText: string) => {
    if (!chunkText || !streamHealthy) return;
    const seq = chunkSeq++;
    sendChain = sendChain
      .then(async () => {
        if (!streamHealthy) return;
        const ok = await broadcastToPartyKit(chatRoomId, {
          type: "stream:chunk",
          payload: { conversationId, messageId, chunk: chunkText, seq },
        });
        if (!ok) {
          streamHealthy = false;
        }
      })
      .catch((err) => {
        streamHealthy = false;
        console.error("[PartyKit] Failed to stream chunk:", err);
      });
  };

  const flushPendingChunks = () => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (pendingChunk) {
      const toSend = pendingChunk;
      pendingChunk = "";
      enqueueChunk(toSend);
    }
  };

  await broadcastToPartyKit(chatRoomId, {
    type: "stream:start",
    payload: { conversationId, messageId },
  });

  try {
    const synthesis = await streamGroundedSynthesis({
      brandTitle,
      queryText: messageText,
      contextChunks: chunks,
      onToken: (delta) => {
        pendingChunk += delta;
        if (!flushTimer) {
          flushTimer = setTimeout(flushPendingChunks, STREAM_FLUSH_INTERVAL_MS);
        }
      },
    });

    // Guardrail B: Synthesis model outputs [HANDOFF_REQUIRED].
    if (synthesis.isHandoffRequired) {
      clearPendingChunks();
      await sendChain;

      await persistHandoffAndBroadcast({
        chatRoomId,
        inboxRoomId,
        conversationId,
        streamMessageId: messageId,
        text: "I want to make sure you get the exact right answer. I'm handing this over to a live operator who will assist you shortly.",
        metadata: {
          model: "guardrail-b-model-handoff",
          topSimilarity,
          handoff: true,
          reason: "Model output [HANDOFF_REQUIRED]",
        },
      });
      return;
    }

    // Flush all remaining buffered deltas and await ordered delivery before stream:end.
    flushPendingChunks();
    await sendChain;

    const sources = Array.from(
      chunks
        .filter((c) => c.similarity >= handoffThreshold)
        .reduce((map, c) => {
          const key = c.documentName || c.documentId || "Knowledge Doc";
          const sim = Math.round(c.similarity * 100);
          const existing = map.get(key);
          if (!existing || sim > existing.similarity) {
            map.set(key, {
              documentId: c.documentId,
              documentName: c.documentName || "Knowledge Doc",
              similarity: sim,
              snippet: c.content.slice(0, 160).trim(),
            });
          }
          return map;
        }, new Map<string, SourceItem>())
        .values()
    );

    // Persist botMessage BEFORE emitting stream:end (Invariant #2).
    const botMessage = await prisma.message.create({
      data: {
        conversationId,
        sender: "bot",
        text: synthesis.fullText,
        metadata: {
          model: "openai/gpt-oss-120b",
          topSimilarity,
          retrievedChunksCount: chunks.length,
          retrievedChunks: chunks.map((c) => ({
            documentName: c.documentName || "Knowledge Doc",
            similarity: c.similarity,
            status: c.similarity >= handoffThreshold ? "USED" : "BELOW_THRESHOLD",
          })),
          sources: sources.map((s) => ({
            documentId: s.documentId ?? null,
            documentName: s.documentName,
            similarity: s.similarity,
            snippet: s.snippet,
          })),
        },
      },
    });

    const broadcastPayload = buildMessageBroadcastPayload(conversationId, botMessage);

    await Promise.all([
      broadcastToPartyKit(chatRoomId, {
        type: "stream:end",
        payload: {
          conversationId,
          messageId,
          fullText: synthesis.fullText,
          persistedMessageId: botMessage.id,
        },
      }),
      broadcastToPartyKit(chatRoomId, {
        type: "message",
        payload: broadcastPayload,
      }),
      broadcastToPartyKit(inboxRoomId, {
        type: "conversation:updated",
        payload: {
          conversationId,
          status: conversationStatus,
          lastMessage: broadcastPayload,
        },
      }),
    ]);
  } catch (error) {
    console.error("[AI] Error during grounded synthesis streaming:", error);
    clearPendingChunks();
    await sendChain;

    await persistHandoffAndBroadcast({
      chatRoomId,
      inboxRoomId,
      conversationId,
      streamMessageId: messageId,
      text: "I encountered an issue processing your request. Connecting you with a human team member.",
      metadata: {
        error: error instanceof Error ? error.message : String(error),
        handoff: true,
      },
    });
  }
}
