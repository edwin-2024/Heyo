"use client";

import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import usePartySocket from "partysocket/react";
import type PartySocket from "partysocket";
import { toast } from "sonner";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ConversationList } from "./ConversationList";
import { ActiveThread } from "./ActiveThread";
import { VisitorInspector } from "./VisitorInspector";
import {
  ConversationItem,
  ConversationMessage,
  ConversationStatus,
  FilterTab,
  MessageMetadata,
} from "./types";
import {
  InboxSocketBridge,
  type InboxSocketEvent,
  useDashboardOptional,
} from "@/components/dashboard/DashboardContext";
import { orpc } from "@/lib/orpc";
import { cn } from "@/lib/utils";

const PARTYKIT_HOST = process.env.NEXT_PUBLIC_PARTYKIT_HOST || "127.0.0.1:1999";
const TYPING_THROTTLE_MS = 1200;

interface LiveInboxProps {
  workspaceId?: string;
  onWaitingCountChange?: (count: number) => void;
}

interface RawMessagePayload {
  id: string;
  conversationId?: string;
  sender: string;
  text: string;
  createdAt?: string;
  metadata?: unknown;
}

interface InboxEvent {
  type: string;
  payload?: {
    conversationId?: string;
    visitorId?: string;
    status?: string;
    lastMessage?: RawMessagePayload;
  };
}

interface ChatRoomEvent {
  type: string;
  payload?: {
    id?: string;
    conversationId?: string;
    messageId?: string;
    persistedMessageId?: string;
    chunk?: string;
    seq?: number;
    fullText?: string;
    sender?: string;
    text?: string;
    createdAt?: string;
    metadata?: unknown;
    status?: string;
  };
}

function mapBackendStatus(status?: string | null): ConversationStatus {
  switch (status) {
    case "WAITING_HUMAN":
      return "WAITING_HUMAN";
    case "OPERATOR_ANSWERED":
    case "HUMAN_ACTIVE":
      return "HUMAN_ACTIVE";
    case "RESOLVED":
    case "CLOSED":
      return "CLOSED";
    case "AI_ANSWERING":
    default:
      return "AI_ANSWERING";
  }
}

function mapToBackendStatus(
  status: ConversationStatus
): "AI_ANSWERING" | "WAITING_HUMAN" | "OPERATOR_ANSWERED" | "RESOLVED" {
  switch (status) {
    case "WAITING_HUMAN":
      return "WAITING_HUMAN";
    case "HUMAN_ACTIVE":
      return "OPERATOR_ANSWERED";
    case "CLOSED":
      return "RESOLVED";
    case "AI_ANSWERING":
    default:
      return "AI_ANSWERING";
  }
}

function mapBackendSender(
  rawSender: string,
  visitorName: string
): { sender: ConversationMessage["sender"]; senderName: string } {
  switch (rawSender) {
    case "operator":
      return { sender: "operator", senderName: "Operator (You)" };
    case "bot":
    case "ai":
      return { sender: "ai", senderName: "Heyo AI Agent" };
    case "system":
      return { sender: "system", senderName: "System" };
    case "visitor":
    default:
      return { sender: "visitor", senderName: visitorName };
  }
}

function asMetadata(raw: unknown): MessageMetadata | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  return raw as MessageMetadata;
}

function formatRelativeTime(dateString?: string | null): string {
  if (!dateString) return "Just now";
  try {
    const diffMs = Date.now() - new Date(dateString).getTime();
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return "Just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    return `${diffDays}d ago`;
  } catch {
    return "Just now";
  }
}

function formatClockTime(dateString?: string | null): string {
  if (!dateString) return "Just now";
  try {
    return new Date(dateString).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "Just now";
  }
}

