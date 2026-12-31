"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Send,
  UserCheck,
  Bot,
  User,
  Check,
  Sidebar,
  FileText,
  Sparkles,
  ArrowLeft,
  ArrowDown,
  RotateCcw,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { FileTypeIcon } from "@/components/dashboard/knowledge/FileTypeIcon";
import { DocumentChunkViewerDialog } from "@/components/dashboard/knowledge/DocumentChunkViewerDialog";
import { VisitorAvatar, ChatbotGlassAvatar } from "./VisitorAvatar";
import { AiReasoningCard } from "./AiReasoningCard";
import { ConversationItem, GroundingSource } from "./types";
import { cn } from "@/lib/utils";

interface ActiveThreadProps {
  conversation: ConversationItem | null;
  workspaceId?: string;
  onSendMessage: (conversationId: string, text: string) => void;
  onRetryMessage?: (conversationId: string, messageId: string) => void;
  onTakeOver: (conversationId: string) => void;
  onResolve: (conversationId: string) => void;
  onReopen?: (conversationId: string) => void;
  onCloseThread: () => void;
  showInspector: boolean;
  onToggleInspector: () => void;
  isVisitorTyping?: boolean;
  onOperatorTyping?: () => void;
  onToggleAgent?: (conversationId: string, enabled: boolean) => void;
}

