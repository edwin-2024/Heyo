"use client";

import React, { useEffect, useState, useRef, useMemo, useCallback } from "react";
import usePartySocket from "partysocket/react";
import type PartySocket from "partysocket";
import {
  MessageCircle,
  X,
  Send,
  Sparkles,
  Bot,
  CheckCircle2,
  RefreshCw,
  User,
  ArrowDown,
} from "lucide-react";
import { orpc } from "@/lib/orpc";

const PARTYKIT_HOST = process.env.NEXT_PUBLIC_PARTYKIT_HOST || "127.0.0.1:1999";
const TYPING_THROTTLE_MS = 1200;

interface MessageItem {
  id: string;
  sender: "visitor" | "bot" | "operator" | "system";
  text: string;
  createdAt: string;
}

interface EmbedSettings {
  primaryColor: string;
  brandTitle: string;
  botDisplayName: string;
  botAvatarType: string;
  customAvatarUrl?: string;
  welcomeMessage: string;
  themeMode: string;
  position?: string;
  allowHumanEscalation?: boolean;
  suggestedQuestions?: string;
}

interface SettingsUpdateEvent {
  type?: string;
  payload?: {
    settings?: Partial<EmbedSettings>;
  } & Partial<EmbedSettings>;
}

interface RoomSocketEvent {
  type?: string;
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
    status?: string;
  };
}

function parseSafeOrigin(raw?: string | null): string {
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
  } catch {
    // ignore invalid origin
  }
  return "";
}

/**
 * Conditional socket bridge for live widget settings updates (`settings_${workspaceId}`).
 */
function EmbedSettingsSocket({
  workspaceId,
  onSettingsUpdated,
}: {
  workspaceId: string;
  onSettingsUpdated: (next: Partial<EmbedSettings>) => void;
}) {
  const onUpdateRef = useRef(onSettingsUpdated);
  onUpdateRef.current = onSettingsUpdated;

  usePartySocket({
    host: PARTYKIT_HOST,
    room: `settings_${workspaceId}`,
    onMessage(event) {
      try {
        const data = JSON.parse(event.data) as SettingsUpdateEvent;
        if (data.type === "settings:updated" && data.payload) {
          const next = data.payload.settings ?? data.payload;
          if (next && typeof next === "object") {
            onUpdateRef.current(next);
          }
        }
      } catch {
        // ignore parse error
      }
    },
  });

  return null;
}

/**
 * Conditional socket bridge for chat room (`room_${workspaceId}_${conversationId}`).
 * Deferred until the visitor opens the widget or has an active conversation flagged in localStorage.
 */
