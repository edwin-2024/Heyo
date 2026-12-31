import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/server";
import { prisma } from "@/server/db";
import {
  toWidgetSettings,
  type WidgetAvatarType,
  type WidgetPosition,
  type WidgetThemeMode,
} from "@/components/dashboard/home/types";

export type { WidgetThemeMode, WidgetPosition, WidgetAvatarType };

export interface DashboardSessionUser {
  id: string;
  email: string;
  name?: string | null;
  image?: string | null;
  role?: string | null;
  emailVerified?: boolean;
}

export interface DashboardSession {
  user: DashboardSessionUser;
}

export interface DashboardWidgetSettings {
  workspaceId: string;
  brandTitle: string;
  botDisplayName: string;
  primaryColor: string;
  themeMode: WidgetThemeMode;
  position: WidgetPosition;
  botAvatarType: WidgetAvatarType;
  customAvatarUrl: string;
  welcomeMessage: string;
  allowHumanEscalation: boolean;
  handoffThreshold: number;
  offlineEmailCapture: boolean;
  allowedDomains: string;
  suggestedQuestions: string;
}

export interface DashboardWorkspace {
  id: string;
  name: string;
  widgetSettings: DashboardWidgetSettings | null;
}

export interface DashboardContextData {
  session: DashboardSession;
  workspace: DashboardWorkspace;
  waitingCount: number;
}

function extractSessionUser(raw: unknown): DashboardSessionUser | null {
  if (!raw || typeof raw !== "object") return null;

  const container = raw as {
    data?: { user?: unknown } | null;
    user?: unknown;
  };
  const candidate = container.data?.user ?? container.user;
  if (!candidate || typeof candidate !== "object") return null;

  const userObj = candidate as {
    id?: unknown;
    email?: unknown;
    name?: unknown;
    image?: unknown;
    role?: unknown;
    emailVerified?: unknown;
  };

  if (typeof userObj.id !== "string" || typeof userObj.email !== "string") {
    return null;
  }

  return {
    id: userObj.id,
    email: userObj.email,
    name: typeof userObj.name === "string" ? userObj.name : null,
    image: typeof userObj.image === "string" ? userObj.image : null,
    role: typeof userObj.role === "string" ? userObj.role : null,
    emailVerified: Boolean(userObj.emailVerified),
  };
}

/**
 * Per-request cached loader for authenticated dashboard layout and child pages.
 * Verifies session & email OTP state, loads (or provisions) the single v1 Workspace,
 * and reads the initial WAITING_HUMAN Conversation count.
 */
export const getDashboardContext = cache(async (): Promise<DashboardContextData> => {
  const sessionResult = await auth.getSession();
  const user = extractSessionUser(sessionResult);

  if (!user) {
    redirect("/login");
  }

  if (!user.emailVerified) {
    redirect(`/signup?verify=true&email=${encodeURIComponent(user.email || "")}`);
  }

  const userName = user.name || "Operator";

  const workspace = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('heyo_workspace_init'), hashtext(${user.id}))`;

    const existing = await tx.workspace.findFirst({
      where: { ownerUserId: user.id },
      include: { widgetSettings: true },
      orderBy: { createdAt: "desc" },
    });

    if (existing) {
      return existing;
    }

    return tx.workspace.create({
      data: {
        name: `${userName}'s Workspace`,
        ownerUserId: user.id,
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

  const waitingCount = await prisma.conversation.count({
    where: {
      workspaceId: workspace.id,
      status: "WAITING_HUMAN",
    },
  });

  const normalizedSettings: DashboardWidgetSettings | null = workspace.widgetSettings
    ? (() => {
        const converted = toWidgetSettings(
          workspace.widgetSettings,
          workspace.id,
          workspace.name
        );
        return {
          ...converted,
          customAvatarUrl: converted.customAvatarUrl ?? "",
          suggestedQuestions: converted.suggestedQuestions ?? "[]",
        };
      })()
    : null;

  return {
    session: { user },
    workspace: {
      id: workspace.id,
      name: workspace.name,
      widgetSettings: normalizedSettings,
    },
    waitingCount,
  };
});
