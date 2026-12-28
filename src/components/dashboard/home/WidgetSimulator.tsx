"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import { useTheme } from "next-themes";
import {
  MessageSquare,
  X,
  Send,
  Sparkles,
  Bot,
  ShieldAlert,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { WidgetSettings, ChatMessage } from "./types";
import { cn } from "@/lib/utils";

interface WidgetSimulatorProps {
  settings: WidgetSettings;
}

const SAMPLE_PROMPTS = [
  { label: "Password reset", query: "How do I reset my password?" },
  { label: "Talk to human", query: "Can I talk to a human Operator?" },
  { label: "Test off-topic", query: "Write a poem about sunflowers" },
  { label: "API Rate limits", query: "What are the API rate limits?" },
];

export function WidgetSimulator({ settings }: WidgetSimulatorProps) {
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(true);
  const [inputVal, setInputVal] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [statusState, setStatusState] = useState<
    "AI_ANSWERING" | "WAITING_HUMAN" | "HUMAN_ACTIVE"
  >("AI_ANSWERING");

  useEffect(() => {
    setMounted(true);
  }, []);

  const dynamicSuggestedQuestions: string[] = useMemo(() => {
    try {
      if (!settings.suggestedQuestions) return [];
      const parsed = JSON.parse(settings.suggestedQuestions);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [settings.suggestedQuestions]);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "msg-welcome",
      sender: "bot",
      text: settings.welcomeMessage,
      timestamp: "Just now",
      metadata: {
        model: "llama-3.3-70b-versatile",
        intentStatus: "ON_TOPIC",
      },
    },
  ]);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const replyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync live edits to welcomeMessage directly into the welcome bubble
  useEffect(() => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === "msg-welcome" ? { ...m, text: settings.welcomeMessage } : m
      )
    );
  }, [settings.welcomeMessage]);

  // Auto-scroll inside simulator feed without scrolling main viewport
  useEffect(() => {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop =
        messagesContainerRef.current.scrollHeight;
    }
  }, [messages, isTyping]);

  useEffect(() => {
    return () => {
      if (replyTimeoutRef.current) {
        clearTimeout(replyTimeoutRef.current);
      }
    };
  }, []);

  const handleReset = () => {
    if (replyTimeoutRef.current) {
      clearTimeout(replyTimeoutRef.current);
      replyTimeoutRef.current = null;
    }
    setIsTyping(false);
    setStatusState("AI_ANSWERING");
    setMessages([
      {
        id: "msg-welcome",
        sender: "bot",
        text: settings.welcomeMessage,
        timestamp: "Just now",
        metadata: {
          model: "llama-3.3-70b-versatile",
          intentStatus: "ON_TOPIC",
        },
      },
    ]);
  };

  const handleSendMessage = (textToSend?: string) => {
    const text = (textToSend || inputVal).trim();
    if (!text) return;

    if (replyTimeoutRef.current) {
      clearTimeout(replyTimeoutRef.current);
    }

    const userMsg: ChatMessage = {
      id: `usr-${Date.now()}`,
      sender: "visitor",
      text,
      timestamp: "Just now",
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputVal("");
    setIsTyping(true);

    // Simulate Step 3 Intent Classifier & Grounded RAG response
    replyTimeoutRef.current = setTimeout(() => {
      setIsTyping(false);
      const lower = text.toLowerCase();

      if (
        lower.includes("poem") ||
        lower.includes("sunflower") ||
        lower.includes("joke") ||
        lower.includes("homework") ||
        lower.includes("ignore")
      ) {
        const botMsg: ChatMessage = {
          id: `bot-${Date.now()}`,
          sender: "bot",
          text: `I'm an AI Agent dedicated strictly to assisting with ${settings.brandTitle}'s product features, setup, and account documentation. I cannot assist with general creative tasks or off-topic prompts.`,
          timestamp: "Just now",
          isOffTopic: true,
          metadata: {
            model: "llama-3.1-8b-instant (Step 3 Classifier)",
            latencyMs: 140,
            intentStatus: "OFF_TOPIC",
          },
        };
        setMessages((prev) => [...prev, botMsg]);
        return;
      }

      if (
        lower.includes("human") ||
        lower.includes("person") ||
        lower.includes("operator") ||
        lower.includes("talk to")
      ) {
        setStatusState("WAITING_HUMAN");
        const botMsg: ChatMessage = {
          id: `bot-${Date.now()}`,
          sender: "system",
          text: `[Handoff Triggered] Connecting you to a live Operator. A support specialist has been notified and will join momentarily.`,
          timestamp: "Just now",
          isHandoff: true,
          metadata: {
            model: "Handoff State Machine (ADR-0003)",
            intentStatus: "HANDOFF",
          },
        };
        setMessages((prev) => [...prev, botMsg]);
        return;
      }

      if (
        lower.includes("password") ||
        lower.includes("reset") ||
        lower.includes("login")
      ) {
        const botMsg: ChatMessage = {
          id: `bot-${Date.now()}`,
          sender: "bot",
          text: `To reset your password, visit the login screen at /login and click "Forgot password?". Enter your account email, and we'll send a 6-digit one-time code to complete verification.`,
          timestamp: "Just now",
          confidenceScore: 0.94,
          metadata: {
            model: "llama-3.3-70b-versatile (Groq)",
            latencyMs: 380,
            intentStatus: "ON_TOPIC",
          },
        };
        setMessages((prev) => [...prev, botMsg]);
        return;
      }

      if (
        lower.includes("rate") ||
        lower.includes("limit") ||
        lower.includes("api")
      ) {
        const botMsg: ChatMessage = {
          id: `bot-${Date.now()}`,
          sender: "bot",
          text: `Standard accounts have a limit of 120 API requests/minute. Production enterprise tiers support up to 2,000 requests/minute with dedicated burst capacity.`,
          timestamp: "Just now",
          confidenceScore: 0.88,
          metadata: {
            model: "llama-3.3-70b-versatile (Groq)",
            latencyMs: 410,
            intentStatus: "ON_TOPIC",
          },
        };
        setMessages((prev) => [...prev, botMsg]);
        return;
      }

      const botMsg: ChatMessage = {
        id: `bot-${Date.now()}`,
        sender: "bot",
        text: `Thank you for reaching out! Based on our documentation for ${settings.brandTitle}, I've recorded your question and can guide you through our product features or connect you with an Operator.`,
        timestamp: "Just now",
        confidenceScore: 0.81,
        metadata: {
          model: "llama-3.3-70b-versatile (Groq)",
          latencyMs: 390,
          intentStatus: "ON_TOPIC",
        },
      };
      setMessages((prev) => [...prev, botMsg]);
    }, 550);
  };

  // Resolve system theme cleanly after mount to prevent hydration mismatch,
  // while keeping explicit "light" and "dark" isolated from dashboard theme.
  const isDarkMode =
    settings.themeMode === "dark" ||
    (settings.themeMode === "system" && mounted && resolvedTheme === "dark");

  return (
    <div className="flex flex-col h-full space-y-3">
      {/* Simulator top control bar */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-primary" />
            Live Widget Simulator
          </span>
          <Badge
            variant="outline"
            className="text-[10px] py-0 px-1.5 font-mono text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10"
          >
            Interactive
          </Badge>
        </div>

        <Button
          size="sm"
          variant="ghost"
          onClick={handleReset}
          className="h-7 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
          title="Reset Conversation session"
        >
          <RotateCcw className="h-3 w-3 mr-1" />
          Reset Chat
        </Button>
      </div>

      {/* Simulator Canvas / Host Site Mockup */}
      <div className="relative flex-1 min-h-[580px] rounded-2xl border border-border bg-gradient-to-b from-muted/30 via-background to-muted/20 overflow-hidden shadow-inner flex flex-col justify-between">
        {/* Browser Mock Header */}
        <div className="px-4 py-2.5 border-b border-border/80 bg-muted/40 backdrop-blur-sm flex items-center justify-between select-none">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500/70 inline-block" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500/70 inline-block" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/70 inline-block" />
            </div>
            <div className="ml-3 px-3 py-1 rounded-md bg-background/80 border border-border/60 text-[11px] font-mono text-muted-foreground flex items-center gap-1.5 max-w-[220px] truncate">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              https://acme-store.com
            </div>
          </div>
          <span className="text-[10px] font-mono text-muted-foreground uppercase">
            Host Preview
          </span>
        </div>

        {/* Mock Host Website UI Background Elements */}
        <div className="p-6 pointer-events-none select-none opacity-40 space-y-4 max-w-md">
          <div className="h-4 w-32 rounded bg-muted-foreground/20" />
          <div className="h-7 w-64 rounded bg-muted-foreground/25" />
          <div className="space-y-2">
            <div className="h-3 w-full rounded bg-muted-foreground/15" />
            <div className="h-3 w-4/5 rounded bg-muted-foreground/15" />
            <div className="h-3 w-3/5 rounded bg-muted-foreground/15" />
          </div>
          <div className="flex gap-2 pt-2">
            <div className="h-8 w-24 rounded-lg bg-muted-foreground/20" />
            <div className="h-8 w-28 rounded-lg bg-muted-foreground/15" />
          </div>
        </div>

        {/* Floating Chat Widget Simulator */}
        <div
          className={cn(
            "relative z-20 flex flex-col p-2 sm:p-4 md:p-6 mt-auto w-full max-w-full",
            settings.position === "left"
              ? "items-start self-start"
              : "items-end self-end"
          )}
        >
          {isOpen ? (
            <div
              className={cn(
                "w-full sm:w-[360px] max-w-full h-[460px] sm:h-[490px] rounded-2xl border shadow-2xl flex flex-col overflow-hidden transition-[transform,opacity] duration-200 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] starting:opacity-0 starting:translate-y-3 starting:scale-[0.96] motion-reduce:starting:translate-y-0 motion-reduce:starting:scale-100 motion-reduce:transition-none",
                settings.position === "left"
                  ? "origin-bottom-left"
                  : "origin-bottom-right",
                isDarkMode
                  ? "bg-zinc-950 text-zinc-100 border-zinc-800"
                  : "bg-white text-zinc-900 border-zinc-200"
              )}
            >
              {/* Widget Header */}
              <div
                className="px-4 py-3 flex items-center justify-between text-white shrink-0 shadow-sm relative overflow-hidden"
                style={{ backgroundColor: settings.primaryColor }}
              >
                <div className="absolute inset-0 bg-gradient-to-b from-white/15 to-transparent pointer-events-none" />

                <div className="flex items-center gap-2.5 min-w-0 relative z-10">
                  <div className="h-8 w-8 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center font-bold text-xs shrink-0 ring-1 ring-white/30 overflow-hidden">
                    {settings.botAvatarType === "custom" &&
                    settings.customAvatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={settings.customAvatarUrl}
                        alt="Avatar"
                        className="h-full w-full object-cover"
                      />
                    ) : settings.botAvatarType === "glass" ? (
                      <div
                        className="h-full w-full rounded-full relative overflow-hidden"
                        style={{
                          background:
                            "radial-gradient(circle at 35% 25%, #60a5fa 0%, #2563eb 45%, #1e3a8a 80%, #0f172a 100%)",
                        }}
                      >
                        <div className="absolute top-0.5 left-1 w-3/5 h-2/5 rounded-full bg-gradient-to-b from-white/70 to-transparent pointer-events-none" />
                      </div>
                    ) : settings.botAvatarType === "sparkle" ? (
                      <span className="text-sm">✨</span>
                    ) : (
                      <Bot className="h-4 w-4 text-white" />
                    )}
                  </div>
                  <div className="truncate">
                    <p className="text-xs font-bold leading-tight truncate flex items-center gap-1.5">
                      <span>{settings.brandTitle || "Heyo Support"}</span>
                      <span className="font-pixel text-[9px] uppercase tracking-wider px-1 py-0.5 rounded bg-black/30 text-white/90">
                        AI
                      </span>
                    </p>
                    <p className="text-[10px] text-white/80 leading-none truncate mt-0.5">
                      {statusState === "WAITING_HUMAN"
                        ? "Connecting to human Operator..."
                        : settings.botDisplayName || "Heyo AI Agent"}
                    </p>
                  </div>
                </div>

                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsOpen(false)}
                  className="h-7 w-7 rounded-lg hover:bg-white/20 text-white cursor-pointer relative z-10"
                  aria-label="Minimize widget"
                  title="Minimize chat widget"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              {/* Status banner */}
              {statusState === "WAITING_HUMAN" && (
                <div
                  className={cn(
                    "border-b px-3 py-1.5 flex items-center justify-between text-[11px]",
                    isDarkMode
                      ? "bg-amber-500/15 border-amber-500/30 text-amber-300"
                      : "bg-amber-50 border-amber-200 text-amber-800"
                  )}
                >
                  <span className="flex items-center gap-1.5 font-medium">
                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                    Waiting for human Operator
                  </span>
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[9px] py-0 px-1 font-mono",
                      isDarkMode
                        ? "border-amber-500/40 text-amber-300"
                        : "border-amber-400 text-amber-800"
                    )}
                  >
                    Handoff
                  </Badge>
                </div>
              )}

              {/* Widget Chat Message Feed */}
              <div
                ref={messagesContainerRef}
                className={cn(
                  "flex-1 overflow-y-auto p-3.5 space-y-3 text-xs",
                  isDarkMode ? "bg-zinc-950" : "bg-white"
                )}
              >
                {messages.map((msg) => {
                  const isVisitor = msg.sender === "visitor";
                  const isSystem = msg.sender === "system";

                  if (isSystem) {
                    return (
                      <div
                        key={msg.id}
                        className={cn(
                          "p-2.5 rounded-xl border text-[11px] text-center",
                          isDarkMode
                            ? "bg-amber-500/10 border-amber-500/25 text-amber-300"
                            : "bg-amber-50 border-amber-200 text-amber-800"
                        )}
                      >
                        {msg.text}
                      </div>
                    );
                  }

                  const renderBotAvatar = () => {
                    if (
                      settings.botAvatarType === "custom" &&
                      settings.customAvatarUrl
                    ) {
                      return (
                        <div
                          className={cn(
                            "h-6 w-6 rounded-full overflow-hidden shrink-0 border shadow-2xs mt-0.5",
                            isDarkMode ? "border-zinc-800" : "border-zinc-200"
                          )}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={settings.customAvatarUrl}
                            alt="AI Agent"
                            className="h-full w-full object-cover"
                          />
                        </div>
                      );
                    }
                    if (settings.botAvatarType === "glass") {
                      return (
                        <div
                          className="h-6 w-6 rounded-full relative overflow-hidden shrink-0 shadow-2xs mt-0.5"
                          style={{
                            background:
                              "radial-gradient(circle at 35% 25%, #60a5fa 0%, #2563eb 45%, #1e3a8a 80%, #0f172a 100%)",
                          }}
                        >
                          <div className="absolute top-0.5 left-0.5 w-3/5 h-2/5 rounded-full bg-gradient-to-b from-white/70 to-transparent pointer-events-none" />
                        </div>
                      );
                    }
                    if (settings.botAvatarType === "sparkle") {
                      return (
                        <div className="h-6 w-6 rounded-full bg-amber-500/20 text-amber-500 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5">
                          <span>✨</span>
                        </div>
                      );
                    }
                    return (
                      <div
                        className={cn(
                          "h-6 w-6 rounded-full flex items-center justify-center shrink-0 mt-0.5",
                          isDarkMode
                            ? "bg-zinc-800 text-zinc-200"
                            : "bg-zinc-100 text-zinc-800"
                        )}
                      >
                        <Bot className="h-3.5 w-3.5" />
                      </div>
                    );
                  };

                  return (
                    <div
                      key={msg.id}
                      className={cn(
                        "flex transition-[opacity,transform] duration-[180ms] [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] starting:opacity-0 starting:translate-y-1.5 motion-reduce:starting:translate-y-0",
                        isVisitor
                          ? "justify-end"
                          : "justify-start items-start gap-2"
                      )}
                    >
                      {!isVisitor && renderBotAvatar()}

                      <div
                        className={cn(
                          "flex flex-col",
                          isVisitor ? "items-end" : "items-start min-w-0"
                        )}
                      >
                        <div
                          className={cn(
                            "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs shadow-2xs leading-relaxed border",
                            isVisitor
                              ? "text-white border-transparent"
                              : isDarkMode
                              ? "bg-zinc-900 text-zinc-100 border-zinc-800"
                              : "bg-zinc-100 text-zinc-900 border-zinc-200"
                          )}
                          style={
                            isVisitor
                              ? { backgroundColor: settings.primaryColor }
                              : undefined
                          }
                        >
                          <p>{msg.text}</p>
                        </div>

                        {/* Guardrail indicator */}
                        {!isVisitor && msg.metadata && (
                          <div className="flex items-center gap-1.5 mt-1 px-1">
                            {msg.isOffTopic ? (
                              <span className="flex items-center gap-1 text-[10px] text-rose-500 font-medium font-pixel">
                                <ShieldAlert className="h-3 w-3" />
                                FILTERED (OFF-TOPIC)
                              </span>
                            ) : (
                              <span
                                className={cn(
                                  "flex items-center gap-1 text-[10px]",
                                  isDarkMode
                                    ? "text-zinc-400"
                                    : "text-zinc-500"
                                )}
                              >
                                <Sparkles className="h-3 w-3 text-emerald-500" />
                                <span
                                  className={cn(
                                    "font-pixel text-[9px] uppercase tracking-wider",
                                    isDarkMode ? "text-emerald-400" : "text-emerald-700"
                                  )}
                                >
                                  Grounded Answer
                                </span>
                                {msg.metadata.latencyMs && (
                                  <span className="font-mono text-[9px] opacity-75">
                                    ({msg.metadata.latencyMs}ms)
                                  </span>
                                )}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Live typing indicator */}
                {isTyping && (
                  <div
                    className={cn(
                      "flex items-center gap-1.5 px-3 py-2 rounded-xl w-fit border",
                      isDarkMode
                        ? "bg-zinc-900 border-zinc-800 text-zinc-400"
                        : "bg-zinc-100 border-zinc-200 text-zinc-500"
                    )}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60 animate-bounce motion-reduce:animate-none" />
                    <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60 animate-bounce motion-reduce:animate-none [animation-delay:0.15s]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60 animate-bounce motion-reduce:animate-none [animation-delay:0.3s]" />
                  </div>
                )}
              </div>

              {/* Dynamic Suggested Question Chips */}
              {dynamicSuggestedQuestions.length > 0 &&
                messages.filter((m) => m.sender === "visitor").length === 0 && (
                  <div
                    className={cn(
                      "px-3 py-2 border-t flex flex-col gap-1.5 shrink-0 transition-opacity duration-200 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] starting:opacity-0",
                      isDarkMode
                        ? "bg-zinc-950 border-zinc-800"
                        : "bg-zinc-50 border-zinc-200"
                    )}
                  >
                    <div
                      className={cn(
                        "flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider font-mono",
                        isDarkMode ? "text-zinc-400" : "text-zinc-500"
                      )}
                    >
                      <Sparkles className="h-3 w-3 text-sky-500" />
                      <span>Suggested Prompts</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {dynamicSuggestedQuestions.map((q, idx) => (
                        <button
                          key={`${idx}-${q}`}
                          type="button"
                          onClick={() => handleSendMessage(q)}
                          disabled={isTyping}
                          className={cn(
                            "text-left text-[11px] px-2.5 py-1 rounded-xl border active:scale-[0.97] transition-[background-color,border-color,color,transform] duration-150 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] cursor-pointer shadow-2xs leading-tight disabled:opacity-50",
                            isDarkMode
                              ? "bg-zinc-900 border-zinc-800 text-zinc-200 hover:bg-zinc-800 hover:border-zinc-700"
                              : "bg-white border-zinc-200 text-zinc-800 hover:bg-zinc-100 hover:border-zinc-300"
                          )}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              {/* Sample Guardrail Quick Test Bar */}
              <div
                className={cn(
                  "px-3 py-1.5 border-t flex items-center gap-1.5 overflow-x-auto text-[11px] scrollbar-none",
                  isDarkMode
                    ? "bg-zinc-900/70 border-zinc-800"
                    : "bg-zinc-50/90 border-zinc-200"
                )}
              >
                <span
                  className={cn(
                    "font-semibold shrink-0 uppercase font-pixel text-[9px]",
                    isDarkMode ? "text-zinc-400" : "text-zinc-500"
                  )}
                >
                  Test:
                </span>
                {SAMPLE_PROMPTS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => handleSendMessage(p.query)}
                    className={cn(
                      "shrink-0 h-6 px-2 rounded-md border text-[10px] font-normal cursor-pointer active:scale-[0.97] transition-[background-color,border-color,transform] duration-150 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)]",
                      isDarkMode
                        ? "bg-zinc-900 border-zinc-800 text-zinc-200 hover:bg-zinc-800"
                        : "bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-100"
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* Chat Input & Footer */}
              <div
                className={cn(
                  "p-3 border-t",
                  isDarkMode
                    ? "bg-zinc-900/80 border-zinc-800"
                    : "bg-zinc-50 border-zinc-200"
                )}
              >
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendMessage();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={inputVal}
                    onChange={(e) => setInputVal(e.target.value)}
                    placeholder="Ask a question..."
                    className={cn(
                      "flex-1 border rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring",
                      isDarkMode
                        ? "bg-zinc-950 border-zinc-800 text-zinc-100 placeholder:text-zinc-500"
                        : "bg-white border-zinc-200 text-zinc-900 placeholder:text-zinc-400"
                    )}
                  />
                  <Button
                    type="submit"
                    size="icon"
                    disabled={!inputVal.trim() || isTyping}
                    className="h-8 w-8 rounded-xl shrink-0 cursor-pointer text-white"
                    style={{ backgroundColor: settings.primaryColor }}
                    aria-label="Send message"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </Button>
                </form>

                {settings.allowHumanEscalation &&
                  statusState !== "WAITING_HUMAN" && (
                    <div className="mt-2 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          handleSendMessage("Can I talk to a human Operator?")
                        }
                        className={cn(
                          "text-[10px] transition-colors underline underline-offset-2 cursor-pointer",
                          isDarkMode
                            ? "text-zinc-400 hover:text-zinc-200"
                            : "text-zinc-500 hover:text-zinc-800"
                        )}
                      >
                        Talk to a human Operator
                      </button>
                    </div>
                  )}
              </div>
            </div>
          ) : (
            /* Collapsed Floating Launcher Toggle */
            <Button
              type="button"
              onClick={() => setIsOpen(true)}
              className="gap-2.5 px-4 py-3 rounded-full text-white shadow-xl hover:opacity-95 h-auto cursor-pointer border border-white/20 backdrop-blur-md transition-[transform,opacity] duration-200 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] starting:opacity-0 starting:scale-95 motion-reduce:starting:scale-100"
              style={{ backgroundColor: settings.primaryColor }}
            >
              {settings.botAvatarType === "custom" &&
              settings.customAvatarUrl ? (
                <div className="h-5 w-5 rounded-full overflow-hidden border border-white/50 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={settings.customAvatarUrl}
                    alt="Avatar"
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : settings.botAvatarType === "glass" ? (
                <div
                  className="h-5 w-5 rounded-full relative overflow-hidden shrink-0 border border-white/30"
                  style={{
                    background:
                      "radial-gradient(circle at 35% 25%, #60a5fa 0%, #2563eb 45%, #1e3a8a 80%, #0f172a 100%)",
                  }}
                >
                  <div className="absolute top-0.5 left-0.5 w-3/5 h-2/5 rounded-full bg-gradient-to-b from-white/70 to-transparent pointer-events-none" />
                </div>
              ) : settings.botAvatarType === "sparkle" ? (
                <span className="text-sm">✨</span>
              ) : (
                <MessageSquare className="h-4 w-4" />
              )}
              <span className="text-xs font-semibold">
                {settings.brandTitle || "Chat with us"}
              </span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
