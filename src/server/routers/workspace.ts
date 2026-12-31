import { z } from "zod";
import { ORPCError } from "@orpc/server";
import { pub } from "@/server/orpc";
import { prisma } from "@/server/db";
import {
  getSessionUser,
  getSessionUserId,
  pickPublicWidgetSettings,
  requireWorkspaceOwner,
} from "@/server/auth-helpers";
import { getPresignedAvatarUploadUrl } from "@/server/storage";
import { broadcastToPartyKit } from "@/server/party";
import { signRealtimeToken } from "@/server/realtime-token";

const HEX_COLOR_REGEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const MAX_AVATAR_SIZE_BYTES = 2 * 1024 * 1024;

const CustomAvatarUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (value) => {
      if (value === "") return true;
      try {
        const parsed = new URL(value);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
      } catch {
        return false;
      }
    },
    { message: "Custom avatar URL must be a valid http(s) URL." }
  )
  .nullable()
  .optional();

const WidgetSettingsInputSchema = z.object({
  brandTitle: z.string().min(1).max(120),
  botDisplayName: z.string().min(1).max(80),
  primaryColor: z
    .string()
    .regex(HEX_COLOR_REGEX, "Primary color must be a valid hex color (e.g. #0284c7)."),
  themeMode: z.enum(["light", "dark", "system"]),
  position: z.enum(["left", "right"]),
  botAvatarType: z.enum(["glass", "bot", "sparkle", "custom"]),
  customAvatarUrl: CustomAvatarUrlSchema,
  welcomeMessage: z.string().max(1000),
  allowHumanEscalation: z.boolean(),
  handoffThreshold: z.number().min(0).max(1),
  offlineEmailCapture: z.boolean(),
  allowedDomains: z.string().max(2000),
  suggestedQuestions: z.string().max(4000).optional(),
});

const ALLOWED_AVATAR_CONTENT_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

const AvatarPresignInputSchema = z.object({
  workspaceId: z.string().min(1),
  contentType: z
    .string()
    .refine(
      (value) => ALLOWED_AVATAR_CONTENT_TYPES.has(value),
      "Invalid content type. Allowed types are: image/png, image/jpeg, image/webp, image/gif"
    ),
  fileSize: z
    .number()
    .int()
    .positive()
    .max(MAX_AVATAR_SIZE_BYTES, "Avatar size exceeds 2MB limit"),
});

function shouldSyncBrandTitle(brandTitle: string): boolean {
  return (
    brandTitle === "Heyo Support" ||
    brandTitle.endsWith("Support") ||
    brandTitle.includes("'s Workspace")
  );
}

