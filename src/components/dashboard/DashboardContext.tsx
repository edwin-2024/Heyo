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

const PARTYKIT_HOST = process.env.NEXT_PUBLIC_PARTYKIT_HOST || "127.0.0.1:1999";
const TOKEN_RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000] as const;
const TOKEN_REFRESH_LEAD_MS = 60_000;
const MIN_TOKEN_REFRESH_DELAY_MS = 15_000;

interface RealtimeTokenTicket {
  token: string;
  expiresAt: number;
}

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

export interface InboxSocketBridgeProps {
  workspaceId: string;
  onEvent: (event: InboxSocketEvent) => void;
  onConnectionChange?: (connected: boolean) => void;
}

interface AuthenticatedInboxSocketProps {
  workspaceId: string;
  token: string;
  expiresAtRef: React.MutableRefObject<number>;
  onNeedTokenRefresh: (immediate: boolean) => void;
  onSocketOpened: () => void;
  onEvent: (event: InboxSocketEvent) => void;
  onConnectionChange?: (connected: boolean) => void;
}

function AuthenticatedInboxSocket({
  workspaceId,
  token,
  expiresAtRef,
  onNeedTokenRefresh,
  onSocketOpened,
  onEvent,
  onConnectionChange,
}: AuthenticatedInboxSocketProps) {
  const tokenRef = useRef(token);
  const openedSinceTokenRef = useRef(false);
  if (tokenRef.current !== token) {
    tokenRef.current = token;
    openedSinceTokenRef.current = false;
  }

  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const onConnectionChangeRef = useRef(onConnectionChange);
  onConnectionChangeRef.current = onConnectionChange;

  const onNeedTokenRefreshRef = useRef(onNeedTokenRefresh);
  onNeedTokenRefreshRef.current = onNeedTokenRefresh;

  const onSocketOpenedRef = useRef(onSocketOpened);
  onSocketOpenedRef.current = onSocketOpened;

  // Stable query function keeps the open socket intact on token refresh and
  // supplies the latest signed ticket on any subsequent reconnect.
  const query = useCallback(() => ({ token: tokenRef.current }), []);

  useEffect(() => {
    return () => {
      onConnectionChangeRef.current?.(false);
    };
  }, []);

  usePartySocket({
    host: PARTYKIT_HOST,
    room: `inbox_${workspaceId}`,
    query,
    onOpen() {
      openedSinceTokenRef.current = true;
      onSocketOpenedRef.current();
      onConnectionChangeRef.current?.(true);
    },
    onClose() {
      onConnectionChangeRef.current?.(false);
      // Pre-open close (e.g. 401 rotated secret / outage) uses backoff; near-expiry refreshes immediately.
      if (!openedSinceTokenRef.current) {
        onNeedTokenRefreshRef.current(false);
      } else if (Date.now() >= expiresAtRef.current - TOKEN_REFRESH_LEAD_MS) {
        onNeedTokenRefreshRef.current(true);
      }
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

/**
 * Fetches a signed WebSocket ticket for `inbox_${workspaceId}` before opening the socket,
 * refreshes proactively before expiry, and retries failures with bounded backoff.
 */
export function InboxSocketBridge({
  workspaceId,
  onEvent,
  onConnectionChange,
}: InboxSocketBridgeProps) {
  const [tokenState, setTokenState] = useState<RealtimeTokenTicket | null>(null);
  const expiresAtRef = useRef<number>(0);
  const retryAttemptRef = useRef<number>(0);
  const proactiveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const generationRef = useRef<number>(0);

  const clearProactiveTimer = useCallback(() => {
    if (proactiveTimerRef.current !== null) {
      clearTimeout(proactiveTimerRef.current);
      proactiveTimerRef.current = null;
    }
  }, []);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const clearAllTimers = useCallback(() => {
    clearProactiveTimer();
    clearRetryTimer();
  }, [clearProactiveTimer, clearRetryTimer]);

  const fetchToken = useCallback(
    async (targetWorkspaceId: string, expectedGen: number) => {
      if (
        !targetWorkspaceId ||
        inFlightRef.current ||
        generationRef.current !== expectedGen
      ) {
        return;
      }

      inFlightRef.current = true;
      clearAllTimers();

      try {
        const ticket: RealtimeTokenTicket =
          await orpc.workspace.getRealtimeToken({
            workspaceId: targetWorkspaceId,
          });

        if (generationRef.current !== expectedGen) {
          return;
        }

        if (
          !ticket ||
          typeof ticket.token !== "string" ||
          !ticket.token ||
          typeof ticket.expiresAt !== "number" ||
          !Number.isFinite(ticket.expiresAt)
        ) {
          throw new Error("Invalid realtime token ticket");
        }

        // Keep retryAttemptRef until WS onOpen succeeds so repeated pre-open 401/outage closes stay backed off.
        expiresAtRef.current = ticket.expiresAt;
        setTokenState(ticket);

        const refreshDelayMs = Math.max(
          MIN_TOKEN_REFRESH_DELAY_MS,
          ticket.expiresAt - Date.now() - TOKEN_REFRESH_LEAD_MS
        );
        clearProactiveTimer();
        proactiveTimerRef.current = setTimeout(() => {
          proactiveTimerRef.current = null;
          void fetchToken(targetWorkspaceId, expectedGen);
        }, refreshDelayMs);
      } catch {
        if (generationRef.current !== expectedGen) {
          return;
        }

        const attempt = retryAttemptRef.current;
        const backoffMs =
          TOKEN_RETRY_DELAYS_MS[
            Math.min(attempt, TOKEN_RETRY_DELAYS_MS.length - 1)
          ] ?? 30_000;
        retryAttemptRef.current = Math.min(
          attempt + 1,
          TOKEN_RETRY_DELAYS_MS.length - 1
        );

        clearAllTimers();
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          void fetchToken(targetWorkspaceId, expectedGen);
        }, backoffMs);
      } finally {
        if (generationRef.current === expectedGen) {
          inFlightRef.current = false;
        }
      }
    },
    [clearAllTimers, clearProactiveTimer]
  );

  useEffect(() => {
    const gen = ++generationRef.current;
    inFlightRef.current = false;
    retryAttemptRef.current = 0;
    expiresAtRef.current = 0;
    clearAllTimers();
    setTokenState(null);

    if (workspaceId) {
      void fetchToken(workspaceId, gen);
    }

    return () => {
      generationRef.current += 1;
      inFlightRef.current = false;
      clearAllTimers();
    };
  }, [workspaceId, fetchToken, clearAllTimers]);

  const handleSocketOpened = useCallback(() => {
    retryAttemptRef.current = 0;
    clearRetryTimer();
    if (
      workspaceId &&
      !inFlightRef.current &&
      proactiveTimerRef.current === null &&
      expiresAtRef.current > 0
    ) {
      const gen = generationRef.current;
      const refreshDelayMs = Math.max(
        MIN_TOKEN_REFRESH_DELAY_MS,
        expiresAtRef.current - Date.now() - TOKEN_REFRESH_LEAD_MS
      );
      proactiveTimerRef.current = setTimeout(() => {
        proactiveTimerRef.current = null;
        void fetchToken(workspaceId, gen);
      }, refreshDelayMs);
    }
  }, [clearRetryTimer, workspaceId, fetchToken]);

  const handleNeedTokenRefresh = useCallback(
    (immediate: boolean) => {
      if (!workspaceId || inFlightRef.current) return;
      const gen = generationRef.current;
      if (immediate) {
        void fetchToken(workspaceId, gen);
        return;
      }
      if (retryTimerRef.current !== null) return;
      clearProactiveTimer();
      const attempt = retryAttemptRef.current;
      const backoffMs =
        TOKEN_RETRY_DELAYS_MS[
          Math.min(attempt, TOKEN_RETRY_DELAYS_MS.length - 1)
        ] ?? 30_000;
      retryAttemptRef.current = Math.min(
        attempt + 1,
        TOKEN_RETRY_DELAYS_MS.length - 1
      );
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null;
        void fetchToken(workspaceId, gen);
      }, backoffMs);
    },
    [workspaceId, fetchToken, clearProactiveTimer]
  );

  if (!workspaceId || !tokenState?.token) {
    return null;
  }

  return (
    <AuthenticatedInboxSocket
      key={workspaceId}
      workspaceId={workspaceId}
      token={tokenState.token}
      expiresAtRef={expiresAtRef}
      onNeedTokenRefresh={handleNeedTokenRefresh}
      onSocketOpened={handleSocketOpened}
      onEvent={onEvent}
      onConnectionChange={onConnectionChange}
    />
  );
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
          key={workspace.id}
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