function EmbedChatRoomSocket({
  workspaceId,
  conversationId,
  onEvent,
  socketRef,
}: {
  workspaceId: string;
  conversationId: string;
  onEvent: (event: RoomSocketEvent) => void;
  socketRef: React.MutableRefObject<PartySocket | null>;
}) {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const socket = usePartySocket({
    host: PARTYKIT_HOST,
    room: `room_${workspaceId}_${conversationId}`,
    onMessage(event) {
      try {
        const data = JSON.parse(event.data) as RoomSocketEvent;
        onEventRef.current(data);
      } catch {
        // ignore parse error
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

export function EmbedClient({
  workspaceId,
  visitorToken,
  position,
  verifiedOrigin = "",
  settings,
}: {
  workspaceId: string;
  visitorToken: string;
  position: string;
  verifiedOrigin?: string;
  settings: EmbedSettings;
}) {
  const [currentSettings, setCurrentSettings] = useState<EmbedSettings>(settings);
  const [currentPosition, setCurrentPosition] = useState(position === "left" ? "left" : "right");
  const [expanded, setExpanded] = useState(false);
  const [isPanelVisible, setIsPanelVisible] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [hasActivatedChat, setHasActivatedChat] = useState(false);
  const [systemPrefersDark, setSystemPrefersDark] = useState(false);

  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [awaitingReply, setAwaitingReply] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [conversationStatus, setConversationStatus] = useState<string>("AI_ANSWERING");
  const [isEscalating, setIsEscalating] = useState(false);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const launcherButtonRef = useRef<HTMLButtonElement>(null);
  const messageInputRef = useRef<HTMLInputElement>(null);
  const isNearBottomRef = useRef(true);
  const forceSmoothScrollRef = useRef(false);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const awaitingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openRaf1Ref = useRef<number | null>(null);
  const openRaf2Ref = useRef<number | null>(null);
  const wasExpandedRef = useRef(false);
  const isSendingRef = useRef(false);
  const hasFetchedConvRef = useRef(false);
  const lastTypingSentRef = useRef(0);
  const chatSocketRef = useRef<PartySocket | null>(null);
  const parentOriginRef = useRef<string>(parseSafeOrigin(verifiedOrigin));
  const streamStateRef = useRef<
    Map<string, { lastSeq: number; pendingChunks: Map<number, string>; text: string }>
  >(new Map());
  const completedStreamIdsRef = useRef<Set<string>>(new Set());

  const conversationId = `conv_${workspaceId}_${visitorToken}`;
  const activeConvFlagKey = `heyo_has_conv_${workspaceId}_${visitorToken}`;

  const postToParent = useCallback((message: Record<string, unknown>) => {
    if (typeof window === "undefined") return;
    window.parent.postMessage(message, parentOriginRef.current || "*");
  }, []);

  // Sync settings prop updates
  useEffect(() => {
    setCurrentSettings(settings);
  }, [settings]);

  // SSR-safe OS color scheme listener
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemPrefersDark(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Check if visitor already started a conversation in localStorage (deferred loading otherwise)
  useEffect(() => {
    hasFetchedConvRef.current = false;
    try {
      if (localStorage.getItem(activeConvFlagKey) === "1") {
        setHasActivatedChat(true);
      }
    } catch {
      // ignore storage errors in sandboxed frames
    }
  }, [activeConvFlagKey]);

  const cancelOpenRafs = useCallback(() => {
    if (openRaf1Ref.current !== null) {
      cancelAnimationFrame(openRaf1Ref.current);
      openRaf1Ref.current = null;
    }
    if (openRaf2Ref.current !== null) {
      cancelAnimationFrame(openRaf2Ref.current);
      openRaf2Ref.current = null;
    }
  }, []);

  // Cleanup timers and animation frames on unmount
  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      if (awaitingTimerRef.current) clearTimeout(awaitingTimerRef.current);
      cancelOpenRafs();
    };
  }, [cancelOpenRafs]);

  // Host <-> Iframe postMessage handshake with scoped targetOrigin
  useEffect(() => {
    if (!parentOriginRef.current && typeof document !== "undefined" && document.referrer) {
      parentOriginRef.current = parseSafeOrigin(document.referrer);
    }

    postToParent({ type: "heyo:ready" });

    const handleMessage = (e: MessageEvent) => {
      if (typeof window !== "undefined" && e.source !== window.parent) return;
      if (parentOriginRef.current && e.origin !== parentOriginRef.current) return;
      if (e.data?.type === "heyo:init") {
        const verified = parseSafeOrigin(e.origin);
        if (!parentOriginRef.current && verified) {
          parentOriginRef.current = verified;
        }
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [postToParent]);

  const handleSettingsUpdated = useCallback(
    (next: Partial<EmbedSettings>) => {
      setCurrentSettings((prev) => ({
        ...prev,
        ...next,
      }));
      if (next.position === "left" || next.position === "right") {
        setCurrentPosition(next.position);
        postToParent({ type: "heyo:reposition", position: next.position });
      }
    },
    [postToParent]
  );

  // Deferred load of conversation history (zero DB queries on collapsed initial visits)
  useEffect(() => {
    if (!hasActivatedChat || hasFetchedConvRef.current) return;
    hasFetchedConvRef.current = true;

    let mounted = true;
    orpc.conversation
      .getConversation({ workspaceId, conversationId })
      .then((res) => {
        if (!mounted || !res) return;
        if (res.status) {
          setConversationStatus(res.status);
        }
        if (res.messages && res.messages.length > 0) {
          try {
            localStorage.setItem(activeConvFlagKey, "1");
          } catch {
            // ignore storage errors
          }
          setMessages(
            res.messages.map((m) => ({
              id: m.id,
              sender: m.sender as MessageItem["sender"],
              text: m.text,
              createdAt: m.createdAt,
            }))
          );
        }
      })
      .catch((err) => {
        console.error("Failed to load conversation:", err);
      });

    return () => {
      mounted = false;
    };
  }, [hasActivatedChat, workspaceId, conversationId, activeConvFlagKey]);

  const clearAwaitingReply = useCallback(() => {
    if (awaitingTimerRef.current) {
      clearTimeout(awaitingTimerRef.current);
      awaitingTimerRef.current = null;
    }
    setAwaitingReply(false);
  }, []);

  // Room socket event handler (stream:start/chunk/end with seq guard, message dedup, status, typing)
  const handleRoomEvent = useCallback(
    (data: RoomSocketEvent) => {
      const payload = data.payload;
      if (!payload) return;

      if (data.type === "message") {
        if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
        setPartnerTyping(false);
        setStreamingMessageId(null);

        const incomingSender = (payload.sender || "bot") as MessageItem["sender"];
        if (incomingSender !== "visitor") {
          clearAwaitingReply();
        }

        const newMsg: MessageItem = {
          id: payload.id || String(Date.now()),
          sender: incomingSender,
          text: payload.text || "",
          createdAt: payload.createdAt || new Date().toISOString(),
        };

        setMessages((prev) => {
          if (prev.some((m) => m.id === newMsg.id)) return prev;

          if (newMsg.sender === "visitor") {
            const optimisticIdx = prev.findIndex(
              (m) => m.id.startsWith("optimistic_") && m.text === newMsg.text
            );
            if (optimisticIdx !== -1) {
              return prev.map((m, idx) => (idx === optimisticIdx ? newMsg : m));
            }
          }

          if (newMsg.sender === "bot") {
            const streamIdx = prev.findIndex((m) => m.id.startsWith("ai_msg_"));
            if (streamIdx !== -1) {
              return prev.map((m, idx) => (idx === streamIdx ? newMsg : m));
            }
          }

          return [...prev, newMsg];
        });
      } else if (data.type === "status:changed" && payload.status) {
        setConversationStatus(payload.status);
        if (payload.status === "WAITING_HUMAN") {
          clearAwaitingReply();
        }
      } else if (data.type === "typing") {
        if (payload.sender === "operator" || payload.sender === "bot" || !payload.sender) {
          if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
          setPartnerTyping(true);
          typingTimerRef.current = setTimeout(() => {
            setPartnerTyping(false);
          }, 3000);
        }
      } else if (data.type === "stream:start" && payload.messageId) {
        const messageId = payload.messageId;
        if (completedStreamIdsRef.current.has(messageId)) return;
        if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
        setPartnerTyping(false);
        clearAwaitingReply();
        setStreamingMessageId(messageId);
        streamStateRef.current.set(messageId, {
          lastSeq: -1,
          pendingChunks: new Map(),
          text: "",
        });

        setMessages((prev) => {
          if (prev.some((m) => m.id === messageId)) return prev;
          return [
            ...prev.filter((m) => !m.id.startsWith("ai_msg_")),
            {
              id: messageId,
              sender: "bot",
              text: "",
              createdAt: new Date().toISOString(),
            },
          ];
        });
      } else if (data.type === "stream:chunk" && payload.messageId && typeof payload.chunk === "string") {
        const { messageId, chunk, seq } = payload;
        if (completedStreamIdsRef.current.has(messageId)) return;
        if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
        setPartnerTyping(false);
        clearAwaitingReply();
        setStreamingMessageId(messageId);

        let entry = streamStateRef.current.get(messageId);
        if (!entry) {
          entry = { lastSeq: -1, pendingChunks: new Map(), text: "" };
          streamStateRef.current.set(messageId, entry);
        }

        if (typeof seq === "number") {
          if (seq <= entry.lastSeq) return;
          entry.pendingChunks.set(seq, chunk);
          while (entry.pendingChunks.has(entry.lastSeq + 1)) {
            entry.lastSeq += 1;
            entry.text += entry.pendingChunks.get(entry.lastSeq) ?? "";
            entry.pendingChunks.delete(entry.lastSeq);
          }
        } else {
          entry.text += chunk;
        }

        const nextText = entry.text;
        setMessages((prev) => {
          const exists = prev.some((m) => m.id === messageId);
          if (!exists) {
            return [
              ...prev.filter((m) => !m.id.startsWith("ai_msg_")),
              {
                id: messageId,
                sender: "bot",
                text: nextText,
                createdAt: new Date().toISOString(),
              },
            ];
          }
          return prev.map((m) => (m.id === messageId ? { ...m, text: nextText } : m));
        });
      } else if (data.type === "stream:end" && payload.messageId) {
        const { messageId, fullText, persistedMessageId } = payload;
        streamStateRef.current.delete(messageId);
        completedStreamIdsRef.current.add(messageId);
        if (completedStreamIdsRef.current.size > 200) {
          const oldest = completedStreamIdsRef.current.values().next().value;
          if (oldest) completedStreamIdsRef.current.delete(oldest);
        }
        setStreamingMessageId(null);
        setPartnerTyping(false);
        clearAwaitingReply();

        setMessages((prev) => {
          const alreadyHasPersisted = Boolean(
            persistedMessageId &&
              persistedMessageId !== messageId &&
              prev.some((m) => m.id === persistedMessageId)
          );

          if (alreadyHasPersisted) {
            return prev
              .filter((m) => m.id !== messageId)
              .map((m) =>
                m.id === persistedMessageId
                  ? { ...m, text: fullText !== undefined ? fullText : m.text }
                  : m
              );
          }

          return prev.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  id: persistedMessageId || messageId,
                  text: fullText !== undefined ? fullText : m.text,
                }
              : m
          );
        });
      }
    },
    [clearAwaitingReply]
  );

  // Scroll pin management
  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 72;
    isNearBottomRef.current = nearBottom;
    setShowJumpToLatest(!nearBottom && el.scrollHeight > el.clientHeight + 48);
  }, []);

  const scrollToLatest = useCallback((smooth = true) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    isNearBottomRef.current = true;
    setShowJumpToLatest(false);
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth && !prefersReduced ? "smooth" : "auto",
    });
  }, []);

  useEffect(() => {
    if (!expanded) return;
    const el = scrollContainerRef.current;
    if (!el) return;

    if (forceSmoothScrollRef.current) {
      forceSmoothScrollRef.current = false;
      scrollToLatest(true);
      return;
    }

    if (isNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setShowJumpToLatest(false);
    } else if (!streamingMessageId) {
      setShowJumpToLatest(el.scrollHeight > el.clientHeight + 48);
    }
  }, [expanded, messages, partnerTyping, isSending, awaitingReply, streamingMessageId, scrollToLatest]);

  // Open & close choreography
  const openWidget = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    cancelOpenRafs();
    setHasActivatedChat(true);
    setIsClosing(false);
    setIsPanelVisible(false);
    setExpanded(true);
    isNearBottomRef.current = true;
    postToParent({ type: "heyo:resize", expanded: true });

    openRaf1Ref.current = requestAnimationFrame(() => {
      openRaf1Ref.current = null;
      openRaf2Ref.current = requestAnimationFrame(() => {
        openRaf2Ref.current = null;
        setIsPanelVisible(true);
        const el = scrollContainerRef.current;
        if (el) el.scrollTop = el.scrollHeight;
        messageInputRef.current?.focus({ preventScroll: true });
      });
    });
  }, [cancelOpenRafs, postToParent]);

  const closeWidget = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    cancelOpenRafs();
    setIsClosing(true);
    setIsPanelVisible(false);

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const exitDelay = prefersReduced ? 120 : 160;

    closeTimerRef.current = setTimeout(() => {
      setExpanded(false);
      setIsClosing(false);
      closeTimerRef.current = null;
      postToParent({ type: "heyo:resize", expanded: false });
    }, exitDelay);
  }, [cancelOpenRafs, postToParent]);

  // Restore focus to launcher button only when transitioning from expanded -> collapsed
  useEffect(() => {
    const wasExpanded = wasExpandedRef.current;
    wasExpandedRef.current = expanded;
    if (wasExpanded && !expanded) {
      const raf = requestAnimationFrame(() => {
        launcherButtonRef.current?.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [expanded]);

  // Allow Escape key to collapse the widget cleanly
  useEffect(() => {
    if (!expanded || isClosing) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeWidget();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [expanded, isClosing, closeWidget]);

  const handleStartNewConversation = () => {
    if (typeof window === "undefined") return;
    cancelOpenRafs();
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    try {
      localStorage.removeItem(activeConvFlagKey);
    } catch {
      // ignore storage errors
    }
    setExpanded(false);
    setIsClosing(false);
    setIsPanelVisible(false);
    postToParent({ type: "heyo:reset_session" });
  };

  const handleRequestHuman = async () => {
    if (isEscalating || conversationStatus !== "AI_ANSWERING") return;
    setHasActivatedChat(true);
    setIsEscalating(true);
    try {
      localStorage.setItem(activeConvFlagKey, "1");
    } catch {
      // ignore storage errors
    }

    try {
      await orpc.conversation.requestHumanEscalation({
        workspaceId,
        conversationId,
      });
      setConversationStatus("WAITING_HUMAN");
      clearAwaitingReply();
    } catch (err) {
      console.error("Failed to request human handoff:", err);
      setSendError("Unable to request a human operator right now. Please try again.");
    } finally {
      setIsEscalating(false);
    }
  };

  const emitVisitorTyping = useCallback(() => {
    const socket = chatSocketRef.current;
    if (!socket) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current < TYPING_THROTTLE_MS) return;
    lastTypingSentRef.current = now;
    try {
      socket.send(JSON.stringify({ type: "typing", payload: { sender: "visitor" } }));
    } catch {
      // ignore send error
    }
  }, []);

  const suggestedQuestions = useMemo(() => {
    try {
      if (!currentSettings.suggestedQuestions) return [];
      const parsed = JSON.parse(currentSettings.suggestedQuestions);
      if (Array.isArray(parsed)) return parsed.filter((q) => typeof q === "string" && q.trim());
    } catch {
      return (currentSettings.suggestedQuestions || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return [];
  }, [currentSettings.suggestedQuestions]);

  const handleSend = async (textToSend?: string) => {
    const raw = textToSend !== undefined ? textToSend : input;
    const trimmed = raw.trim();
    if (!trimmed || isSendingRef.current) return;

    const optimisticId = `optimistic_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const optimisticMsg: MessageItem = {
      id: optimisticId,
      sender: "visitor",
      text: trimmed,
      createdAt: new Date().toISOString(),
    };

    isSendingRef.current = true;
    lastTypingSentRef.current = 0;
    forceSmoothScrollRef.current = true;
    setHasActivatedChat(true);
    setSendError(null);
    if (textToSend === undefined) {
      setInput("");
    }
    setIsSending(true);

    const expectAiReply =
      conversationStatus === "AI_ANSWERING" || conversationStatus === "RESOLVED";
    if (expectAiReply) {
      setAwaitingReply(true);
      if (awaitingTimerRef.current) clearTimeout(awaitingTimerRef.current);
      awaitingTimerRef.current = setTimeout(() => {
        setAwaitingReply(false);
      }, 20000);
    }

    try {
      localStorage.setItem(activeConvFlagKey, "1");
    } catch {
      // ignore storage errors
    }

    setMessages((prev) => [...prev, optimisticMsg]);

    try {
      const originMeta =
        parentOriginRef.current ||
        (typeof document !== "undefined" ? parseSafeOrigin(document.referrer) : "") ||
        window.location.origin;

      const clientMetadata =
        typeof window !== "undefined"
          ? {
              origin: originMeta,
              userAgent: navigator.userAgent,
              language: navigator.language,
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            }
          : undefined;

      await orpc.conversation.sendMessage({
        workspaceId,
        conversationId,
        visitorToken,
        sender: "visitor",
        text: trimmed,
        metadata: clientMetadata,
      });

      if (conversationStatus === "RESOLVED") {
        setConversationStatus("AI_ANSWERING");
      }
    } catch (err) {
      console.error("Failed to send message via oRPC:", err);
      clearAwaitingReply();
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      // Do not overwrite if user started typing a new draft while request was in flight
      if (textToSend === undefined) {
        setInput((curr) => (curr.trim() === "" ? trimmed : curr));
      }
      setSendError("Failed to deliver message. Please check connection and try again.");
    } finally {
      isSendingRef.current = false;
      setIsSending(false);
    }
  };

  const renderAvatar = (size = "h-8 w-8") => {
    if (currentSettings.botAvatarType === "custom" && currentSettings.customAvatarUrl) {
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={currentSettings.customAvatarUrl}
          alt={currentSettings.botDisplayName}
          className={`${size} rounded-full object-cover border border-white/20 shrink-0`}
        />
      );
    }
    if (currentSettings.botAvatarType === "sparkle") {
      return (
        <div
          className={`${size} rounded-full bg-amber-500/20 text-amber-500 flex items-center justify-center font-bold shrink-0`}
        >
          <Sparkles className="h-4 w-4" />
        </div>
      );
    }
    if (currentSettings.botAvatarType === "bot") {
      return (
        <div
          className={`${size} rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center font-bold shrink-0`}
        >
          <Bot className="h-4 w-4" />
        </div>
      );
    }
    return (
      <div
        className={`${size} rounded-full shrink-0 shadow-sm relative overflow-hidden`}
        style={{
          background:
            "radial-gradient(circle at 35% 25%, #60a5fa 0%, #2563eb 45%, #1e3a8a 80%, #0f172a 100%)",
        }}
      >
        <div className="absolute top-0.5 left-1 w-3/5 h-2/5 rounded-full bg-gradient-to-b from-white/70 to-transparent" />
      </div>
    );
  };

  const resolvedTheme: "light" | "dark" =
    currentSettings.themeMode === "dark" ||
    (currentSettings.themeMode === "system" && systemPrefersDark)
      ? "dark"
      : "light";

  const iframeStyles = (
    <style>{`
      html, body {
        height: 100% !important;
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        background: transparent !important;
        background-color: transparent !important;
        overflow: hidden !important;
      }
      nextjs-portal, [data-nextjs-toast-wrapper], [data-nextjs-dev-overlay] {
        display: none !important;
      }
      [data-widget-theme="light"] {
        color-scheme: light;
        --background: #ffffff;
        --foreground: #09090b;
        --card: #ffffff;
        --card-foreground: #09090b;
        --muted: #f4f4f5;
        --muted-foreground: #52525b;
        --border: #e4e4e7;
        --input: #d4d4d8;
        --primary: #18181b;
        --primary-foreground: #fafafa;
        --heyo-amber: #b45309;
        --heyo-emerald: #047857;
        --heyo-danger: #dc2626;
      }
      [data-widget-theme="dark"] {
        color-scheme: dark;
        --background: #09090b;
        --foreground: #fafafa;
        --card: #121215;
        --card-foreground: #fafafa;
        --muted: #18181b;
        --muted-foreground: #a1a1aa;
        --border: #27272a;
        --input: #27272a;
        --primary: #fafafa;
        --primary-foreground: #09090b;
        --heyo-amber: #fbbf24;
        --heyo-emerald: #34d399;
        --heyo-danger: #f87171;
      }
      .heyo-launcher-btn {
        transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1), opacity 160ms ease;
      }
      .heyo-launcher-btn:active {
        transform: scale(0.95);
      }
      @media (hover: hover) and (pointer: fine) {
        .heyo-launcher-btn:hover {
          transform: scale(1.05);
        }
        .heyo-launcher-btn:active {
          transform: scale(0.95);
        }
      }
      .heyo-widget-panel {
        will-change: transform, opacity;
      }
      .heyo-widget-panel[data-state="open"] {
        opacity: 1;
        transform: translateY(0) scale(1);
        transition: opacity 240ms cubic-bezier(0.23, 1, 0.32, 1), transform 240ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      .heyo-widget-panel[data-state="closed"] {
        opacity: 0;
        transform: translateY(12px) scale(0.94);
        pointer-events: none;
        transition: opacity 160ms cubic-bezier(0.23, 1, 0.32, 1), transform 160ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      @keyframes heyo-dot-wave {
        0%, 60%, 100% {
          transform: translateY(0);
          opacity: 0.4;
        }
        30% {
          transform: translateY(-3px);
          opacity: 1;
        }
      }
      .heyo-dot {
        animation: heyo-dot-wave 1.1s infinite ease-in-out;
      }
      .heyo-dot-2 { animation-delay: 0.14s; }
      .heyo-dot-3 { animation-delay: 0.28s; }
      @media (prefers-reduced-motion: reduce) {
        .heyo-launcher-btn,
        .heyo-launcher-btn:hover,
        .heyo-launcher-btn:active {
          transform: none !important;
          transition: opacity 140ms ease !important;
        }
        .heyo-widget-panel[data-state="open"],
        .heyo-widget-panel[data-state="closed"] {
          transform: none !important;
          transition: opacity 120ms ease !important;
        }
        .heyo-dot {
          animation: none !important;
          opacity: 0.7;
        }
      }
    `}</style>
  );

  const showThinking =
    !streamingMessageId && (isSending || awaitingReply || partnerTyping);
  const thinkingLabel = partnerTyping
    ? conversationStatus === "OPERATOR_ANSWERED"
      ? "Operator is typing..."
      : `${currentSettings.botDisplayName || "Heyo AI Agent"} is typing...`
    : "Checking docs...";

  return (
    <>
      {iframeStyles}
      {/* Always keep settings live-sync socket active */}
      <EmbedSettingsSocket
        workspaceId={workspaceId}
        onSettingsUpdated={handleSettingsUpdated}
      />
      {/* Defer room WebSocket until opened or active conversation flagged */}
      {hasActivatedChat && (
        <EmbedChatRoomSocket
          workspaceId={workspaceId}
          conversationId={conversationId}
          onEvent={handleRoomEvent}
          socketRef={chatSocketRef}
        />
      )}

      {!expanded ? (
        <div className="h-full w-full flex items-center justify-center bg-transparent">
          <button
            ref={launcherButtonRef}
            type="button"
            onClick={openWidget}
            aria-label="Open support chat"
            className="heyo-launcher-btn flex h-full w-full items-center justify-center rounded-full cursor-pointer relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-inset"
            style={{ backgroundColor: currentSettings.primaryColor }}
          >
            {currentSettings.botAvatarType === "custom" && currentSettings.customAvatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={currentSettings.customAvatarUrl}
                alt={currentSettings.brandTitle}
                className="h-12 w-12 rounded-full object-cover"
              />
            ) : (
              <MessageCircle className="h-6 w-6 text-white" />
            )}
          </button>
        </div>
      ) : (
        <div
          role="dialog"
          aria-label={currentSettings.brandTitle || "Support chat"}
          inert={isClosing}
          data-widget-theme={resolvedTheme}
          data-state={isPanelVisible && !isClosing ? "open" : "closed"}
          style={{
            transformOrigin: currentPosition === "left" ? "bottom left" : "bottom right",
          }}
          className="heyo-widget-panel flex h-full w-full flex-col overflow-hidden sm:rounded-2xl border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] shadow-2xl font-sans"
        >
          {/* Widget Header */}
          <div
            className="flex items-center justify-between px-4 py-3.5 text-white shrink-0 shadow-sm relative overflow-hidden"
            style={{ backgroundColor: currentSettings.primaryColor }}
          >
            <div className="absolute inset-0 bg-gradient-to-b from-white/10 to-transparent pointer-events-none" />
            <div className="flex items-center gap-3 relative z-10 min-w-0">
              {renderAvatar("h-9 w-9")}
              <div className="truncate">
                <h2 className="text-sm font-semibold leading-tight truncate">
                  {currentSettings.brandTitle}
                </h2>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
                  <span className="text-[11px] text-white/85 truncate">
                    {conversationStatus === "OPERATOR_ANSWERED"
                      ? "Live Operator"
                      : conversationStatus === "WAITING_HUMAN"
                      ? "Connecting to Operator"
                      : currentSettings.botDisplayName}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 relative z-10 shrink-0">
              {conversationStatus === "AI_ANSWERING" &&
                currentSettings.allowHumanEscalation !== false && (
                  <button
                    type="button"
                    onClick={handleRequestHuman}
                    disabled={isEscalating}
                    title="Talk to a human operator"
                    className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/20 hover:bg-white/30 active:scale-95 motion-reduce:active:scale-100 text-[11px] text-white font-medium transition-[background-color,transform] duration-150 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  >
                    <User className="h-3 w-3" />
                    <span>Talk to human</span>
                  </button>
                )}
              <button
                type="button"
                onClick={closeWidget}
                aria-label="Close chat"
                className="rounded-full p-1.5 text-white/85 hover:text-white hover:bg-white/15 active:scale-95 motion-reduce:active:scale-100 transition-[background-color,color,transform] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Messages Scroll Area */}
          <div className="relative flex-1 min-h-0 flex flex-col">
            <div
              ref={scrollContainerRef}
              onScroll={handleScroll}
              className="flex-1 overflow-y-auto p-4 flex flex-col gap-3 min-h-0 bg-[var(--muted)]/55"
            >
              {/* Welcome Message */}
              <div className="flex items-end gap-2 max-w-[85%] self-start">
                {renderAvatar("h-6 w-6")}
                <div className="rounded-2xl rounded-bl-sm px-4 py-2.5 text-xs shadow-xs leading-relaxed border border-[var(--border)] bg-[var(--card)] text-[var(--card-foreground)]">
                  {currentSettings.welcomeMessage}
                </div>
              </div>

              {/* Conversation Thread */}
              {messages.map((m) => {
                if (m.sender === "system") {
                  return (
                    <div
                      key={m.id}
                      className="self-center my-1 px-3 py-1 rounded-full bg-[var(--card)] border border-[var(--border)] text-[11px] text-[var(--muted-foreground)] text-center transition-opacity duration-150 starting:opacity-0"
                    >
                      {m.text}
                    </div>
                  );
                }

                const isVisitor = m.sender === "visitor";
                const isCurrentlyStreaming = m.id === streamingMessageId;

                return (
                  <div
                    key={m.id}
                    className={`flex items-end gap-2 max-w-[85%] transition-[opacity,transform] duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] starting:opacity-0 starting:translate-y-2 motion-reduce:starting:translate-y-0 ${
                      isVisitor ? "self-end flex-row-reverse" : "self-start"
                    }`}
                  >
                    {!isVisitor && renderAvatar("h-6 w-6")}
                    <div
                      className={`rounded-2xl px-4 py-2.5 text-xs shadow-xs leading-relaxed whitespace-pre-wrap ${
                        isVisitor
                          ? "text-white rounded-br-sm"
                          : "bg-[var(--card)] border border-[var(--border)] text-[var(--card-foreground)] rounded-bl-sm"
                      }`}
                      style={isVisitor ? { backgroundColor: currentSettings.primaryColor } : undefined}
                    >
                      <span>{m.text}</span>
                      {isCurrentlyStreaming && (
                        <span
                          className="inline-block w-1.5 h-3.5 bg-current opacity-65 animate-pulse ml-0.5 rounded-xs align-middle"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Waiting for Human Alert */}
              {conversationStatus === "WAITING_HUMAN" && (
                <div className="my-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-center transition-opacity duration-180 starting:opacity-0">
                  <p className="text-xs font-semibold text-[var(--heyo-amber)]">
                    Connecting with human operator...
                  </p>
                  <p className="text-[11px] text-[var(--muted-foreground)] mt-0.5">
                    An operator has been notified and will reply here shortly.
                  </p>
                  <button
                    type="button"
                    onClick={handleStartNewConversation}
                    className="mt-2 text-[10px] text-[var(--heyo-amber)] underline hover:opacity-80 transition-opacity cursor-pointer"
                  >
                    Start a new conversation
                  </button>
                </div>
              )}

              {/* Resolved Alert & Reset Option */}
              {conversationStatus === "RESOLVED" && (
                <div className="my-3 mx-1 p-3.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-center transition-opacity duration-180 starting:opacity-0">
                  <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-[var(--heyo-emerald)]">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Conversation resolved</span>
                  </div>
                  <p className="text-[11px] text-[var(--muted-foreground)] mt-1">
                    This support conversation has been marked as resolved by our team.
                  </p>
                  <button
                    type="button"
                    onClick={handleStartNewConversation}
                    className="mt-2.5 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white shadow-xs hover:opacity-90 active:scale-95 transition-[opacity,transform] duration-150 cursor-pointer"
                    style={{ backgroundColor: currentSettings.primaryColor }}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Start new conversation
                  </button>
                </div>
              )}

              {/* Sleek Monochrome 3-dot wave indicator ("Checking docs..." / typing) */}
              {showThinking && (
                <div className="flex items-center gap-2 self-start transition-opacity duration-150 starting:opacity-0">
                  {renderAvatar("h-6 w-6")}
                  <div className="flex items-center gap-2 px-3 py-2 rounded-2xl rounded-bl-sm border border-[var(--border)] bg-[var(--card)] text-[var(--card-foreground)] shadow-xs">
                    <div className="flex items-center gap-1" aria-hidden="true">
                      <span className="heyo-dot h-1.5 w-1.5 rounded-full bg-[var(--foreground)]" />
                      <span className="heyo-dot heyo-dot-2 h-1.5 w-1.5 rounded-full bg-[var(--foreground)]" />
                      <span className="heyo-dot heyo-dot-3 h-1.5 w-1.5 rounded-full bg-[var(--foreground)]" />
                    </div>
                    <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
                      {thinkingLabel}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {showJumpToLatest && (
              <button
                type="button"
                onClick={() => scrollToLatest(true)}
                className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] text-[11px] font-medium shadow-md hover:opacity-95 active:scale-95 motion-reduce:active:scale-100 transition-[opacity,transform] duration-150 starting:opacity-0 starting:translate-y-2 motion-reduce:starting:translate-y-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--foreground)]/50"
              >
                <span>Jump to latest</span>
                <ArrowDown className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Suggested Questions Chips */}
          {suggestedQuestions.length > 0 &&
            messages.filter((m) => m.sender === "visitor").length === 0 && (
              <div className="px-3 py-2 border-t border-[var(--border)] bg-[var(--background)] flex flex-col gap-1.5 shrink-0">
                <div className="flex items-center gap-1 text-[10px] font-semibold text-[var(--muted-foreground)] uppercase tracking-wider">
                  <Sparkles className="h-3 w-3" />
                  <span>Suggested Questions</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {suggestedQuestions.map((q, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSend(q)}
                      disabled={isSending}
                      className="text-left text-xs px-2.5 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--card)] text-[var(--card-foreground)] hover:bg-[var(--muted)] active:scale-[0.97] motion-reduce:active:scale-100 transition-[background-color,transform] duration-150 cursor-pointer shadow-2xs leading-tight disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--foreground)]/50"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

          {/* Error notification */}
          {sendError && (
            <div className="px-4 py-1.5 bg-red-500/10 border-t border-red-500/20 text-[11px] text-[var(--heyo-danger)] font-medium text-center">
              {sendError}
            </div>
          )}

          {/* Input Area — stays enabled & focused even while sending */}
          <div className="border-t border-[var(--border)] bg-[var(--background)] p-3 flex items-center gap-2 shrink-0">
            <input
              ref={messageInputRef}
              type="text"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                emitVisitorTyping();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Type a message..."
              aria-label="Message input"
              className="flex-1 rounded-full border border-[var(--input)] bg-[var(--card)] text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] px-4 py-2 text-xs focus:outline-hidden focus:ring-1 focus:ring-[var(--foreground)]/40"
            />
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={!input.trim() || isSending}
              aria-label="Send message"
              className="flex h-8 w-8 items-center justify-center rounded-full text-white shadow-xs transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-95 motion-reduce:active:scale-100 disabled:opacity-40 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--foreground)]/50"
              style={{ backgroundColor: currentSettings.primaryColor }}
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
