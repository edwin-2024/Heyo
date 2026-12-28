"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { HeaderBanner } from "./HeaderBanner";
import { KpiMetricsGrid } from "./KpiMetricsGrid";
import { WidgetConfigPanel } from "./WidgetConfigPanel";
import { WidgetSimulator } from "./WidgetSimulator";
import { WidgetSettings, DEFAULT_WIDGET_SETTINGS, toWidgetSettings } from "./types";
import type { DashboardWorkspace } from "@/app/dashboard/_lib/get-workspace";
import { useDashboardOptional } from "@/components/dashboard/DashboardContext";
import { orpc } from "@/lib/orpc";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface HomeDashboardOverviewProps {
  userName?: string | null;
  workspaceName?: string;
  initialWorkspace?: DashboardWorkspace | null;
}

function buildSettingsFromWorkspace(
  ws: DashboardWorkspace | null | undefined
): WidgetSettings {
  if (!ws?.id) return DEFAULT_WIDGET_SETTINGS;
  return toWidgetSettings(ws.widgetSettings, ws.id, ws.name);
}

export function HomeDashboardOverview({
  userName = "Operator",
  workspaceName: initialWorkspaceName = "Workspace",
  initialWorkspace,
}: HomeDashboardOverviewProps) {
  const dashboardCtx = useDashboardOptional();
  const resolvedSourceWorkspace =
    dashboardCtx?.workspace && dashboardCtx.workspace.id
      ? dashboardCtx.workspace
      : initialWorkspace;

  const [settings, setSettings] = useState<WidgetSettings>(() =>
    buildSettingsFromWorkspace(resolvedSourceWorkspace)
  );
  const [workspaceName, setWorkspaceName] = useState<string>(
    resolvedSourceWorkspace?.name || initialWorkspaceName
  );
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "idle">("idle");

  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSettingsRef = useRef<WidgetSettings | null>(null);
  const updateWidgetSettingsLocal = dashboardCtx?.updateWidgetSettingsLocal;

  // Keep synced with DashboardContext workspace updates (e.g., workspace rename)
  useEffect(() => {
    if (!resolvedSourceWorkspace?.id) return;
    setWorkspaceName(resolvedSourceWorkspace.name);
    if (resolvedSourceWorkspace.id !== settings.workspaceId) {
      setSettings(buildSettingsFromWorkspace(resolvedSourceWorkspace));
    }
  }, [
    resolvedSourceWorkspace,
    settings.workspaceId,
  ]);

  // Fallback load ONLY if initialWorkspace was not passed from server
  useEffect(() => {
    if (resolvedSourceWorkspace?.id) return;
    let mounted = true;

    orpc.workspace
      .getWorkspace()
      .then((ws) => {
        if (!mounted || !ws) return;
        if (ws.name) setWorkspaceName(ws.name);
        if (ws.widgetSettings) {
          setSettings(toWidgetSettings(ws.widgetSettings, ws.id, ws.name));
        } else {
          setSettings((prev) => ({ ...prev, workspaceId: ws.id }));
        }
      })
      .catch((err) => {
        console.error("Failed to load Workspace from Postgres:", err);
      });

    return () => {
      mounted = false;
    };
  }, [resolvedSourceWorkspace?.id]);

  // Flush any pending debounced settings save if navigating away mid-debounce
  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      if (idleTimeoutRef.current) {
        clearTimeout(idleTimeoutRef.current);
        idleTimeoutRef.current = null;
      }
      const pending = pendingSettingsRef.current;
      if (pending && pending.workspaceId && pending.workspaceId !== "ws_live_01") {
        pendingSettingsRef.current = null;
        updateWidgetSettingsLocal?.({
          ...pending,
          customAvatarUrl: pending.customAvatarUrl ?? "",
          suggestedQuestions: pending.suggestedQuestions ?? "[]",
        });
        void orpc.workspace
          .updateWidgetSettings({
            workspaceId: pending.workspaceId,
            settings: {
              brandTitle: pending.brandTitle,
              botDisplayName: pending.botDisplayName,
              primaryColor: pending.primaryColor,
              themeMode: pending.themeMode,
              position: pending.position,
              botAvatarType: pending.botAvatarType,
              customAvatarUrl: pending.customAvatarUrl ?? "",
              welcomeMessage: pending.welcomeMessage,
              allowHumanEscalation: pending.allowHumanEscalation,
              handoffThreshold: pending.handoffThreshold,
              offlineEmailCapture: pending.offlineEmailCapture,
              allowedDomains: pending.allowedDomains,
              suggestedQuestions: pending.suggestedQuestions,
            },
          })
          .catch(() => {});
      }
    };
  }, [updateWidgetSettingsLocal]);

  // Persist widget settings to Postgres with debounce
  const persistSettings = useCallback(
    (newSettings: WidgetSettings) => {
      if (!newSettings.workspaceId || newSettings.workspaceId === "ws_live_01") {
        return;
      }

      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      if (idleTimeoutRef.current) clearTimeout(idleTimeoutRef.current);

      pendingSettingsRef.current = newSettings;
      setSaveStatus("saving");
      saveTimeoutRef.current = setTimeout(async () => {
        pendingSettingsRef.current = null;
        try {
          await orpc.workspace.updateWidgetSettings({
            workspaceId: newSettings.workspaceId,
            settings: {
              brandTitle: newSettings.brandTitle,
              botDisplayName: newSettings.botDisplayName,
              primaryColor: newSettings.primaryColor,
              themeMode: newSettings.themeMode,
              position: newSettings.position,
              botAvatarType: newSettings.botAvatarType,
              customAvatarUrl: newSettings.customAvatarUrl ?? "",
              welcomeMessage: newSettings.welcomeMessage,
              allowHumanEscalation: newSettings.allowHumanEscalation,
              handoffThreshold: newSettings.handoffThreshold,
              offlineEmailCapture: newSettings.offlineEmailCapture,
              allowedDomains: newSettings.allowedDomains,
              suggestedQuestions: newSettings.suggestedQuestions,
            },
          });

          updateWidgetSettingsLocal?.({
            ...newSettings,
            customAvatarUrl: newSettings.customAvatarUrl ?? "",
            suggestedQuestions: newSettings.suggestedQuestions ?? "[]",
          });

          setSaveStatus("saved");
          idleTimeoutRef.current = setTimeout(() => {
            setSaveStatus("idle");
          }, 2200);
        } catch (err: unknown) {
          console.error("Failed to save widget settings:", err);
          setSaveStatus("idle");
          toast.error(
            err instanceof Error
              ? err.message
              : "Failed to save widget settings"
          );
        }
      }, 600);
    },
    [updateWidgetSettingsLocal]
  );

  const handleSettingsChange = useCallback(
    (newSettings: WidgetSettings) => {
      setSettings(newSettings);
      persistSettings(newSettings);
    },
    [persistSettings]
  );

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-16">
      {/* 1. Top Header Banner with smooth Save Status Indicator */}
      <div className="relative">
        <HeaderBanner userName={userName} workspaceName={workspaceName} />
        <div
          aria-live="polite"
          className={cn(
            "pointer-events-none absolute top-4 right-4 sm:top-6 sm:right-6 transition-[opacity,transform] duration-200 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)]",
            saveStatus === "idle"
              ? "opacity-0 -translate-y-1"
              : "opacity-100 translate-y-0"
          )}
        >
          {saveStatus === "saving" ? (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-muted text-muted-foreground border border-border shadow-xs">
              <Loader2 className="h-3 w-3 animate-spin text-primary" />
              <span>Saving...</span>
            </div>
          ) : saveStatus === "saved" ? (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shadow-xs">
              <Check className="h-3 w-3" />
              <span>Saved</span>
            </div>
          ) : null}
        </div>
      </div>

      {/* 2. Top-line Operator KPI Health Metrics Grid */}
      <KpiMetricsGrid workspaceId={settings.workspaceId} />

      {/* 3. Main Dual Panel: Configuration on Left & Real-time Live Simulator on Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-6">
          <WidgetConfigPanel
            settings={settings}
            onChange={handleSettingsChange}
            saveStatus={saveStatus}
          />
        </div>

        <div className="lg:col-span-5 lg:sticky lg:top-6">
          <WidgetSimulator settings={settings} />
        </div>
      </div>
    </div>
  );
}
