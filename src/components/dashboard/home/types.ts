export type WidgetThemeMode = "light" | "dark" | "system";
export type WidgetPosition = "right" | "left";
export type WidgetAvatarType = "glass" | "bot" | "sparkle" | "custom";

export interface WidgetSettings {
  brandTitle: string;
  botDisplayName: string;
  primaryColor: string;
  themeMode: WidgetThemeMode;
  position: WidgetPosition;
  botAvatarType: WidgetAvatarType;
  customAvatarUrl?: string;
  welcomeMessage: string;
  allowHumanEscalation: boolean;
  handoffThreshold: number;
  offlineEmailCapture: boolean;
  allowedDomains: string;
  workspaceId: string;
  suggestedQuestions?: string;
}

export const DEFAULT_WIDGET_SETTINGS: WidgetSettings = {
  brandTitle: "Heyo Support",
  botDisplayName: "Heyo AI Agent",
  primaryColor: "#0284c7",
  themeMode: "system",
  position: "right",
  botAvatarType: "glass",
  customAvatarUrl: "",
  welcomeMessage: "Hey there! 👋 How can our team or AI Agent help you today?",
  allowHumanEscalation: true,
  handoffThreshold: 0.55,
  offlineEmailCapture: true,
  allowedDomains:
    "http://localhost:3000, http://localhost:4000, http://localhost:5000, https://example.com",
  workspaceId: "ws_live_01",
  suggestedQuestions: "[]",
};

export interface RawWidgetSettingsInput {
  workspaceId?: string | null;
  brandTitle?: string | null;
  botDisplayName?: string | null;
  primaryColor?: string | null;
  themeMode?: string | null;
  position?: string | null;
  botAvatarType?: string | null;
  customAvatarUrl?: string | null;
  welcomeMessage?: string | null;
  allowHumanEscalation?: boolean | null;
  handoffThreshold?: number | null;
  offlineEmailCapture?: boolean | null;
  allowedDomains?: string | null;
  suggestedQuestions?: string | null;
}

export function normalizeThemeMode(
  value: string | null | undefined
): WidgetThemeMode {
  if (value === "light" || value === "dark" || value === "system") {
    return value;
  }
  return "system";
}

export function normalizePosition(
  value: string | null | undefined
): WidgetPosition {
  if (value === "left" || value === "right") {
    return value;
  }
  return "right";
}

export function normalizeBotAvatarType(
  value: string | null | undefined
): WidgetAvatarType {
  if (
    value === "glass" ||
    value === "bot" ||
    value === "sparkle" ||
    value === "custom"
  ) {
    return value;
  }
  return "glass";
}

export function toWidgetSettings(
  raw: RawWidgetSettingsInput | null | undefined,
  fallbackWorkspaceId?: string,
  fallbackBrandTitle?: string
): WidgetSettings {
  return {
    workspaceId:
      raw?.workspaceId ||
      fallbackWorkspaceId ||
      DEFAULT_WIDGET_SETTINGS.workspaceId,
    brandTitle:
      raw?.brandTitle ??
      fallbackBrandTitle ??
      DEFAULT_WIDGET_SETTINGS.brandTitle,
    botDisplayName:
      raw?.botDisplayName ?? DEFAULT_WIDGET_SETTINGS.botDisplayName,
    primaryColor: raw?.primaryColor ?? DEFAULT_WIDGET_SETTINGS.primaryColor,
    themeMode: normalizeThemeMode(raw?.themeMode),
    position: normalizePosition(raw?.position),
    botAvatarType: normalizeBotAvatarType(raw?.botAvatarType),
    customAvatarUrl: raw?.customAvatarUrl ?? "",
    welcomeMessage:
      raw?.welcomeMessage ?? DEFAULT_WIDGET_SETTINGS.welcomeMessage,
    allowHumanEscalation:
      raw?.allowHumanEscalation ?? DEFAULT_WIDGET_SETTINGS.allowHumanEscalation,
    handoffThreshold:
      raw?.handoffThreshold ?? DEFAULT_WIDGET_SETTINGS.handoffThreshold,
    offlineEmailCapture:
      raw?.offlineEmailCapture ?? DEFAULT_WIDGET_SETTINGS.offlineEmailCapture,
    allowedDomains:
      raw?.allowedDomains ?? DEFAULT_WIDGET_SETTINGS.allowedDomains,
    suggestedQuestions:
      raw?.suggestedQuestions ?? DEFAULT_WIDGET_SETTINGS.suggestedQuestions,
  };
}

export interface ChatMessage {
  id: string;
  sender: "visitor" | "bot" | "operator" | "system";
  text: string;
  timestamp: string;
  isOffTopic?: boolean;
  isHandoff?: boolean;
  confidenceScore?: number;
  metadata?: {
    model?: string;
    latencyMs?: number;
    intentStatus?: "ON_TOPIC" | "OFF_TOPIC" | "HANDOFF";
  };
}
