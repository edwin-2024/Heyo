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
import { toast } from "sonner";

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
  const prevContextBrandTitleRef = useRef<string | undefined>(
    resolvedSourceWorkspace?.widgetSettings?.brandTitle
  );
  const updateWidgetSettingsLocal = dashboardCtx?.updateWidgetSettingsLocal;

  // Keep synced with external DashboardContext workspace updates (e.g., workspace rename)
  // without reverting unsaved brandTitle edits on every keystroke.
  useEffect(() => {
    if (!resolvedSourceWorkspace?.id) return;
    setWorkspaceName(resolvedSourceWorkspace.name);
    const nextBrandTitle = resolvedSourceWorkspace.widgetSettings?.brandTitle;
    if (resolvedSourceWorkspace.id !== settings.workspaceId) {
      prevContextBrandTitleRef.current = nextBrandTitle;
      setSettings(buildSettingsFromWorkspace(resolvedSourceWorkspace));
    } else if (nextBrandTitle !== prevContextBrandTitleRef.current) {
      prevContextBrandTitleRef.current = nextBrandTitle;
      if (nextBrandTitle) {
        setSettings((prev) =>
          prev.brandTitle === nextBrandTitle
            ? prev
            : { ...prev, brandTitle: nextBrandTitle }
        );
      }
    }
  }, [resolvedSourceWorkspace, settings.workspaceId]);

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
      {/* 1. Top Header Banner */}
      <HeaderBanner userName={userName} workspaceName={workspaceName} />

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
