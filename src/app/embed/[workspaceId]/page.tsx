import { headers } from "next/headers";
import { prisma } from "@/server/db";
import { EmbedClient } from "./client";
import { UnauthorizedOrigin } from "./unauthorized";

export const dynamic = "force-dynamic";

function isLocalhostHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]";
}

function extractRequestHostname(hostHeader: string): string {
  const trimmed = hostHeader.trim();
  if (!trimmed) return "";
  try {
    return new URL(`http://${trimmed}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function parseHttpOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    return parsed.origin;
  } catch {
    return "";
  }
}

function isOriginAllowed(requestOrigin: string, allowedEntries: string[]): boolean {
  // Fail closed when allowedDomains is empty
  if (allowedEntries.length === 0) return false;
  if (!requestOrigin) return false;

  let parsedReq: URL;
  try {
    parsedReq = new URL(requestOrigin);
  } catch {
    return false;
  }

  if (parsedReq.protocol !== "http:" && parsedReq.protocol !== "https:") {
    return false;
  }

  const reqOrigin = parsedReq.origin.toLowerCase();
  const reqProtocol = parsedReq.protocol;
  const reqHostname = parsedReq.hostname.toLowerCase();
  const reqPort = parsedReq.port;

  // Explicit wildcard entry allows any valid http/https origin
  if (allowedEntries.some((entry) => entry.trim() === "*")) {
    return true;
  }

  // Local development convenience only after confirming allowedEntries is non-empty
  if (process.env.NODE_ENV !== "production" && isLocalhostHostname(reqHostname)) {
    return true;
  }

  return allowedEntries.some((entry) => {
    const clean = entry.trim().toLowerCase();
    if (!clean) return false;

    // Entry includes explicit scheme -> compare full origin (scheme + exact hostname + port)
    if (clean.startsWith("http://") || clean.startsWith("https://")) {
      const wildcardMatch = clean.match(/^(https?:)\/\/\*\.([^/:]+)(?::(\d+))?(?:\/.*)?$/);
      if (wildcardMatch) {
        const [, entryProto, rootDomain, entryPort = ""] = wildcardMatch;
        if (reqProtocol !== entryProto) return false;
        if (entryPort !== reqPort) return false;
        return reqHostname === rootDomain || reqHostname.endsWith(`.${rootDomain}`);
      }

      try {
        const parsedEntry = new URL(clean);
        return parsedEntry.origin.toLowerCase() === reqOrigin;
      } catch {
        return false;
      }
    }

    // Bare domain / host -> enforce explicit https:// matching
    if (reqProtocol !== "https:") return false;

    const hostOnly = clean.split("/")[0];
    if (hostOnly.startsWith("*.")) {
      const wildcardMatch = hostOnly.match(/^\*\.([^:]+)(?::(\d+))?$/);
      if (!wildcardMatch) return false;
      const [, rootDomain, entryPort = ""] = wildcardMatch;
      if (entryPort !== reqPort) return false;
      return reqHostname === rootDomain || reqHostname.endsWith(`.${rootDomain}`);
    }

    try {
      const parsedEntry = new URL(`https://${hostOnly}`);
      return parsedEntry.origin.toLowerCase() === reqOrigin;
    } catch {
      return false;
    }
  });
}

export default async function EmbedPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ visitor_token?: string; position?: string; origin?: string }>;
}) {
  const { workspaceId } = await params;
  const { visitor_token, position, origin: queryOrigin } = await searchParams;

  const headerStore = await headers();
  const referer = headerStore.get("referer") || "";
  const requestHostHeader =
    headerStore.get("x-forwarded-host") || headerStore.get("host") || "";

  // Trust HTTP Referer header origin primarily; never let attacker ?origin= override Referer
  const refererOrigin = parseHttpOrigin(referer);
  const requestHostname = extractRequestHostname(requestHostHeader);
  const isDevLocalhostRequest =
    process.env.NODE_ENV !== "production" && isLocalhostHostname(requestHostname);

  let effectiveOrigin = refererOrigin;
  if (!effectiveOrigin && isDevLocalhostRequest) {
    // Allow missing Referer ONLY in local dev when explicitly running on localhost
    if (queryOrigin) {
      const parsedQueryOrigin = parseHttpOrigin(queryOrigin);
      if (parsedQueryOrigin) {
        try {
          if (isLocalhostHostname(new URL(parsedQueryOrigin).hostname)) {
            effectiveOrigin = parsedQueryOrigin;
          }
        } catch {
          effectiveOrigin = "";
        }
      }
    } else if (requestHostHeader) {
      effectiveOrigin = parseHttpOrigin(`http://${requestHostHeader}`);
    }
  }

  let dbSettings: {
    primaryColor: string;
    allowedDomains: string;
    brandTitle: string;
    botDisplayName: string;
    botAvatarType: string;
    customAvatarUrl: string | null;
    themeMode: string;
    welcomeMessage: string;
    allowHumanEscalation: boolean;
    suggestedQuestions: string | null;
  } | null = null;

  try {
    dbSettings = await prisma.widgetSettings.findUnique({
      where: { workspaceId },
      select: {
        primaryColor: true,
        allowedDomains: true,
        brandTitle: true,
        botDisplayName: true,
        botAvatarType: true,
        customAvatarUrl: true,
        themeMode: true,
        welcomeMessage: true,
        allowHumanEscalation: true,
        suggestedQuestions: true,
      },
    });
  } catch {
    // Fail closed on DB errors without leaking sensitive details
    return (
      <UnauthorizedOrigin
        clientOrigin={effectiveOrigin}
        allowedDomains=""
      />
    );
  }

  // Fail closed if workspace widget settings do not exist
  if (!dbSettings) {
    return (
      <UnauthorizedOrigin
        clientOrigin={effectiveOrigin}
        allowedDomains=""
      />
    );
  }

  const domains = (dbSettings.allowedDomains || "")
    .split(",")
    .map((d) => d.trim())
    .filter(Boolean);

  // Per ADR-0006: Fail closed if allowedDomains is empty or origin does not match
  const allowed = isOriginAllowed(effectiveOrigin, domains);

  if (!allowed) {
    return (
      <UnauthorizedOrigin
        clientOrigin={effectiveOrigin}
        allowedDomains={process.env.NODE_ENV !== "production" ? dbSettings.allowedDomains : ""}
      />
    );
  }

  const cleanVisitorToken = visitor_token?.trim();
  if (!cleanVisitorToken) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-white text-sm text-gray-500 rounded-lg">
        Missing Visitor Token
      </div>
    );
  }

  const safePosition = position === "left" ? "left" : "right";
  const publicSettings = {
    primaryColor: dbSettings.primaryColor || "#0284c7",
    brandTitle: dbSettings.brandTitle || "Heyo Support",
    botDisplayName: dbSettings.botDisplayName || "Heyo AI Agent",
    botAvatarType: dbSettings.botAvatarType || "glass",
    customAvatarUrl: dbSettings.customAvatarUrl || "",
    themeMode: dbSettings.themeMode || "system",
    welcomeMessage:
      dbSettings.welcomeMessage ||
      "Hey there! 👋 How can our team or AI Agent help you today?",
    allowHumanEscalation: dbSettings.allowHumanEscalation ?? true,
    suggestedQuestions: dbSettings.suggestedQuestions ?? "[]",
  };

  return (
    <EmbedClient
      workspaceId={workspaceId}
      visitorToken={cleanVisitorToken}
      position={safePosition}
      verifiedOrigin={refererOrigin}
      settings={publicSettings}
    />
  );
}