function parseVisitorMetadata(
  convId: string,
  visitorId?: string | null,
  metadata?: MessageMetadata | null,
  createdAt?: string
) {
  const seed = visitorId || convId;
  const vShort = seed.slice(-4);
  const meta = metadata || {};

  const ua = typeof meta.userAgent === "string" ? meta.userAgent : "";
  let browser = "Web Browser";
  let os = "Desktop";
  let device = "Desktop";

  if (/chrome|crios/i.test(ua) && !/edg/i.test(ua)) browser = "Chrome";
  else if (/safari/i.test(ua) && !/chrome|crios/i.test(ua)) browser = "Safari";
  else if (/firefox|fxios/i.test(ua)) browser = "Firefox";
  else if (/edg/i.test(ua)) browser = "Edge";

  if (/iphone|ipad|ipod/i.test(ua)) {
    os = "iOS";
    device = "Mobile";
  } else if (/android/i.test(ua)) {
    os = "Android";
    device = "Mobile";
  } else if (/windows/i.test(ua)) {
    os = "Windows";
  } else if (/macintosh|mac os x/i.test(ua)) {
    os = "macOS";
  } else if (/linux/i.test(ua)) {
    os = "Linux";
  }

  const timeZone = typeof meta.timeZone === "string" ? meta.timeZone : "UTC";
  let localTime = "Active";
  try {
    localTime = new Date().toLocaleTimeString([], {
      timeZone: timeZone !== "UTC" ? timeZone : undefined,
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    localTime = "Active";
  }

  const origin =
    typeof meta.origin === "string" && meta.origin ? meta.origin : "External Website";
  const language =
    typeof meta.language === "string" && meta.language ? meta.language : "en-US";
  const email = typeof meta.email === "string" ? meta.email : undefined;

  return {
    id: seed,
    name: `Visitor ${vShort}`,
    handle: `@visitor_${vShort}`,
    avatarSeed: seed,
    isOnline: true,
    email,
    currentPage: origin,
    location: timeZone !== "UTC" ? timeZone.replace(/_/g, " ") : "Web Visitor",
    localTime,
    language,
    device,
    browser,
    os,
    cameFrom: origin !== "External Website" ? origin : "Direct",
    firstSeen: formatRelativeTime(createdAt),
    lastSeen: "Just now",
    visitsCount: 1,
  };
}

function applySequencedChunk(
  streamMap: Map<string, { lastSeq: number; pendingChunks: Map<number, string>; text: string }>,
  messageId: string,
  chunk: string,
  seq?: number
): string | null {
  let entry = streamMap.get(messageId);
  if (!entry) {
    entry = { lastSeq: -1, pendingChunks: new Map(), text: "" };
    streamMap.set(messageId, entry);
  }

  if (typeof seq === "number") {
    if (seq <= entry.lastSeq) return null;
    entry.pendingChunks.set(seq, chunk);
    while (entry.pendingChunks.has(entry.lastSeq + 1)) {
      entry.lastSeq += 1;
      entry.text += entry.pendingChunks.get(entry.lastSeq) ?? "";
      entry.pendingChunks.delete(entry.lastSeq);
    }
  } else {
    entry.text += chunk;
  }

  return entry.text;
}

function dispatchStatusEvent(conversationId: string, status: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("heyo:conversation_status_changed", {
      detail: { conversationId, status },
    })
  );
}

/**
 * Conditional PartyKit socket bridge for `room_${workspaceId}_${conversationId}`.
 * Only mounted when a conversation is selected (zero "dummy_room" sockets).
 */
function ChatRoomSocketBridge({
  workspaceId,
  conversationId,
  onEvent,
  socketRef,
}: {
  workspaceId: string;
  conversationId: string;
  onEvent: (conversationId: string, event: ChatRoomEvent) => void;
  socketRef: React.MutableRefObject<PartySocket | null>;
}) {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const socket = usePartySocket({
    host: PARTYKIT_HOST,
    room: `room_${workspaceId}_${conversationId}`,
    onMessage(event) {
      try {
        const parsed = JSON.parse(event.data) as ChatRoomEvent;
        onEventRef.current(conversationId, parsed);
      } catch {
        // ignore malformed frame
      }
    },
  });

  useEffect(() => {
    socketRef.current = socket;
    return () => {
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };
  }, [socket, socketRef]);

  return null;
}

export function LiveInbox({
  workspaceId: workspaceIdProp,
  onWaitingCountChange,
}: LiveInboxProps) {
  const dashboard = useDashboardOptional();
  const subscribeInboxEvent = dashboard?.subscribeInboxEvent;
  const effectiveWorkspaceProp = workspaceIdProp || dashboard?.workspaceId;
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<FilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showInspector, setShowInspector] = useState(true);
  const [workspaceId, setWorkspaceId] = useState<string>(effectiveWorkspaceProp || "");
  const [isLoading, setIsLoading] = useState(true);
  const [visitorTypingByConv, setVisitorTypingByConv] = useState<Record<string, boolean>>({});
  const [pulsingIds, setPulsingIds] = useState<Record<string, boolean>>({});
  const [isDesktop, setIsDesktop] = useState(true);

  const hasDashboardSocket = Boolean(
    subscribeInboxEvent &&
      dashboard?.workspaceId &&
      dashboard.workspaceId === workspaceId
  );

  const conversationsRef = useRef<ConversationItem[]>([]);
  conversationsRef.current = conversations;

  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;

  const mobileThreadWrapperRef = useRef<HTMLDivElement>(null);
  const mobileInspectorDrawerRef = useRef<HTMLDivElement>(null);
  const prevMobileInspectorOpenRef = useRef(false);
  const prevWorkspacePropRef = useRef<string | undefined>(effectiveWorkspaceProp);

  const chatSocketRef = useRef<PartySocket | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const visitorTypingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pulseTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const streamStateRef = useRef<
    Map<string, { lastSeq: number; pendingChunks: Map<number, string>; text: string }>
  >(new Map());
  const completedStreamIdsRef = useRef<Set<string>>(new Set());
  const onWaitingCountChangeRef = useRef(onWaitingCountChange);
  onWaitingCountChangeRef.current = onWaitingCountChange;
  const lastReportedWaitingRef = useRef<number | null>(null);

  // Responsive breakpoint listener (<1024px switches to master-detail + slide-over drawer)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const updateMatch = () => {
      const desktop = mq.matches;
      setIsDesktop(desktop);
      if (!desktop) {
        setShowInspector(false);
      }
    };
    updateMatch();
    mq.addEventListener("change", updateMatch);
    return () => mq.removeEventListener("change", updateMatch);
  }, []);

  // Close mobile inspector drawer cleanly on Escape before thread deselection runs
  useEffect(() => {
    if (isDesktop || !showInspector || !selectedId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setShowInspector(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isDesktop, showInspector, selectedId]);

  // Cleanup active timers on unmount
  useEffect(() => {
    return () => {
      Object.values(visitorTypingTimersRef.current).forEach(clearTimeout);
      Object.values(pulseTimersRef.current).forEach(clearTimeout);
    };
  }, []);

  // Sync workspaceId prop/context when passed from parent and clear stale cross-workspace state
  useEffect(() => {
    const prevProp = prevWorkspacePropRef.current;
    prevWorkspacePropRef.current = effectiveWorkspaceProp;

    if (
      prevProp &&
      effectiveWorkspaceProp &&
      prevProp !== effectiveWorkspaceProp
    ) {
      setConversations([]);
      setSelectedId(null);
      setVisitorTypingByConv({});
      setPulsingIds({});
      streamStateRef.current.clear();
      completedStreamIdsRef.current.clear();
      lastReportedWaitingRef.current = null;
    }

    if (effectiveWorkspaceProp && effectiveWorkspaceProp !== workspaceId) {
      setWorkspaceId(effectiveWorkspaceProp);
    }
  }, [effectiveWorkspaceProp, workspaceId]);

  // Load workspace (if omitted) & conversations from Postgres
  useEffect(() => {
    let mounted = true;
    setIsLoading(true);

    const resolveWorkspaceId = effectiveWorkspaceProp
      ? Promise.resolve(effectiveWorkspaceProp)
      : orpc.workspace.getWorkspace().then((ws) => ws?.id || "");

    resolveWorkspaceId
      .then(async (wsId) => {
        if (!mounted || !wsId) {
          if (mounted) setIsLoading(false);
          return;
        }
        setWorkspaceId(wsId);

        try {
          const list = await orpc.conversation.listConversations({ workspaceId: wsId });
          if (!mounted) return;

          if (list && list.length > 0) {
            const formatted: ConversationItem[] = list.map((conv) => {
              const visitorKey = conv.visitorId || conv.id;
              const lastMeta = asMetadata(conv.lastMessage?.metadata);
              const visitor = parseVisitorMetadata(
                conv.id,
                visitorKey,
                lastMeta,
                conv.createdAt
              );
              const mappedSender = conv.lastMessage
                ? mapBackendSender(conv.lastMessage.sender, visitor.name)
                : null;

              return {
                id: conv.id,
                status: mapBackendStatus(conv.status),
                lastMessageSnippet: conv.lastMessage?.text || "Conversation started",
                lastMessageAt: conv.lastMessage?.createdAt || conv.updatedAt,
                startedAt: conv.createdAt,
                relativeTime: formatRelativeTime(conv.updatedAt),
                unreadCount: undefined,
                visitor,
                messages:
                  conv.lastMessage && mappedSender
                    ? [
                        {
                          id: conv.lastMessage.id,
                          conversationId: conv.id,
                          sender: mappedSender.sender,
                          senderName: mappedSender.senderName,
                          text: conv.lastMessage.text,
                          createdAt: formatRelativeTime(conv.lastMessage.createdAt),
                          status: "sent",
                          metadata: lastMeta,
                        },
                      ]
                    : [],
              };
            });
            setConversations(formatted);
          } else {
            setConversations([]);
          }
        } catch (err) {
          console.error("Failed to load conversations from Postgres:", err);
          if (mounted) setConversations([]);
        } finally {
          if (mounted) setIsLoading(false);
        }
      })
      .catch((err) => {
        console.error("Failed to resolve workspace ID in LiveInbox:", err);
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [effectiveWorkspaceProp]);

  const triggerWaitingPulse = useCallback((conversationId: string) => {
    if (pulseTimersRef.current[conversationId]) {
      clearTimeout(pulseTimersRef.current[conversationId]);
    }
    setPulsingIds((prev) => ({ ...prev, [conversationId]: true }));
    pulseTimersRef.current[conversationId] = setTimeout(() => {
      setPulsingIds((prev) => {
        if (!prev[conversationId]) return prev;
        const next = { ...prev };
        delete next[conversationId];
        return next;
      });
      delete pulseTimersRef.current[conversationId];
    }, 1300);
  }, []);

  // Notify parent when waiting count changes
  useEffect(() => {
    if (isLoading) return;
    const waitingCount = conversations.filter((c) => c.status === "WAITING_HUMAN").length;
    if (lastReportedWaitingRef.current !== waitingCount) {
      lastReportedWaitingRef.current = waitingCount;
      onWaitingCountChangeRef.current?.(waitingCount);
    }
  }, [conversations, isLoading]);

  const clearVisitorTyping = useCallback((conversationId: string) => {
    if (visitorTypingTimersRef.current[conversationId]) {
      clearTimeout(visitorTypingTimersRef.current[conversationId]);
      delete visitorTypingTimersRef.current[conversationId];
    }
    setVisitorTypingByConv((prev) => {
      if (!prev[conversationId]) return prev;
      const next = { ...prev };
      delete next[conversationId];
      return next;
    });
  }, []);

  // Handle inbox_${workspaceId} events
  const handleInboxEvent = useCallback(
    (data: InboxEvent) => {
      if (data.type === "conversation:updated" && data.payload?.conversationId) {
        const { conversationId, visitorId, status, lastMessage } = data.payload;
        const mappedStatus = mapBackendStatus(status);
        const existing = conversationsRef.current.find((c) => c.id === conversationId);

        if (lastMessage?.sender === "visitor") {
          clearVisitorTyping(conversationId);
        }

        if (mappedStatus === "WAITING_HUMAN" && (!existing || existing.status !== "WAITING_HUMAN")) {
          triggerWaitingPulse(conversationId);
        }

        setConversations((prev) => {
          const found = prev.find((c) => c.id === conversationId);
          if (found) {
            const msgMeta = asMetadata(lastMessage?.metadata);
            const mappedMsg = lastMessage
              ? mapBackendSender(lastMessage.sender, found.visitor.name)
              : null;

            const updatedConv = (() => {
              let nextMessages = found.messages;
              if (
                lastMessage &&
                mappedMsg &&
                found.id === selectedIdRef.current &&
                !found.messages.some((m) => m.id === lastMessage.id)
              ) {
                const newMessage: ConversationMessage = {
                  id: lastMessage.id,
                  conversationId,
                  sender: mappedMsg.sender,
                  senderName: mappedMsg.senderName,
                  text: lastMessage.text,
                  createdAt: formatClockTime(lastMessage.createdAt),
                  status: "sent",
                  metadata: msgMeta,
                };
                if (mappedMsg.sender === "operator") {
                  const pendingIdx = found.messages.findIndex(
                    (m) => m.status === "pending" && m.text === lastMessage.text
                  );
                  nextMessages =
                    pendingIdx !== -1
                      ? found.messages.map((m, idx) => (idx === pendingIdx ? newMessage : m))
                      : [...found.messages, newMessage];
                } else if (mappedMsg.sender === "ai") {
                  const streamIdx = found.messages.findIndex(
                    (m) => m.streaming || m.id.startsWith("ai_msg_")
                  );
                  nextMessages =
                    streamIdx !== -1
                      ? found.messages.map((m, idx) => (idx === streamIdx ? newMessage : m))
                      : [...found.messages, newMessage];
                } else {
                  nextMessages = [...found.messages, newMessage];
                }
              }

              return {
                ...found,
                status: status ? mappedStatus : found.status,
                lastMessageSnippet: lastMessage?.text || found.lastMessageSnippet,
                lastMessageAt: lastMessage?.createdAt || new Date().toISOString(),
                relativeTime: "Just now",
                unreadCount: found.id === selectedIdRef.current ? undefined : (found.unreadCount || 0) + 1,
                messages: nextMessages,
              };
            })();

            if (lastMessage) {
              return [updatedConv, ...prev.filter((c) => c.id !== conversationId)];
            }
            return prev.map((c) => (c.id === conversationId ? updatedConv : c));
          }

          const msgMeta = asMetadata(lastMessage?.metadata);
          const nowIso = new Date().toISOString();
          const visitor = parseVisitorMetadata(
            conversationId,
            visitorId || conversationId,
            msgMeta,
            nowIso
          );
          const mappedSender = lastMessage
            ? mapBackendSender(lastMessage.sender, visitor.name)
            : null;

          const newConv: ConversationItem = {
            id: conversationId,
            status: mappedStatus,
            lastMessageSnippet: lastMessage?.text || "New conversation started",
            lastMessageAt: lastMessage?.createdAt || nowIso,
            startedAt: nowIso,
            relativeTime: "Just now",
            unreadCount: 1,
            visitor,
            messages:
              lastMessage && mappedSender
                ? [
                    {
                      id: lastMessage.id,
                      conversationId,
                      sender: mappedSender.sender,
                      senderName: mappedSender.senderName,
                      text: lastMessage.text,
                      createdAt: "Just now",
                      status: "sent",
                      metadata: msgMeta,
                    },
                  ]
                : [],
          };
          return [newConv, ...prev];
        });
      } else if (data.type === "conversation:status_changed" && data.payload?.conversationId) {
        const { conversationId, status } = data.payload;
        const mappedStatus = mapBackendStatus(status);
        const existing = conversationsRef.current.find((c) => c.id === conversationId);
        if (mappedStatus === "WAITING_HUMAN" && existing && existing.status !== "WAITING_HUMAN") {
          triggerWaitingPulse(conversationId);
        }
        setConversations((prev) =>
          prev.map((c) => (c.id === conversationId ? { ...c, status: mappedStatus } : c))
        );
      }
    },
    [clearVisitorTyping, triggerWaitingPulse]
  );

  const forwardDashboardInboxEvent = useCallback(
    (ev: InboxSocketEvent) => {
      const payload = ev.payload;
      const lm = payload?.lastMessage;
      const validLastMessage: RawMessagePayload | undefined =
        lm &&
        typeof lm.id === "string" &&
        typeof lm.sender === "string" &&
        typeof lm.text === "string"
          ? {
              id: lm.id,
              conversationId:
                typeof lm.conversationId === "string" ? lm.conversationId : undefined,
              sender: lm.sender,
              text: lm.text,
              createdAt: typeof lm.createdAt === "string" ? lm.createdAt : undefined,
              metadata: lm.metadata,
            }
          : undefined;

      handleInboxEvent({
        type: ev.type,
        payload: payload
          ? {
              conversationId:
                typeof payload.conversationId === "string"
                  ? payload.conversationId
                  : undefined,
              visitorId:
                typeof payload.visitorId === "string" ? payload.visitorId : undefined,
              status: typeof payload.status === "string" ? payload.status : undefined,
              lastMessage: validLastMessage,
            }
          : undefined,
      });
    },
    [handleInboxEvent]
  );

  // Reuse DashboardProvider's single shared inbox_${workspaceId} socket when available
  useEffect(() => {
    if (!hasDashboardSocket || !subscribeInboxEvent) return;
    return subscribeInboxEvent(forwardDashboardInboxEvent);
  }, [hasDashboardSocket, subscribeInboxEvent, forwardDashboardInboxEvent]);

  // Handle active room_${workspaceId}_${conversationId} events (streaming, messages, status, typing)
  const handleChatEvent = useCallback(
    (activeConvId: string, data: ChatRoomEvent) => {
      const payload = data.payload;
      if (!payload) return;

      const targetConvId = payload.conversationId || activeConvId;
      if (targetConvId !== activeConvId) return;

      if (data.type === "stream:start" && payload.messageId) {
        const messageId = payload.messageId;
        if (completedStreamIdsRef.current.has(messageId)) return;
        streamStateRef.current.set(messageId, {
          lastSeq: -1,
          pendingChunks: new Map(),
          text: "",
        });

        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== activeConvId) return c;
            if (c.messages.some((m) => m.id === messageId)) return c;
            return {
              ...c,
              messages: [
                ...c.messages,
                {
                  id: messageId,
                  conversationId: activeConvId,
                  sender: "ai",
                  senderName: "Heyo AI Agent",
                  text: "",
                  createdAt: "Just now",
                  streaming: true,
                },
              ],
            };
          })
        );
      } else if (data.type === "stream:chunk" && payload.messageId && typeof payload.chunk === "string") {
        const { messageId, chunk, seq } = payload;
        if (completedStreamIdsRef.current.has(messageId)) return;
        const nextText = applySequencedChunk(streamStateRef.current, messageId, chunk, seq);
        if (nextText === null) return;
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== activeConvId) return c;
            const exists = c.messages.some((m) => m.id === messageId);
            if (!exists) {
              return {
                ...c,
                messages: [
                  ...c.messages,
                  {
                    id: messageId,
                    conversationId: activeConvId,
                    sender: "ai",
                    senderName: "Heyo AI Agent",
                    text: nextText,
                    createdAt: "Just now",
                    streaming: true,
                  },
                ],
              };
            }
            return {
              ...c,
              messages: c.messages.map((m) =>
                m.id === messageId ? { ...m, text: nextText, streaming: true } : m
              ),
            };
          })
        );
      } else if (data.type === "stream:end" && payload.messageId) {
        const { messageId, fullText, persistedMessageId } = payload;
        streamStateRef.current.delete(messageId);
        completedStreamIdsRef.current.add(messageId);
        if (completedStreamIdsRef.current.size > 200) {
          const oldest = completedStreamIdsRef.current.values().next().value;
          if (oldest) completedStreamIdsRef.current.delete(oldest);
        }

        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== activeConvId) return c;
            const alreadyHasPersisted = Boolean(
              persistedMessageId &&
                persistedMessageId !== messageId &&
                c.messages.some((m) => m.id === persistedMessageId)
            );

            let updatedMessages: ConversationMessage[];
            if (alreadyHasPersisted) {
              updatedMessages = c.messages
                .filter((m) => m.id !== messageId)
                .map((m) =>
                  m.id === persistedMessageId
                    ? {
                        ...m,
                        text: fullText !== undefined ? fullText : m.text,
                        streaming: false,
                      }
                    : m
                );
            } else {
              updatedMessages = c.messages.map((m) =>
                m.id === messageId
                  ? {
                      ...m,
                      id: persistedMessageId || messageId,
                      text: fullText !== undefined ? fullText : m.text,
                      streaming: false,
                    }
                  : m
              );
            }

            return {
              ...c,
              lastMessageSnippet: fullText || c.lastMessageSnippet,
              relativeTime: "Just now",
              messages: updatedMessages,
            };
          })
        );
      } else if (data.type === "message" && payload.id && typeof payload.text === "string") {
        const msgId = payload.id;
        const msgText = payload.text;
        const rawSender = payload.sender || "visitor";
        const msgMeta = asMetadata(payload.metadata);
        const msgTime = formatClockTime(payload.createdAt);

        if (rawSender === "visitor") {
          clearVisitorTyping(activeConvId);
        }

        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== activeConvId) return c;
            const mapped = mapBackendSender(rawSender, c.visitor.name);

            if (c.messages.some((m) => m.id === msgId)) {
              return {
                ...c,
                lastMessageSnippet: msgText,
                relativeTime: "Just now",
                messages: c.messages.map((m) =>
                  m.id === msgId
                    ? {
                        ...m,
                        text: msgText,
                        status: "sent",
                        streaming: false,
                        metadata: msgMeta ?? m.metadata,
                      }
                    : m
                ),
              };
            }

            const newMsg: ConversationMessage = {
              id: msgId,
              conversationId: activeConvId,
              sender: mapped.sender,
              senderName: mapped.senderName,
              text: msgText,
              createdAt: msgTime,
              status: "sent",
              streaming: false,
              metadata: msgMeta,
            };

            if (mapped.sender === "operator") {
              const pendingIdx = c.messages.findIndex(
                (m) => m.status === "pending" && m.text === msgText
              );
              if (pendingIdx !== -1) {
                return {
                  ...c,
                  lastMessageSnippet: msgText,
                  relativeTime: "Just now",
                  messages: c.messages.map((m, idx) => (idx === pendingIdx ? newMsg : m)),
                };
              }
            }

            if (mapped.sender === "ai") {
              const streamIdx = c.messages.findIndex(
                (m) => m.streaming || m.id.startsWith("ai_msg_")
              );
              if (streamIdx !== -1) {
                return {
                  ...c,
                  lastMessageSnippet: msgText,
                  relativeTime: "Just now",
                  messages: c.messages.map((m, idx) => (idx === streamIdx ? newMsg : m)),
                };
              }
            }

            return {
              ...c,
              lastMessageSnippet: msgText,
              relativeTime: "Just now",
              messages: [...c.messages, newMsg],
            };
          })
        );
      } else if (data.type === "status:changed" && payload.status) {
        const mappedStatus = mapBackendStatus(payload.status);
        const existing = conversationsRef.current.find((c) => c.id === activeConvId);
        if (mappedStatus === "WAITING_HUMAN" && existing && existing.status !== "WAITING_HUMAN") {
          triggerWaitingPulse(activeConvId);
        }
        setConversations((prev) =>
          prev.map((c) => (c.id === activeConvId ? { ...c, status: mappedStatus } : c))
        );
      } else if (data.type === "typing") {
        if (payload.sender === "visitor" || !payload.sender) {
          if (visitorTypingTimersRef.current[activeConvId]) {
            clearTimeout(visitorTypingTimersRef.current[activeConvId]);
          }
          setVisitorTypingByConv((prev) =>
            prev[activeConvId] ? prev : { ...prev, [activeConvId]: true }
          );
          visitorTypingTimersRef.current[activeConvId] = setTimeout(() => {
            clearVisitorTyping(activeConvId);
          }, 3000);
        }
      }
    },
    [clearVisitorTyping, triggerWaitingPulse]
  );

  // Throttled outgoing operator typing indicator (at most once per 1200ms)
  const handleOperatorTyping = useCallback(() => {
    const socket = chatSocketRef.current;
    if (!socket || !selectedIdRef.current) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current < TYPING_THROTTLE_MS) return;
    lastTypingSentRef.current = now;
    try {
      socket.send(
        JSON.stringify({
          type: "typing",
          payload: { sender: "operator" },
        })
      );
    } catch {
      // ignore send error
    }
  }, []);

  const filteredConversations = useMemo(() => {
    return conversations.filter((item) => {
      if (activeFilter === "all" && item.status === "CLOSED") return false;
      if (activeFilter === "waiting" && item.status !== "WAITING_HUMAN") return false;
      if (activeFilter === "ai" && item.status !== "AI_ANSWERING") return false;
      if (activeFilter === "you" && item.status !== "HUMAN_ACTIVE") return false;
      if (activeFilter === "closed" && item.status !== "CLOSED") return false;

      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesName = item.visitor.name.toLowerCase().includes(query);
        const matchesSnippet = item.lastMessageSnippet.toLowerCase().includes(query);
        const matchesPage = item.visitor.currentPage.toLowerCase().includes(query);
        const matchesLocation = item.visitor.location.toLowerCase().includes(query);
        return matchesName || matchesSnippet || matchesPage || matchesLocation;
      }

      return true;
    });
  }, [conversations, activeFilter, searchQuery]);

  const counts = useMemo(() => {
    return {
      all: conversations.filter((c) => c.status !== "CLOSED").length,
      waiting: conversations.filter((c) => c.status === "WAITING_HUMAN").length,
      ai: conversations.filter((c) => c.status === "AI_ANSWERING").length,
      you: conversations.filter((c) => c.status === "HUMAN_ACTIVE").length,
      closed: conversations.filter((c) => c.status === "CLOSED").length,
    };
  }, [conversations]);

  const conversationMap = useMemo(() => {
    return new Map(conversations.map((c) => [c.id, c]));
  }, [conversations]);

  const selectedConversation = useMemo(() => {
    return selectedId ? conversationMap.get(selectedId) || null : null;
  }, [conversationMap, selectedId]);

  const handleSelectConversation = useCallback(
    async (id: string) => {
      setSelectedId(id);
      lastTypingSentRef.current = 0;
      if (!isDesktop) {
        setShowInspector(false);
      }

      setConversations((prev) =>
        prev.map((c) => (c.id === id && c.unreadCount ? { ...c, unreadCount: undefined } : c))
      );

      if (!workspaceId) return;

      try {
        const fullConv = await orpc.conversation.getConversation({
          workspaceId,
          conversationId: id,
        });

        if (fullConv && fullConv.messages) {
          setConversations((prev) =>
            prev.map((c) => {
              if (c.id !== id) return c;
              const failedOrPending = c.messages.filter(
                (m) => m.status === "pending" || m.status === "failed"
              );
              const fetchedMessages: ConversationMessage[] = fullConv.messages.map((m) => {
                const mapped = mapBackendSender(m.sender, c.visitor.name);
                return {
                  id: m.id,
                  conversationId: id,
                  sender: mapped.sender,
                  senderName: mapped.senderName,
                  text: m.text,
                  createdAt: formatClockTime(m.createdAt),
                  status: "sent",
                  metadata: asMetadata(m.metadata),
                };
              });

              return {
                ...c,
                status: mapBackendStatus(fullConv.status),
                messages: [...fetchedMessages, ...failedOrPending],
              };
            })
          );
        }
      } catch (err) {
        console.error("Failed to fetch full conversation messages:", err);
      }
    },
    [workspaceId, isDesktop]
  );

  const persistOperatorMessage = useCallback(
    async (conversationId: string, tempId: string, text: string) => {
      try {
        const saved = await orpc.conversation.sendMessage({
          workspaceId,
          conversationId,
          sender: "operator",
          text,
        });

        dispatchStatusEvent(conversationId, "OPERATOR_ANSWERED");

        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== conversationId) return c;
            const alreadySaved = c.messages.some((m) => m.id === saved.id);
            const savedMsg: ConversationMessage = {
              id: saved.id,
              conversationId,
              sender: "operator",
              senderName: "Operator (You)",
              text: saved.text,
              createdAt: formatClockTime(saved.createdAt),
              status: "sent",
              metadata: asMetadata(saved.metadata),
            };

            const nextMessages = alreadySaved
              ? c.messages
                  .filter((m) => m.id !== tempId)
                  .map((m) => (m.id === saved.id ? savedMsg : m))
              : c.messages.map((m) => (m.id === tempId ? savedMsg : m));

            return {
              ...c,
              status: "HUMAN_ACTIVE",
              lastMessageSnippet: saved.text,
              relativeTime: "Just now",
              messages: nextMessages,
            };
          })
        );
      } catch (err) {
        console.error("Failed to persist operator message to Postgres:", err);
        toast.error("Failed to send reply. Please retry.");
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== conversationId) return c;
            return {
              ...c,
              messages: c.messages.map((m) =>
                m.id === tempId
                  ? { ...m, status: "failed", createdAt: "Failed to send" }
                  : m
              ),
            };
          })
        );
      }
    },
    [workspaceId]
  );

  const handleSendMessage = useCallback(
    (conversationId: string, text: string) => {
      lastTypingSentRef.current = 0;
      const tempId = `pending_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== conversationId) return c;
          return {
            ...c,
            lastMessageSnippet: text,
            relativeTime: "Just now",
            messages: [
              ...c.messages,
              {
                id: tempId,
                conversationId,
                sender: "operator",
                senderName: "Operator (You)",
                text,
                createdAt: "Sending...",
                status: "pending",
              },
            ],
          };
        })
      );

      void persistOperatorMessage(conversationId, tempId, text);
    },
    [persistOperatorMessage]
  );

  const handleRetryMessage = useCallback(
    (conversationId: string, failedMessageId: string) => {
      const conv = conversationsRef.current.find((c) => c.id === conversationId);
      const failedMsg = conv?.messages.find((m) => m.id === failedMessageId);
      if (!failedMsg) return;

      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== conversationId) return c;
          return {
            ...c,
            messages: c.messages.map((m) =>
              m.id === failedMessageId
                ? { ...m, status: "pending", createdAt: "Sending..." }
                : m
            ),
          };
        })
      );

      void persistOperatorMessage(conversationId, failedMessageId, failedMsg.text);
    },
    [persistOperatorMessage]
  );

  const runOptimisticStatusChange = useCallback(
    async ({
      conversationId,
      nextStatus,
      backendStatus,
      systemText,
      errorMessage,
    }: {
      conversationId: string;
      nextStatus: ConversationStatus;
      backendStatus: "AI_ANSWERING" | "WAITING_HUMAN" | "OPERATOR_ANSWERED" | "RESOLVED";
      systemText: string;
      errorMessage: string;
    }) => {
      const currentConv = conversationsRef.current.find((c) => c.id === conversationId);
      if (!currentConv) return;

      const prevStatus = currentConv.status;
      const sysId = `sys_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== conversationId) return c;
          return {
            ...c,
            status: nextStatus,
            messages: [
              ...c.messages,
              {
                id: sysId,
                conversationId,
                sender: "system",
                senderName: "System",
                text: systemText,
                createdAt: "Just now",
              },
            ],
          };
        })
      );

      try {
        await orpc.conversation.updateStatus({
          workspaceId,
          conversationId,
          status: backendStatus,
        });
        dispatchStatusEvent(conversationId, backendStatus);
      } catch (err) {
        console.error(errorMessage, err);
        toast.error(errorMessage);
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== conversationId) return c;
            return {
              ...c,
              status: prevStatus,
              messages: c.messages.filter((m) => m.id !== sysId),
            };
          })
        );
      }
    },
    [workspaceId]
  );

  const handleTakeOver = useCallback(
    async (conversationId: string) => {
      await runOptimisticStatusChange({
        conversationId,
        nextStatus: "HUMAN_ACTIVE",
        backendStatus: "OPERATOR_ANSWERED",
        systemText: "Operator took over this conversation from the AI Agent.",
        errorMessage: "Failed to take over conversation. Status restored.",
      });
    },
    [runOptimisticStatusChange]
  );

  const handleResolve = useCallback(
    async (conversationId: string) => {
      await runOptimisticStatusChange({
        conversationId,
        nextStatus: "CLOSED",
        backendStatus: "RESOLVED",
        systemText: "Conversation marked as resolved.",
        errorMessage: "Failed to resolve conversation. Status restored.",
      });
    },
    [runOptimisticStatusChange]
  );

  const handleReopen = useCallback(
    async (conversationId: string) => {
      await runOptimisticStatusChange({
        conversationId,
        nextStatus: "HUMAN_ACTIVE",
        backendStatus: "OPERATOR_ANSWERED",
        systemText: "Conversation reopened by operator.",
        errorMessage: "Failed to reopen conversation. Status restored.",
      });
    },
    [runOptimisticStatusChange]
  );

  const handleToggleAgent = useCallback(
    async (conversationId: string, enabled: boolean) => {
      const nextStatus: ConversationStatus = enabled ? "AI_ANSWERING" : "WAITING_HUMAN";
      const backendStatus = enabled ? "AI_ANSWERING" : "WAITING_HUMAN";
      await runOptimisticStatusChange({
        conversationId,
        nextStatus,
        backendStatus,
        systemText: enabled
          ? "AI Agent resumed for this conversation."
          : "AI Agent paused by operator. Conversation marked as Waiting for human.",
        errorMessage: "Failed to update AI Agent status. State restored.",
      });
    },
    [runOptimisticStatusChange]
  );

  const handleResolveDirectly = useCallback(
    (conversationId: string, e?: React.MouseEvent) => {
      e?.stopPropagation();
      void handleResolve(conversationId);
    },
    [handleResolve]
  );

  const handleCloseThread = useCallback(() => {
    setSelectedId(null);
    if (!isDesktop) {
      setShowInspector(false);
    }
  }, [isDesktop]);

  const handleToggleInspector = useCallback(() => {
    setShowInspector((prev) => !prev);
  }, []);

  const isSelectedVisitorTyping = selectedConversation
    ? Boolean(visitorTypingByConv[selectedConversation.id])
    : false;

  const isMobileInspectorOpen =
    !isDesktop && showInspector && Boolean(selectedConversation);

  // Move focus into mobile VisitorInspector drawer when opened and restore to toggle button on close
  useEffect(() => {
    const wasOpen = prevMobileInspectorOpenRef.current;
    prevMobileInspectorOpenRef.current = isMobileInspectorOpen;

    if (isMobileInspectorOpen) {
      const raf = requestAnimationFrame(() => {
        const closeBtn =
          mobileInspectorDrawerRef.current?.querySelector<HTMLButtonElement>(
            'button[aria-label="Close Details panel"]'
          );
        if (closeBtn) {
          closeBtn.focus();
        } else {
          mobileInspectorDrawerRef.current?.focus();
        }
      });
      return () => cancelAnimationFrame(raf);
    }

    if (wasOpen && !isDesktop && selectedIdRef.current) {
      const raf = requestAnimationFrame(() => {
        const toggleBtn =
          mobileThreadWrapperRef.current?.querySelector<HTMLButtonElement>(
            'button[aria-label="Toggle visitor details panel"]'
          );
        toggleBtn?.focus();
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [isMobileInspectorOpen, isDesktop]);

  const conversationListNode = (
    <ConversationList
      conversations={filteredConversations}
      selectedId={selectedId}
      onSelect={handleSelectConversation}
      onResolveDirectly={handleResolveDirectly}
      activeFilter={activeFilter}
      onFilterChange={setActiveFilter}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      counts={counts}
      isLoading={isLoading}
      pulsingIds={pulsingIds}
    />
  );

  const activeThreadNode = (
    <ActiveThread
      conversation={selectedConversation}
      workspaceId={workspaceId}
      onSendMessage={handleSendMessage}
      onRetryMessage={handleRetryMessage}
      onTakeOver={handleTakeOver}
      onResolve={handleResolve}
      onReopen={handleReopen}
      onCloseThread={handleCloseThread}
      showInspector={showInspector}
      onToggleInspector={handleToggleInspector}
      isVisitorTyping={isSelectedVisitorTyping}
      onOperatorTyping={handleOperatorTyping}
      onToggleAgent={handleToggleAgent}
    />
  );

  return (
    <TooltipProvider delayDuration={250} skipDelayDuration={200}>
      {/* Conditional socket bridges — zero dummy sockets; reuse DashboardProvider socket when mounted inside it */}
      {!hasDashboardSocket && workspaceId && (
        <InboxSocketBridge
          key={workspaceId}
          workspaceId={workspaceId}
          onEvent={forwardDashboardInboxEvent}
        />
      )}
      {workspaceId && selectedId && (
        <ChatRoomSocketBridge
          key={`${workspaceId}_${selectedId}`}
          workspaceId={workspaceId}
          conversationId={selectedId}
          onEvent={handleChatEvent}
          socketRef={chatSocketRef}
        />
      )}

      <div className="h-full w-full flex overflow-hidden bg-background relative">
        {isDesktop ? (
          <ResizablePanelGroup orientation="horizontal" className="h-full w-full">
            <ResizablePanel defaultSize="28%" minSize="20%" maxSize="40%">
              {conversationListNode}
            </ResizablePanel>

            <ResizableHandle withHandle />

            <ResizablePanel defaultSize={showInspector ? "47%" : "72%"} minSize="35%">
              {activeThreadNode}
            </ResizablePanel>

            {showInspector && selectedConversation && (
              <>
                <ResizableHandle withHandle />
                <ResizablePanel defaultSize="25%" minSize="20%" maxSize="40%">
                  <VisitorInspector
                    conversation={selectedConversation}
                    onClose={() => setShowInspector(false)}
                  />
                </ResizablePanel>
              </>
            )}
          </ResizablePanelGroup>
        ) : (
          <div className="relative h-full w-full flex overflow-hidden">
            {!selectedConversation ? (
              <div className="h-full w-full">{conversationListNode}</div>
            ) : (
              <div
                ref={mobileThreadWrapperRef}
                inert={isMobileInspectorOpen}
                className="h-full w-full flex"
              >
                {activeThreadNode}
              </div>
            )}

            {/* Mobile (<1024px) Slide-over Visitor Inspector Drawer */}
            {selectedConversation && (
              <div
                aria-hidden={!showInspector}
                inert={!showInspector}
                className={cn(
                  "absolute inset-0 z-30 flex justify-end transition-opacity duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
                  showInspector
                    ? "opacity-100 pointer-events-auto"
                    : "opacity-0 pointer-events-none"
                )}
              >
                <div
                  onClick={() => setShowInspector(false)}
                  className="absolute inset-0 bg-black/50 backdrop-blur-[1px]"
                />
                <div
                  ref={mobileInspectorDrawerRef}
                  tabIndex={-1}
                  role="dialog"
                  aria-modal={showInspector ? true : undefined}
                  aria-label="Visitor details"
                  className={cn(
                    "relative z-10 h-full w-[min(320px,88vw)] bg-background shadow-2xl transition-transform duration-240 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none focus:outline-none",
                    showInspector ? "translate-x-0" : "translate-x-full"
                  )}
                >
                  <VisitorInspector
                    conversation={selectedConversation}
                    onClose={() => setShowInspector(false)}
                    isDrawer
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