export const workspaceRouter = {
  getWorkspace: pub
    .input(z.object({ workspaceId: z.string().min(1).optional() }).optional())
    .handler(async ({ input }) => {
      if (input?.workspaceId) {
        await requireWorkspaceOwner(input.workspaceId);
        const found = await prisma.workspace.findUnique({
          where: { id: input.workspaceId },
          include: { widgetSettings: true },
        });
        if (found) return found;
      }

      const sessionUser = await getSessionUser();
      if (!sessionUser && process.env.NODE_ENV === "production") {
        throw new ORPCError("UNAUTHORIZED", { message: "Unauthorized" });
      }

      const userId = sessionUser?.id ?? "demo-operator-1";
      const userName = sessionUser?.name || "Default";

      const workspace = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('heyo_workspace_init'), hashtext(${userId}))`;

        const existing = await tx.workspace.findFirst({
          where: { ownerUserId: userId },
          include: { widgetSettings: true },
          orderBy: { createdAt: "desc" },
        });
        if (existing) {
          return existing;
        }

        return tx.workspace.create({
          data: {
            name: `${userName}'s Workspace`,
            ownerUserId: userId,
            widgetSettings: {
              create: {
                brandTitle: `${userName} Support`,
                suggestedQuestions: "[]",
              },
            },
          },
          include: { widgetSettings: true },
        });
      });

      return workspace;
    }),

  createOrUpdateWorkspace: pub
    .input(
      z.object({
        name: z.string().trim().min(1, "Workspace name is required").max(100),
        workspaceId: z.string().min(1).optional(),
      })
    )
    .handler(async ({ input }) => {
      const cleanName = input.name.trim();

      if (input.workspaceId) {
        await requireWorkspaceOwner(input.workspaceId);

        const updated = await prisma.workspace.update({
          where: { id: input.workspaceId },
          data: { name: cleanName },
          include: { widgetSettings: true },
        });

        if (updated.widgetSettings && shouldSyncBrandTitle(updated.widgetSettings.brandTitle)) {
          const updatedSettings = await prisma.widgetSettings.update({
            where: { workspaceId: updated.id },
            data: { brandTitle: cleanName },
          });
          return { ...updated, widgetSettings: updatedSettings };
        }

        return updated;
      }

      const userId = await getSessionUserId();
      if (!userId) {
        throw new ORPCError("UNAUTHORIZED", { message: "Unauthorized" });
      }

      return prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('heyo_workspace_init'), hashtext(${userId}))`;

        const existing = await tx.workspace.findFirst({
          where: { ownerUserId: userId },
          include: { widgetSettings: true },
          orderBy: { createdAt: "desc" },
        });

        if (existing) {
          const updated = await tx.workspace.update({
            where: { id: existing.id },
            data: { name: cleanName },
            include: { widgetSettings: true },
          });

          if (updated.widgetSettings && shouldSyncBrandTitle(updated.widgetSettings.brandTitle)) {
            const updatedSettings = await tx.widgetSettings.update({
              where: { workspaceId: updated.id },
              data: { brandTitle: cleanName },
            });
            return { ...updated, widgetSettings: updatedSettings };
          }

          return updated;
        }

        return tx.workspace.create({
          data: {
            name: cleanName,
            ownerUserId: userId,
            widgetSettings: {
              create: {
                brandTitle: cleanName,
                suggestedQuestions: "[]",
              },
            },
          },
          include: { widgetSettings: true },
        });
      });
    }),

  getWidgetSettings: pub
    .input(z.object({ workspaceId: z.string().min(1) }))
    .handler(async ({ input }) => {
      await requireWorkspaceOwner(input.workspaceId);
      const settings = await prisma.widgetSettings.findUnique({
        where: { workspaceId: input.workspaceId },
      });

      if (!settings) {
        throw new ORPCError("NOT_FOUND", { message: "Widget settings not found" });
      }

      return settings;
    }),

  updateWidgetSettings: pub
    .input(
      z.object({
        workspaceId: z.string().min(1),
        settings: WidgetSettingsInputSchema,
      })
    )
    .handler(async ({ input }) => {
      await requireWorkspaceOwner(input.workspaceId);

      const updated = await prisma.widgetSettings.upsert({
        where: { workspaceId: input.workspaceId },
        update: {
          brandTitle: input.settings.brandTitle,
          botDisplayName: input.settings.botDisplayName,
          primaryColor: input.settings.primaryColor,
          themeMode: input.settings.themeMode,
          position: input.settings.position,
          botAvatarType: input.settings.botAvatarType,
          customAvatarUrl: input.settings.customAvatarUrl ?? "",
          welcomeMessage: input.settings.welcomeMessage,
          allowHumanEscalation: input.settings.allowHumanEscalation,
          handoffThreshold: input.settings.handoffThreshold,
          offlineEmailCapture: input.settings.offlineEmailCapture,
          allowedDomains: input.settings.allowedDomains,
          suggestedQuestions: input.settings.suggestedQuestions ?? "[]",
        },
        create: {
          workspaceId: input.workspaceId,
          brandTitle: input.settings.brandTitle,
          botDisplayName: input.settings.botDisplayName,
          primaryColor: input.settings.primaryColor,
          themeMode: input.settings.themeMode,
          position: input.settings.position,
          botAvatarType: input.settings.botAvatarType,
          customAvatarUrl: input.settings.customAvatarUrl ?? "",
          welcomeMessage: input.settings.welcomeMessage,
          allowHumanEscalation: input.settings.allowHumanEscalation,
          handoffThreshold: input.settings.handoffThreshold,
          offlineEmailCapture: input.settings.offlineEmailCapture,
          allowedDomains: input.settings.allowedDomains,
          suggestedQuestions: input.settings.suggestedQuestions ?? "[]",
        },
      });

      // Broadcast only public display settings to `settings_${workspaceId}`.
      await broadcastToPartyKit(`settings_${input.workspaceId}`, {
        type: "settings:updated",
        payload: {
          workspaceId: input.workspaceId,
          settings: pickPublicWidgetSettings(updated),
        },
      });

      return updated;
    }),

  presignAvatarUpload: pub
    .input(AvatarPresignInputSchema)
    .handler(async ({ input }) => {
      await requireWorkspaceOwner(input.workspaceId);

      return getPresignedAvatarUploadUrl({
        workspaceId: input.workspaceId,
        contentType: input.contentType,
        fileSize: input.fileSize,
      });
    }),

  getAvatarUploadUrl: pub
    .input(AvatarPresignInputSchema)
    .handler(async ({ input }) => {
      await requireWorkspaceOwner(input.workspaceId);

      return getPresignedAvatarUploadUrl({
        workspaceId: input.workspaceId,
        contentType: input.contentType,
        fileSize: input.fileSize,
      });
    }),

  getRealtimeToken: pub
    .input(z.object({ workspaceId: z.string().min(1) }))
    .handler(async ({ input }) => {
      await requireWorkspaceOwner(input.workspaceId);

      const secret = process.env.PARTYKIT_ADMIN_SECRET;
      if (!secret) {
        throw new ORPCError("INTERNAL_SERVER_ERROR", {
          message: "Realtime signing secret is not configured.",
        });
      }

      return signRealtimeToken({
        roomId: `inbox_${input.workspaceId}`,
        secret,
      });
    }),
};
