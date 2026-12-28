import { after } from "next/server";
import { z } from "zod";
import { ORPCError } from "@orpc/server";
import type { Prisma } from "@prisma/client";
import { pub } from "@/server/orpc";
import { prisma } from "@/server/db";
import { broadcastToPartyKit } from "@/server/party";
import {
  canAccessWorkspace,
  getSessionUserId,
  requireWorkspaceOwner,
  safeEqual,
} from "@/server/auth-helpers";
import { processVisitorMessageAI } from "@/server/services/ai";

const ConversationStatusEnum = z.enum([
  "AI_ANSWERING",
  "WAITING_HUMAN",
  "OPERATOR_ANSWERED",
  "RESOLVED",
]);

function deriveEffectiveConversationId(workspaceId: string, conversationId: string): string {
  const prefix = `conv_${workspaceId}_`;
  return conversationId.startsWith(prefix) ? conversationId : `${prefix}${conversationId}`;
}

function deriveVisitorToken(
  workspaceId: string,
  conversationId: string,
  explicitToken?: string
): string {
  if (explicitToken) {
    return explicitToken;
  }
  const prefix = `conv_${workspaceId}_`;
  if (conversationId.startsWith(prefix)) {
    const suffix = conversationId.slice(prefix.length);
    if (suffix) {
      return suffix;
    }
  }
  return conversationId;
}

async function authorizeConversationVisitorOrOwner({
  workspaceId,
  conversationId,
  conversationVisitorToken,
  providedVisitorToken,
}: {
  workspaceId: string;
  conversationId: string;
  conversationVisitorToken: string;
  providedVisitorToken?: string;
}): Promise<void> {
  const [workspace, userId] = await Promise.all([
    prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { ownerUserId: true },
    }),
    getSessionUserId(),
  ]);

  if (workspace && canAccessWorkspace(workspace.ownerUserId, userId)) {
    return;
  }

  if (providedVisitorToken) {
    if (safeEqual(conversationVisitorToken, providedVisitorToken)) {
      return;
    }
    throw new ORPCError("FORBIDDEN", { message: "Forbidden: Invalid visitor token" });
  }

  const capabilityId = `conv_${workspaceId}_${conversationVisitorToken}`;
  if (safeEqual(conversationId, capabilityId)) {
    return;
  }

  throw new ORPCError("FORBIDDEN", { message: "Forbidden: Access denied" });
}

