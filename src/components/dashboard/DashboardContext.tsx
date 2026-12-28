"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import usePartySocket from "partysocket/react";
import { orpc } from "@/lib/orpc";
import type {
  DashboardWidgetSettings,
  DashboardWorkspace,
} from "@/app/dashboard/_lib/get-workspace";

export interface InboxSocketEvent {
  type: string;
  payload?: {
    conversationId?: string;
    status?: string;
    lastMessage?: {
      id?: string;
      conversationId?: string;
      sender?: string;
      text?: string;
      createdAt?: string;
      metadata?: Record<string, unknown>;
    };
    [key: string]: unknown;
  };
}

export type InboxEventListener = (event: InboxSocketEvent) => void;

interface DashboardContextValue {
  workspace: DashboardWorkspace;
  workspaceId: string;
  workspaceName: string;
  setWorkspace: React.Dispatch<React.SetStateAction<DashboardWorkspace>>;
  updateWorkspaceName: (name: string) => void;
  updateWidgetSettingsLocal: (settings: DashboardWidgetSettings) => void;
  waitingCount: number;
  setWaitingCount: React.Dispatch<React.SetStateAction<number>>;
  metricsRevision: number;
  bumpMetricsRevision: () => void;
  subscribeInboxEvent: (listener: InboxEventListener) => () => void;
  isSocketConnected: boolean;
}

const DashboardContext = createContext<DashboardContextValue | null>(null);

interface InboxSocketBridgeProps {
  workspaceId: string;
  onEvent: (event: InboxSocketEvent) => void;
  onConnectionChange: (connected: boolean) => void;
}

/**
 * Conditionally mounts ONLY when workspaceId is non-empty so no placeholder socket is ever opened.
 */
function InboxSocketBridge({
  workspaceId,
  onEvent,
  onConnectionChange,
}: InboxSocketBridgeProps) {
  const onEventRef = useRef(onEvent);
  const onConnectionChangeRef = useRef(onConnectionChange);
  onEventRef.current = onEvent;
  onConnectionChangeRef.current = onConnectionChange;

  usePartySocket({
    host: process.env.NEXT_PUBLIC_PARTYKIT_HOST || "127.0.0.1:1999",
    room: `inbox_${workspaceId}`,
    onOpen() {
      onConnectionChangeRef.current(true);
    },
    onClose() {
      onConnectionChangeRef.current(false);
    },
    onMessage(event) {
      try {
        const parsed = JSON.parse(event.data) as InboxSocketEvent;
        if (parsed && typeof parsed.type === "string") {
          onEventRef.current(parsed);
        }
      } catch {
        // Ignore malformed websocket frames
      }
    },
  });

  return null;
}

interface DashboardProviderProps {
  initialWorkspace: DashboardWorkspace;
  initialWaitingCount?: number;
  children: React.ReactNode;
}

export function DashboardProvider({
  initialWorkspace,
  initialWaitingCount = 0,
  children,
}: DashboardProviderProps) {
  const [workspace, setWorkspace] = useState<DashboardWorkspace>(initialWorkspace);
  const [waitingCount, setWaitingCount] = useState<number>(initialWaitingCount);
  const [metricsRevision, setMetricsRevision] = useState<number>(0);
  const [isSocketConnected, setIsSocketConnected] = useState<boolean>(false);

  const listenersRef = useRef<Set<InboxEventListener>>(new Set());
  const isRefreshingRef = useRef<boolean>(false);
  const pendingRefreshRef = useRef<boolean>(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync if server-provided initialWorkspace identity changes across hard navigations
  useEffect(() => {
    if (initialWorkspace.id && initialWorkspace.id !== workspace.id) {
      setWorkspace(initialWorkspace);
      setWaitingCount(initialWaitingCount);
    }
  }, [initialWorkspace, initialWaitingCount, workspace.id]);

  const refreshWaitingCount = useCallback(async (wsId: string) => {
    if (!wsId) return;
    if (isRefreshingRef.current) {
      pendingRefreshRef.current = true;
      return;
    }

    isRefreshingRef.current = true;
    try {
      const counts = await orpc.conversation.getCounts({ workspaceId: wsId });
      if (counts) {
        setWaitingCount(counts.waiting);
      }
    } catch {
      // Non-fatal: socket or next interaction will reconcile
    } finally {
      isRefreshingRef.current = false;
      if (pendingRefreshRef.current) {
        pendingRefreshRef.current = false;
        void refreshWaitingCount(wsId);
      }
    }
  }, []);

  const bumpMetricsRevision = useCallback(() => {
    setMetricsRevision((rev) => rev + 1);
  }, []);

  const scheduleCountsRefresh = useCallback(
    (wsId: string) => {
      if (!wsId) return;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        setMetricsRevision((rev) => rev + 1);
        void refreshWaitingCount(wsId);
      }, 150);
    },
    [refreshWaitingCount]
  );

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const handleInboxSocketEvent = useCallback(
    (event: InboxSocketEvent) => {
      for (const listener of listenersRef.current) {
        listener(event);
      }

      if (
        event.type === "conversation:status_changed" ||
        event.type === "conversation:updated"
      ) {
        scheduleCountsRefresh(workspace.id);
      }
    },
    [scheduleCountsRefresh, workspace.id]
  );

  // Synchronize local status updates dispatched by LiveInbox actions
  useEffect(() => {
    const handleLocalStatusChanged = () => {
      setMetricsRevision((rev) => rev + 1);
      if (workspace.id) {
        void refreshWaitingCount(workspace.id);
      }
    };

    window.addEventListener(
      "heyo:conversation_status_changed",
      handleLocalStatusChanged
    );
    return () => {
      window.removeEventListener(
        "heyo:conversation_status_changed",
        handleLocalStatusChanged
      );
    };
  }, [workspace.id, refreshWaitingCount]);

  const subscribeInboxEvent = useCallback((listener: InboxEventListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const updateWorkspaceName = useCallback((name: string) => {
    setWorkspace((prev) => ({
      ...prev,
      name,
    }));
  }, []);

  const updateWidgetSettingsLocal = useCallback(
    (settings: DashboardWidgetSettings) => {
      setWorkspace((prev) => ({
        ...prev,
        widgetSettings: settings,
      }));
    },
    []
  );

  const value = useMemo<DashboardContextValue>(
    () => ({
      workspace,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      setWorkspace,
      updateWorkspaceName,
      updateWidgetSettingsLocal,
      waitingCount,
      setWaitingCount,
      metricsRevision,
      bumpMetricsRevision,
      subscribeInboxEvent,
      isSocketConnected,
    }),
    [
      workspace,
      updateWorkspaceName,
      updateWidgetSettingsLocal,
      waitingCount,
      metricsRevision,
      bumpMetricsRevision,
      subscribeInboxEvent,
      isSocketConnected,
    ]
  );

  return (
    <DashboardContext.Provider value={value}>
      {workspace.id ? (
        <InboxSocketBridge
          workspaceId={workspace.id}
          onEvent={handleInboxSocketEvent}
          onConnectionChange={setIsSocketConnected}
        />
      ) : null}
      {children}
    </DashboardContext.Provider>
  );
}

export function useDashboard(): DashboardContextValue {
  const ctx = useContext(DashboardContext);
  if (!ctx) {
    throw new Error("useDashboard must be used within DashboardProvider");
  }
  return ctx;
}

export function useDashboardOptional(): DashboardContextValue | null {
  return useContext(DashboardContext);
}
