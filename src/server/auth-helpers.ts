import crypto from "node:crypto";
import { ORPCError } from "@orpc/server";
import { auth } from "@/lib/auth/server";
import { prisma } from "@/server/db";

export interface SessionUser {
  id: string;
  name?: string | null;
  email?: string | null;
}

type AuthSession = {
  user?: { id?: string; name?: string | null; email?: string | null };
  data?: { user?: { id?: string; name?: string | null; email?: string | null } };
} | null;

const DEMO_OWNER_ID = "demo-operator-1";

export function pickPublicWidgetSettings(settings: {
  brandTitle: string;
  botDisplayName: string;
  primaryColor: string;
  themeMode: string;
  position: string;
  botAvatarType: string;
  customAvatarUrl: string | null;
  welcomeMessage: string;
  allowHumanEscalation: boolean;
  suggestedQuestions: string | null;
}) {
  return {
    brandTitle: settings.brandTitle,
    botDisplayName: settings.botDisplayName,
    primaryColor: settings.primaryColor,
    themeMode: settings.themeMode,
    position: settings.position,
    botAvatarType: settings.botAvatarType,
    customAvatarUrl: settings.customAvatarUrl ?? "",
    welcomeMessage: settings.welcomeMessage,
    allowHumanEscalation: settings.allowHumanEscalation,
    suggestedQuestions: settings.suggestedQuestions ?? "[]",
  };
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hasValidBearerSecret(
  authHeader: string | null | undefined,
  expectedSecret: string | undefined
): boolean {
  if (!expectedSecret || !authHeader) {
    return false;
  }
  const prefix = "Bearer ";
  if (!authHeader.startsWith(prefix)) {
    return false;
  }
  return safeEqual(authHeader.slice(prefix.length), expectedSecret);
}

/**
 * Extracts the authenticated user from Neon Auth, handling both
 * `{ data: { user } }` and `{ user }` response shapes.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  try {
    const session = (await auth.getSession()) as AuthSession;
    const user = session?.data?.user ?? session?.user;
    if (!user?.id) {
      return null;
    }
    return {
      id: user.id,
      name: user.name ?? null,
      email: user.email ?? null,
    };
  } catch (err) {
    console.warn("[Auth] Failed to read session:", err);
    return null;
  }
}

export async function getSessionUserId(): Promise<string | null> {
  const user = await getSessionUser();
  return user?.id ?? null;
}

export function canAccessWorkspace(
  ownerUserId: string,
  sessionUserId: string | null
): boolean {
  if (sessionUserId && ownerUserId === sessionUserId) {
    return true;
  }
  // Allow the seeded demo workspace only outside production.
  if (process.env.NODE_ENV !== "production" && ownerUserId === DEMO_OWNER_ID) {
    return true;
  }
  return false;
}

/**
 * Verifies the caller owns the given workspace.
 * Fails closed in production for missing sessions or non-matching owners.
 */
export async function requireWorkspaceOwner(workspaceId: string) {
  // Check session first so unauthenticated callers fail fast with 401 without querying Postgres.
  const userId = await getSessionUserId();
  if (!userId && process.env.NODE_ENV === "production") {
    throw new ORPCError("UNAUTHORIZED", { message: "Unauthorized" });
  }

  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: {
      id: true,
      name: true,
      ownerUserId: true,
    },
  });

  if (!workspace) {
    throw new ORPCError("NOT_FOUND", { message: "Workspace not found" });
  }

  if (canAccessWorkspace(workspace.ownerUserId, userId)) {
    return { workspace, userId };
  }

  if (!userId) {
    throw new ORPCError("UNAUTHORIZED", { message: "Unauthorized" });
  }

  throw new ORPCError("FORBIDDEN", {
    message: "Forbidden: You do not have access to this workspace",
  });
}

/**
 * Checks whether a caller can act as the owner of an already-fetched workspace.
 */
export async function assertWorkspaceOwnerRecord(workspace: {
  id: string;
  ownerUserId: string;
}): Promise<string | null> {
  const userId = await getSessionUserId();

  if (canAccessWorkspace(workspace.ownerUserId, userId)) {
    return userId;
  }

  if (!userId) {
    throw new ORPCError("UNAUTHORIZED", { message: "Unauthorized" });
  }

  throw new ORPCError("FORBIDDEN", {
    message: "Forbidden: You do not have access to this workspace",
  });
}