export const conversationRouter = {
  sendMessage: pub
    .input(
      z.object({
        workspaceId: z.string().min(1),
        conversationId: z.string().min(1),
        visitorToken: z.string().min(1).optional(),
        sender: z.enum(["visitor", "bot", "operator", "system"]),
        text: z.string().min(1).max(10000),
        metadata: z
          .record(z.string(), z.unknown())
          .refine(
            (val) => {
              try {
                return JSON.stringify(val).length <= 2048;
              } catch {
                return false;
              }
            },
            { message: "Metadata payload exceeds 2KB limit" }
          )
          .optional(),
      })
    )
    .handler(async ({ input }) => {
      const { workspaceId, conversationId, visitorToken, sender, text, metadata } = input;
      const vToken = deriveVisitorToken(workspaceId, conversationId, visitorToken);
      const effectiveConvId = deriveEffectiveConversationId(workspaceId, conversationId);

      // 0. Resolve session once and reject unauthenticated non-visitor senders before touching Postgres in production.
      const callerUserId = sender !== "visitor" ? await getSessionUserId() : null;
      if (sender !== "visitor" && !callerUserId && process.env.NODE_ENV === "production") {
        throw new ORPCError("UNAUTHORIZED", { message: "Unauthorized" });
      }

      // 1. Verify workspace exists and prefetch widget settings (never auto-create workspaces).
      const workspace = await prisma.workspace.findUnique({
        where: { id: workspaceId },
        select: {
          id: true,
          ownerUserId: true,
          widgetSettings: {
            select: {
              brandTitle: true,
              handoffThreshold: true,
            },
          },
        },
      });

      if (!workspace) {
        throw new ORPCError("NOT_FOUND", { message: "Workspace not found" });
      }

      // 2. Non-visitor senders must be authenticated workspace owners.
      if (sender !== "visitor") {
        if (!canAccessWorkspace(workspace.ownerUserId, callerUserId)) {
          throw new ORPCError(callerUserId ? "FORBIDDEN" : "UNAUTHORIZED", {
            message: callerUserId
              ? "Forbidden: You do not have access to this workspace"
              : "Unauthorized",
          });
        }
      }

      // 3. Look up or race-safely create the conversation.
      let conversation = await prisma.conversation.findUnique({
        where: { id: effectiveConvId },
      });

      if (conversation) {
        if (conversation.workspaceId !== workspaceId) {
          throw new ORPCError("FORBIDDEN", {
            message: "Forbidden: Cross-workspace conversation collision",
          });
        }
        if (sender === "visitor" && !safeEqual(conversation.visitorToken, vToken)) {
          throw new ORPCError("FORBIDDEN", {
            message: "Forbidden: Visitor token does not match conversation",
          });
        }
      } else {
        const initialStatus = sender === "operator" ? "OPERATOR_ANSWERED" : "AI_ANSWERING";
        conversation = await prisma.conversation.upsert({
          where: { id: effectiveConvId },
          update: {},
          create: {
            id: effectiveConvId,
            workspaceId,
            visitorId: vToken,
            visitorToken: vToken,
            status: initialStatus,
          },
        });

        if (conversation.workspaceId !== workspaceId) {
          throw new ORPCError("FORBIDDEN", {
            message: "Forbidden: Cross-workspace conversation collision",
          });
        }
        if (sender === "visitor" && !safeEqual(conversation.visitorToken, vToken)) {
          throw new ORPCError("FORBIDDEN", {
            message: "Forbidden: Visitor token does not match conversation",
          });
        }
      }

      // 4. Determine status transition.
      let statusUpdate: "OPERATOR_ANSWERED" | "AI_ANSWERING" | undefined;
      if (sender === "operator") {
        statusUpdate = "OPERATOR_ANSWERED";
      } else if (conversation.status === "RESOLVED") {
        statusUpdate = "AI_ANSWERING";
      }

      // 5. Atomically persist message and update conversation before broadcasting (Invariant #2).
      const [message, updatedConv] = await prisma.$transaction([
        prisma.message.create({
          data: {
            conversationId: effectiveConvId,
            sender,
            text,
            metadata: metadata ? (metadata as Prisma.InputJsonValue) : undefined,
          },
        }),
        prisma.conversation.update({
          where: { id: effectiveConvId },
          data: {
            updatedAt: new Date(),
            ...(statusUpdate ? { status: statusUpdate } : {}),
          },
        }),
      ]);
      const nextStatus = updatedConv.status;

      // 6. Broadcast to room and operator inbox concurrently.
      const chatRoomId = `room_${workspaceId}_${effectiveConvId}`;
      const inboxRoomId = `inbox_${workspaceId}`;

      const broadcastPayload = {
        id: message.id,
        conversationId: effectiveConvId,
        sender: message.sender,
        text: message.text,
        createdAt: message.createdAt.toISOString(),
        metadata: message.metadata,
      };

      await Promise.all([
        broadcastToPartyKit(chatRoomId, {
          type: "message",
          payload: broadcastPayload,
        }),
        broadcastToPartyKit(inboxRoomId, {
          type: "conversation:updated",
          payload: {
            conversationId: effectiveConvId,
            status: nextStatus,
            lastMessage: broadcastPayload,
          },
        }),
      ]);

      // 7. Run guardrailed RAG AI pipeline after response completes.
      if (sender === "visitor" && nextStatus === "AI_ANSWERING") {
        const runAI = () =>
          processVisitorMessageAI({
            workspaceId,
            conversationId: effectiveConvId,
            messageText: text,
            prefetched: {
              conversationStatus: nextStatus,
              brandTitle: workspace.widgetSettings?.brandTitle ?? "Heyo Support",
              handoffThreshold: workspace.widgetSettings?.handoffThreshold ?? 0.55,
            },
          }).catch((err) => {
            console.error("[AI] Error processing visitor message:", err);
          });

        try {
          after(runAI);
        } catch {
          void runAI();
        }
      }

      return broadcastPayload;
    }),

  getConversation: pub
    .input(
      z.object({
        workspaceId: z.string().min(1),
        conversationId: z.string().min(1),
        visitorToken: z.string().min(1).optional(),
        limit: z.number().int().min(1).max(500).optional(),
      })
    )
    .handler(async ({ input }) => {
      const effectiveConvId = deriveEffectiveConversationId(
        input.workspaceId,
        input.conversationId
      );
      const limit = input.limit ?? 200;

      const conversation = await prisma.conversation.findFirst({
        where: {
          workspaceId: input.workspaceId,
          OR: [{ id: input.conversationId }, { id: effectiveConvId }],
        },
        include: {
          messages: {
            orderBy: { createdAt: "desc" },
            take: limit,
          },
        },
      });

      if (!conversation) {
        return null;
      }

      await authorizeConversationVisitorOrOwner({
        workspaceId: input.workspaceId,
        conversationId: input.conversationId,
        conversationVisitorToken: conversation.visitorToken,
        providedVisitorToken: input.visitorToken,
      });

      // Return chronological order without exposing raw visitorToken.
      const chronologicalMessages = [...conversation.messages].reverse();

      return {
        id: conversation.id,
        workspaceId: conversation.workspaceId,
        visitorId: conversation.visitorId,
        status: conversation.status,
        createdAt: conversation.createdAt.toISOString(),
        updatedAt: conversation.updatedAt.toISOString(),
        messages: chronologicalMessages.map((m) => ({
          id: m.id,
          conversationId: m.conversationId,
          sender: m.sender,
          text: m.text,
          createdAt: m.createdAt.toISOString(),
          metadata: m.metadata,
        })),
      };
    }),

  listConversations: pub
    .input(
      z.object({
        workspaceId: z.string().min(1),
        limit: z.number().int().min(1).max(200).optional(),
      })
    )
    .handler(async ({ input }) => {
      await requireWorkspaceOwner(input.workspaceId);

      const conversations = await prisma.conversation.findMany({
        where: { workspaceId: input.workspaceId },
        orderBy: { updatedAt: "desc" },
        take: input.limit ?? 100,
        select: {
          id: true,
          workspaceId: true,
          visitorId: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          messages: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: {
              id: true,
              sender: true,
              text: true,
              createdAt: true,
              metadata: true,
            },
          },
        },
      });

      return conversations.map((conv) => ({
        id: conv.id,
        workspaceId: conv.workspaceId,
        visitorId: conv.visitorId,
        status: conv.status,
        createdAt: conv.createdAt.toISOString(),
        updatedAt: conv.updatedAt.toISOString(),
        lastMessage: conv.messages[0]
          ? {
              id: conv.messages[0].id,
              sender: conv.messages[0].sender,
              text: conv.messages[0].text,
              createdAt: conv.messages[0].createdAt.toISOString(),
              metadata: conv.messages[0].metadata,
            }
          : null,
      }));
    }),

  getCounts: pub
    .input(
      z.object({
        workspaceId: z.string().min(1),
      })
    )
    .handler(async ({ input }) => {
      await requireWorkspaceOwner(input.workspaceId);

      const [groups, escalatedResolved] = await Promise.all([
        prisma.conversation.groupBy({
          by: ["status"],
          where: { workspaceId: input.workspaceId },
          _count: { _all: true },
        }),
        prisma.conversation.count({
          where: {
            workspaceId: input.workspaceId,
            status: "RESOLVED",
            messages: {
              some: {
                OR: [
                  { sender: { in: ["operator", "system"] } },
                  {
                    sender: "bot",
                    metadata: {
                      path: ["handoff"],
                      equals: true,
                    },
                  },
                ],
              },
            },
          },
        }),
      ]);

      let ai = 0;
      let waiting = 0;
      let operator = 0;
      let resolved = 0;

      for (const group of groups) {
        const count = group._count._all;
        if (group.status === "AI_ANSWERING") ai = count;
        else if (group.status === "WAITING_HUMAN") waiting = count;
        else if (group.status === "OPERATOR_ANSWERED") operator = count;
        else if (group.status === "RESOLVED") resolved = count;
      }

      const total = ai + waiting + operator + resolved;
      const active = ai + waiting + operator;
      const deflected = Math.max(0, ai + (resolved - escalatedResolved));
      const deflectionRate =
        total > 0 ? Math.round((deflected / total) * 1000) / 10 : 0;

      return {
        total,
        active,
        ai,
        waiting,
        operator,
        resolved,
        deflected,
        deflectionRate,
      };
    }),

  updateStatus: pub
    .input(
      z.object({
        workspaceId: z.string().min(1),
        conversationId: z.string().min(1),
        status: ConversationStatusEnum,
      })
    )
    .handler(async ({ input }) => {
      await requireWorkspaceOwner(input.workspaceId);

      const existing = await prisma.conversation.findUnique({
        where: { id: input.conversationId },
        select: { id: true, workspaceId: true },
      });

      if (!existing) {
        throw new ORPCError("NOT_FOUND", { message: "Conversation not found" });
      }

      if (existing.workspaceId !== input.workspaceId) {
        throw new ORPCError("FORBIDDEN", {
          message: "Forbidden: Conversation does not belong to this workspace",
        });
      }

      const updated = await prisma.conversation.update({
        where: { id: existing.id },
        data: { status: input.status, updatedAt: new Date() },
        select: {
          id: true,
          workspaceId: true,
          visitorId: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await Promise.all([
        broadcastToPartyKit(`room_${input.workspaceId}_${existing.id}`, {
          type: "status:changed",
          payload: { status: input.status },
        }),
        broadcastToPartyKit(`inbox_${input.workspaceId}`, {
          type: "conversation:status_changed",
          payload: { conversationId: existing.id, status: input.status },
        }),
      ]);

      return {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      };
    }),

  requestHumanEscalation: pub
    .input(
      z.object({
        workspaceId: z.string().min(1),
        conversationId: z.string().min(1),
        visitorToken: z.string().min(1).optional(),
      })
    )
    .handler(async ({ input }) => {
      const effectiveConvId = deriveEffectiveConversationId(
        input.workspaceId,
        input.conversationId
      );

      const conversation = await prisma.conversation.findFirst({
        where: {
          workspaceId: input.workspaceId,
          OR: [{ id: input.conversationId }, { id: effectiveConvId }],
        },
      });

      if (!conversation) {
        throw new ORPCError("NOT_FOUND", { message: "Conversation not found" });
      }

      await authorizeConversationVisitorOrOwner({
        workspaceId: input.workspaceId,
        conversationId: input.conversationId,
        conversationVisitorToken: conversation.visitorToken,
        providedVisitorToken: input.visitorToken,
      });

      const [, message] = await prisma.$transaction([
        prisma.conversation.update({
          where: { id: conversation.id },
          data: { status: "WAITING_HUMAN", updatedAt: new Date() },
        }),
        prisma.message.create({
          data: {
            conversationId: conversation.id,
            sender: "system",
            text: "Visitor requested to speak with a human operator.",
          },
        }),
      ]);

      const messagePayload = {
        id: message.id,
        conversationId: conversation.id,
        sender: message.sender,
        text: message.text,
        createdAt: message.createdAt.toISOString(),
      };

      await Promise.all([
        broadcastToPartyKit(`room_${input.workspaceId}_${conversation.id}`, {
          type: "status:changed",
          payload: { status: "WAITING_HUMAN" },
        }),
        broadcastToPartyKit(`room_${input.workspaceId}_${conversation.id}`, {
          type: "message",
          payload: messagePayload,
        }),
        broadcastToPartyKit(`inbox_${input.workspaceId}`, {
          type: "conversation:status_changed",
          payload: { conversationId: conversation.id, status: "WAITING_HUMAN" },
        }),
        broadcastToPartyKit(`inbox_${input.workspaceId}`, {
          type: "conversation:updated",
          payload: {
            conversationId: conversation.id,
            status: "WAITING_HUMAN",
            lastMessage: messagePayload,
          },
        }),
      ]);

      return { success: true, status: "WAITING_HUMAN" as const, message: messagePayload };
    }),
};