export function ActiveThread({
  conversation,
  workspaceId,
  onSendMessage,
  onRetryMessage,
  onTakeOver,
  onResolve,
  onReopen,
  onCloseThread,
  showInspector,
  onToggleInspector,
  isVisitorTyping = false,
  onOperatorTyping,
  onToggleAgent,
}: ActiveThreadProps) {
  const [draftsByConv, setDraftsByConv] = useState<Record<string, string>>({});
  const [viewerTarget, setViewerTarget] = useState<{ id?: string; fileName?: string } | null>(null);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);

  const inputText = conversation ? draftsByConv[conversation.id] ?? "" : "";

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const forceSmoothScrollRef = useRef(false);
  const prevConvIdRef = useRef<string | null>(null);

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

  // Scroll pin logic: instant during streaming, smooth only on explicit user send
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !conversation) return;

    const switchedThread = prevConvIdRef.current !== conversation.id;
    prevConvIdRef.current = conversation.id;

    if (switchedThread) {
      setViewerTarget(null);
      el.scrollTop = el.scrollHeight;
      isNearBottomRef.current = true;
      setShowJumpToLatest(false);
      forceSmoothScrollRef.current = false;
      return;
    }

    const lastMsg = conversation.messages[conversation.messages.length - 1];
    const isStreamingNow = Boolean(lastMsg?.streaming);

    if (forceSmoothScrollRef.current) {
      forceSmoothScrollRef.current = false;
      scrollToLatest(true);
      return;
    }

    if (isNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setShowJumpToLatest(false);
    } else if (!isStreamingNow) {
      setShowJumpToLatest(el.scrollHeight > el.clientHeight + 48);
    }
  }, [conversation?.id, conversation?.messages, isVisitorTyping, scrollToLatest]);

  // Keyboard shortcut: Esc closes/deselects active thread when no modal is open
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !viewerTarget) {
        onCloseThread();
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [onCloseThread, viewerTarget]);

  if (!conversation) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center h-full p-8 text-center bg-background text-muted-foreground select-none">
        <div className="h-14 w-14 rounded-2xl bg-muted/60 border border-border/80 flex items-center justify-center text-muted-foreground mb-4 shadow-xs">
          <Bot className="h-7 w-7 text-neutral-400 dark:text-neutral-500" />
        </div>
        <h3 className="text-sm font-bold text-foreground tracking-tight">No conversation selected</h3>
        <p className="text-xs text-muted-foreground mt-1.5 max-w-sm leading-relaxed">
          Select a visitor from the list to view conversation history, inspect vector retrieval scores, or take over with live operator support.
        </p>
        <div className="mt-4 flex items-center gap-2 text-[11px] text-muted-foreground">
          <kbd className="px-1.5 py-0.5 rounded border border-border bg-muted/50 font-mono text-[10px]">
            ↑
          </kbd>
          <kbd className="px-1.5 py-0.5 rounded border border-border bg-muted/50 font-mono text-[10px]">
            ↓
          </kbd>
          <span>to navigate list</span>
        </div>
      </div>
    );
  }

  const isClosed =
    conversation.status === "CLOSED" || (conversation.status as string) === "RESOLVED";

  const handleSend = () => {
    const trimmed = inputText.trim();
    if (!trimmed || isClosed) return;
    forceSmoothScrollRef.current = true;
    onSendMessage(conversation.id, trimmed);
    setDraftsByConv((prev) => {
      if (!(conversation.id in prev)) return prev;
      const next = { ...prev };
      delete next[conversation.id];
      return next;
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-hidden relative">
      {/* 1. Thread Header */}
      <div className="h-16 px-4 sm:px-6 border-b border-border flex items-center justify-between gap-2 shrink-0 bg-card/80 backdrop-blur-md z-10 select-none">
        <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onCloseThread}
            className="lg:hidden h-8 w-8 shrink-0 -ml-1 cursor-pointer"
            aria-label="Back to conversation list"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>

          <VisitorAvatar
            seed={conversation.visitor.avatarSeed}
            name={conversation.visitor.name}
            isOnline={conversation.visitor.isOnline}
            size="md"
          />
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-foreground truncate">
                {conversation.visitor.name}
              </h3>
              <Badge
                variant={
                  conversation.status === "WAITING_HUMAN"
                    ? "waiting"
                    : conversation.status === "HUMAN_ACTIVE"
                    ? "operator"
                    : isClosed
                    ? "closed"
                    : "agent"
                }
                className="text-[10px] px-2 py-0.5 rounded-full shrink-0"
              >
                {conversation.status === "WAITING_HUMAN"
                  ? "Waiting"
                  : conversation.status === "HUMAN_ACTIVE"
                  ? "You (Active)"
                  : isClosed
                  ? "Resolved"
                  : "AI Agent"}
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground truncate font-mono">
              {conversation.visitor.location} · {conversation.visitor.localTime}
            </p>
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {!isClosed && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() =>
                    onToggleAgent?.(conversation.id, conversation.status !== "AI_ANSWERING")
                  }
                  className={cn(
                    "h-8 px-2.5 rounded-lg text-xs font-medium gap-1.5 transition-colors duration-150 cursor-pointer",
                    conversation.status === "AI_ANSWERING"
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20"
                      : "bg-muted/50 text-muted-foreground border-border hover:bg-muted"
                  )}
                >
                  <Bot className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">
                    AI Agent: {conversation.status === "AI_ANSWERING" ? "ON" : "OFF"}
                  </span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {conversation.status === "AI_ANSWERING"
                  ? "Pause autonomous AI Agent"
                  : "Resume autonomous AI Agent"}
              </TooltipContent>
            </Tooltip>
          )}

          {conversation.status === "WAITING_HUMAN" && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="sm"
                  type="button"
                  onClick={() => onTakeOver(conversation.id)}
                  className="h-8 px-2.5 rounded-lg text-xs font-semibold gap-1.5 cursor-pointer"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Take over</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Take over conversation as live operator</TooltipContent>
            </Tooltip>
          )}

          {!isClosed && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() => onResolve(conversation.id)}
                  className="h-8 px-2.5 rounded-lg text-xs font-medium gap-1.5 bg-muted/50 hover:bg-muted cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="hidden md:inline">Resolve</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Mark conversation as resolved</TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="iconRound"
                size="icon"
                type="button"
                onClick={onToggleInspector}
                className="cursor-pointer"
                aria-label="Toggle visitor details panel"
              >
                <Sidebar className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {showInspector ? "Hide visitor details panel" : "Show visitor details panel"}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={onCloseThread}
                className="hidden lg:inline-flex h-8 px-2.5 rounded-lg text-xs font-medium gap-1 ml-1 cursor-pointer"
              >
                <span>Deselect</span>
                <kbd className="text-[10px] font-mono text-muted-foreground/80 px-1 rounded bg-muted/60 border border-border">
                  Esc
                </kbd>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Deselect active conversation (Esc)</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* 2. Messages Scroll Area + Floating Jump Pill */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto px-4 sm:px-6 py-4"
        >
          <div className="max-w-2xl mx-auto space-y-4">
            {conversation.messages.map((msg) => {
              const entranceClass =
                "transition-[opacity,transform] duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] starting:opacity-0 starting:translate-y-2 motion-reduce:starting:translate-y-0 motion-reduce:transition-opacity";

              if (msg.sender === "system") {
                return (
                  <div key={msg.id} className={cn("flex justify-center my-3", entranceClass)}>
                    <div className="px-3.5 py-1.5 rounded-full bg-muted/80 border border-border/60 text-[11px] text-muted-foreground text-center">
                      {msg.text}
                    </div>
                  </div>
                );
              }

              const isVisitor = msg.sender === "visitor";
              const isAi = msg.sender === "ai";
              const isOperator = msg.sender === "operator";

              if (isAi && msg.text.startsWith("Hello from this super friendly agent")) {
                return (
                  <div key={msg.id} className={cn("flex flex-col items-end gap-1 my-2", entranceClass)}>
                    <span className="text-[11px] text-muted-foreground font-medium pr-1">Greeting</span>
                    <div className="rounded-2xl rounded-tr-xs px-4 py-2.5 bg-card border border-border text-xs text-foreground shadow-xs">
                      {msg.text}
                    </div>
                  </div>
                );
              }

              if (isVisitor) {
                return (
                  <div key={msg.id} className={cn("flex flex-col gap-1.5 my-3", entranceClass)}>
                    <div className="flex items-center gap-2">
                      <VisitorAvatar
                        seed={conversation.visitor.avatarSeed}
                        name={conversation.visitor.name}
                        size="sm"
                      />
                      <span className="text-xs font-bold text-foreground">
                        {conversation.visitor.name}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {msg.createdAt}
                      </span>
                    </div>
                    <div className="self-start rounded-2xl rounded-tl-xs px-4 py-3 bg-card border border-border text-sm font-medium text-foreground shadow-xs max-w-xl">
                      {msg.text}
                    </div>
                  </div>
                );
              }

              if (isAi) {
                const rawSources: GroundingSource[] =
                  msg.metadata?.sources ||
                  (msg.metadata?.retrievedChunks
                    ? msg.metadata.retrievedChunks
                        .filter((c) => c.status === "USED" || c.similarity >= 0.5)
                        .map((c) => ({
                          documentId: c.documentId,
                          documentName: c.documentName,
                          similarity: Math.round(c.similarity * 100),
                          snippet: c.excerpt,
                        }))
                    : []) ||
                  (msg.citation
                    ? [
                        {
                          documentId: msg.citation.documentId,
                          documentName: msg.citation.documentName,
                          similarity: msg.citation.similarity
                            ? Math.round(msg.citation.similarity * 100)
                            : undefined,
                        },
                      ]
                    : []);

                const sourcesMap = new Map<string, GroundingSource>();
                for (const s of rawSources) {
                  const key = s.documentName || s.documentId || "doc";
                  const existing = sourcesMap.get(key);
                  if (!existing || (s.similarity ?? 0) > (existing.similarity ?? 0)) {
                    sourcesMap.set(key, s);
                  }
                }
                const sources = Array.from(sourcesMap.values());

                return (
                  <div key={msg.id} className={cn("flex flex-col gap-2 my-3", entranceClass)}>
                    {msg.aiReasoning && (
                      <div className="w-full">
                        <AiReasoningCard reasoning={msg.aiReasoning} />
                      </div>
                    )}

                    <div className="relative flex items-start gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="rounded-2xl px-5 py-4 border border-border bg-card/90 backdrop-blur-sm text-xs text-foreground leading-relaxed shadow-xs space-y-3">
                          {/* Single consolidated AI Agent header */}
                          <div className="flex items-center justify-between gap-2 pb-2 border-b border-border/60">
                            <div className="flex items-center gap-1.5 font-semibold text-[11px] text-foreground min-w-0">
                              <Sparkles className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                              <span className="truncate">{msg.senderName || "Heyo AI Agent"}</span>
                              <span className="font-normal text-muted-foreground text-[10px] shrink-0">
                                · Grounded Synthesis
                              </span>
                            </div>
                            <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                              {msg.streaming ? "Streaming..." : msg.createdAt}
                            </span>
                          </div>

                          <p className="whitespace-pre-wrap leading-relaxed text-foreground">
                            {msg.text}
                            {msg.streaming && (
                              <span
                                className="inline-block w-1.5 h-3.5 bg-foreground/70 animate-pulse ml-1 align-middle rounded-[1px]"
                                aria-hidden="true"
                              />
                            )}
                          </p>

                          {/* Sleek neutral grounding source pills */}
                          {sources.length > 0 && (
                            <div className="pt-2.5 mt-2 border-t border-border/60 space-y-1.5">
                              <div className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                                <FileText className="h-3 w-3 shrink-0" />
                                <span>
                                  Grounding Sources ({sources.length} document
                                  {sources.length > 1 ? "s" : ""}):
                                </span>
                              </div>
                              <div className="flex items-center flex-wrap gap-1.5">
                                {sources.map((src, idx) => (
                                  <Tooltip key={`${src.documentId || src.documentName}_${idx}`}>
                                    <TooltipTrigger asChild>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setViewerTarget({
                                            id: src.documentId,
                                            fileName: src.documentName,
                                          })
                                        }
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-muted/60 hover:bg-muted border border-border/80 hover:border-foreground/30 active:scale-[0.97] transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] text-[11px] text-foreground font-mono cursor-pointer group"
                                      >
                                        <FileTypeIcon fileName={src.documentName} size="sm" />
                                        <span className="font-semibold text-foreground truncate max-w-[200px] group-hover:underline">
                                          {src.documentName}
                                        </span>
                                        {src.similarity !== undefined && (
                                          <span className="text-[10px] font-semibold text-foreground/80 bg-background/80 px-1.5 py-0.5 rounded border border-border tabular-nums">
                                            {src.similarity}% match
                                          </span>
                                        )}
                                      </button>
                                    </TooltipTrigger>
                                    <TooltipContent side="top" className="max-w-xs text-xs">
                                      <p className="font-semibold">
                                        Inspect chunks for {src.documentName}
                                      </p>
                                      {src.snippet && (
                                        <p className="text-[10px] opacity-80 mt-1 line-clamp-2">
                                          &ldquo;{src.snippet}...&rdquo;
                                        </p>
                                      )}
                                    </TooltipContent>
                                  </Tooltip>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      <ChatbotGlassAvatar size="md" className="mt-1 shrink-0" />
                    </div>
                  </div>
                );
              }

              if (isOperator) {
                const isPending = msg.status === "pending";
                const isFailed = msg.status === "failed";

                return (
                  <div key={msg.id} className={cn("flex flex-col items-end gap-1 my-3", entranceClass)}>
                    {/* Single consolidated Operator header */}
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground pr-1">
                      <User className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                      <span className="text-purple-600 dark:text-purple-400 font-semibold">
                        Operator (You)
                      </span>
                      <span>· {isPending ? "Sending..." : isFailed ? "Failed" : msg.createdAt}</span>
                    </div>

                    <div
                      className={cn(
                        "self-end rounded-2xl rounded-tr-xs px-4 py-3 text-xs leading-relaxed max-w-xl shadow-xs border transition-opacity duration-150",
                        isFailed
                          ? "bg-destructive/10 text-foreground border-destructive/50"
                          : "bg-primary text-primary-foreground border-primary/20",
                        isPending && "opacity-75"
                      )}
                    >
                      <p className="whitespace-pre-wrap">{msg.text}</p>
                    </div>

                    {isFailed && (
                      <div className="flex items-center gap-2 pr-1 pt-0.5 text-[11px] text-destructive">
                        <AlertCircle className="h-3 w-3" />
                        <span>Delivery failed</span>
                        {onRetryMessage && (
                          <button
                            type="button"
                            onClick={() => onRetryMessage(conversation.id, msg.id)}
                            className="inline-flex items-center gap-1 font-semibold underline hover:opacity-80 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Retry</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              }

              return null;
            })}

            {/* Visitor Typing Indicator */}
            {isVisitorTyping && (
              <div className="flex items-center gap-2.5 py-1.5 transition-opacity duration-150 starting:opacity-0">
                <VisitorAvatar
                  seed={conversation.visitor.avatarSeed}
                  name={conversation.visitor.name}
                  size="sm"
                />
                <div className="flex items-center gap-1.5 px-3 py-2 rounded-2xl rounded-bl-xs bg-muted/60 border border-border/70 text-foreground text-xs shadow-xs">
                  <span className="h-1.5 w-1.5 rounded-full bg-foreground/60 animate-bounce motion-reduce:animate-none [animation-delay:-0.3s]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-foreground/60 animate-bounce motion-reduce:animate-none [animation-delay:-0.15s]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-foreground/60 animate-bounce motion-reduce:animate-none" />
                  <span className="text-[11px] text-muted-foreground ml-1 font-medium">
                    {conversation.visitor.name} is typing...
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Floating Jump to latest pill when scrolled up */}
        {showJumpToLatest && (
          <button
            type="button"
            onClick={() => scrollToLatest(true)}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border bg-card/95 backdrop-blur-md text-foreground text-xs font-medium shadow-md hover:bg-muted active:scale-[0.97] transition-[opacity,transform,background-color] duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] starting:opacity-0 starting:translate-y-2 motion-reduce:starting:translate-y-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Jump to latest</span>
            <ArrowDown className="h-3 w-3" />
          </button>
        )}
      </div>

      {/* 3. Composer / Resolved Lock Bar */}
      <div className="p-4 border-t border-border bg-card/80 backdrop-blur-md shrink-0">
        {isClosed ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-muted/40 px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="font-medium text-foreground truncate">
                Resolved — Reopen to reply
              </span>
            </div>
            {onReopen && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onReopen(conversation.id)}
                className="h-8 px-3 rounded-full text-xs font-semibold shrink-0 cursor-pointer"
              >
                Reopen conversation
              </Button>
            )}
          </div>
        ) : (
          <div className="relative rounded-2xl border border-border bg-background p-3 focus-within:ring-2 focus-within:ring-ring focus-within:border-transparent transition-[box-shadow,border-color] duration-150 shadow-xs">
            <Textarea
              value={inputText}
              onChange={(e) => {
                const value = e.target.value;
                const convId = conversation.id;
                setDraftsByConv((prev) => ({ ...prev, [convId]: value }));
                onOperatorTyping?.();
              }}
              onKeyDown={handleKeyDown}
              placeholder="Reply to the visitor..."
              className="w-full resize-none border-0 bg-transparent text-xs text-foreground p-1 focus-visible:ring-0 min-h-[50px] max-h-32 placeholder:text-muted-foreground shadow-none"
            />

            <div className="flex items-center justify-between pt-2 border-t border-border/60">
              <span className="text-[11px] text-muted-foreground">
                Sending a reply takes over from the AI Agent.
              </span>

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground font-mono hidden sm:inline">
                  ⌘ Enter
                </span>
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={!inputText.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100 transition-[opacity,background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] shadow-xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Send</span>
                  <Send className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Document Chunk Viewer Modal */}
      {workspaceId && (
        <DocumentChunkViewerDialog
          open={!!viewerTarget}
          onOpenChange={(open) => {
            if (!open) setViewerTarget(null);
          }}
          workspaceId={workspaceId}
          documentId={viewerTarget?.id}
          fileName={viewerTarget?.fileName}
        />
      )}
    </div>
  );
}
