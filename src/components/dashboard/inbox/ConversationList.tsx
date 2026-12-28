"use client";

import React, { useEffect, useLayoutEffect, useRef, useState, memo } from "react";
import { Search, Check, X, Inbox, ExternalLink } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { VisitorAvatar } from "./VisitorAvatar";
import { ConversationItem, FilterTab } from "./types";
import { cn } from "@/lib/utils";

interface ConversationListProps {
  conversations: ConversationItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onResolveDirectly: (id: string, e: React.MouseEvent) => void;
  onDismissDirectly?: (id: string, e: React.MouseEvent) => void;
  activeFilter: FilterTab;
  onFilterChange: (filter: FilterTab) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  counts: {
    all: number;
    waiting: number;
    ai: number;
    you: number;
    closed: number;
  };
  isLoading?: boolean;
  pulsingIds?: Record<string, boolean>;
}

interface ConversationRowProps {
  item: ConversationItem;
  isSelected: boolean;
  isPulsing: boolean;
  onSelect: (id: string) => void;
  onResolveDirectly: (id: string, e: React.MouseEvent) => void;
}

const ConversationRow = memo(function ConversationRow({
  item,
  isSelected,
  isPulsing,
  onSelect,
  onResolveDirectly,
}: ConversationRowProps) {
  const visitorMessage =
    item.messages.find((m) => m.sender === "visitor")?.text || item.lastMessageSnippet;
  const isResolved = item.status === "CLOSED" || (item.status as string) === "RESOLVED";

  return (
    <div
      style={{ contentVisibility: "auto", containIntrinsicSize: "auto 76px" }}
      className={cn(
        "relative group border-b border-border/40 select-none transition-[background-color,border-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]",
        isSelected
          ? "bg-blue-500/10 dark:bg-blue-950/40 border-l-3 border-l-blue-600 shadow-xs"
          : "bg-transparent hover:bg-muted/40 border-l-3 border-l-transparent",
        isPulsing && "heyo-waiting-pulse-once"
      )}
    >
      <button
        type="button"
        onClick={() => onSelect(item.id)}
        aria-current={isSelected ? "true" : undefined}
        className="w-full text-left p-3.5 flex items-start gap-3 cursor-pointer active:scale-[0.995] transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className="relative shrink-0">
          <VisitorAvatar
            seed={item.visitor.avatarSeed}
            name={item.visitor.name}
            size="md"
            className="mt-0.5"
          />
          {Boolean(item.unreadCount && item.unreadCount > 0 && !isSelected) && (
            <span
              className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-blue-600 ring-2 ring-background"
              title="Unread message"
            />
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-semibold text-xs text-foreground truncate">
              {item.visitor.name}
            </span>

            <span
              className={cn(
                "text-[11px] text-muted-foreground font-medium shrink-0 tabular-nums",
                !isResolved && "group-hover:opacity-0 group-focus-within:opacity-0 transition-opacity duration-150"
              )}
            >
              {item.relativeTime}
            </span>
          </div>

          <p className="text-[12px] text-foreground font-medium line-clamp-1 leading-snug">
            {visitorMessage}
          </p>

          <div className="pt-0.5 flex items-center flex-wrap gap-1.5">
            {item.status === "WAITING_HUMAN" && (
              <div className="inline-flex items-center gap-1.5 text-[11px]">
                <Badge variant="waiting" className="text-[10px] py-0 px-2 rounded-full">
                  Waiting
                </Badge>
                {item.handoffReason && (
                  <span className="text-muted-foreground text-[11px] truncate max-w-[170px]">
                    {item.handoffReason}
                  </span>
                )}
              </div>
            )}

            {item.status === "AI_ANSWERING" && (
              <Badge variant="agent" className="text-[10px] py-0 px-2 rounded-full">
                AI Agent
              </Badge>
            )}

            {item.status === "HUMAN_ACTIVE" && (
              <div className="inline-flex items-center gap-1.5 text-[11px]">
                <Badge variant="operator" className="text-[10px] py-0 px-2 rounded-full">
                  You
                </Badge>
                <span className="text-muted-foreground text-[11px]">Operator replying</span>
              </div>
            )}

            {isResolved && (
              <Badge variant="closed" className="text-[10px] py-0 px-2 rounded-full">
                Resolved
              </Badge>
            )}
          </div>
        </div>
      </button>

      {!isResolved && (
        <div className="absolute right-3 top-3 z-10 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto transition-opacity duration-150">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={(e) => onResolveDirectly(item.id, e)}
                className="h-6 w-6 rounded-md flex items-center justify-center text-muted-foreground hover:text-emerald-600 bg-background/95 border border-border/80 active:scale-95 transition-[transform,color,border-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] cursor-pointer shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Quick resolve conversation"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">Quick resolve conversation</TooltipContent>
          </Tooltip>
        </div>
      )}
    </div>
  );
});

function ConversationSkeletonRows() {
  return (
    <div className="divide-y divide-border/40" aria-label="Loading conversations">
      {Array.from({ length: 6 }).map((_, idx) => (
        <div key={idx} className="p-3.5 flex items-start gap-3">
          <div className="h-9 w-9 rounded-full bg-muted/80 shrink-0 mt-0.5 animate-pulse" />
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="h-3 w-24 rounded bg-muted/80 animate-pulse" />
              <div className="h-2.5 w-10 rounded bg-muted/60 animate-pulse" />
            </div>
            <div className="h-3 w-4/5 rounded bg-muted/70 animate-pulse" />
            <div className="h-4 w-16 rounded-full bg-muted/60 animate-pulse" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ConversationList({
  conversations,
  selectedId,
  onSelect,
  onResolveDirectly,
  activeFilter,
  onFilterChange,
  searchQuery,
  onSearchChange,
  counts,
  isLoading = false,
  pulsingIds,
}: ConversationListProps) {
  const tabContainerRef = useRef<HTMLDivElement>(null);
  const tabButtonRefs = useRef<Record<FilterTab, HTMLButtonElement | null>>({
    all: null,
    waiting: null,
    ai: null,
    you: null,
    closed: null,
  });
  const [clipPath, setClipPath] = useState<string>("inset(0 100% 0 0 round 9999px)");
  const [hasMeasuredTabs, setHasMeasuredTabs] = useState(false);

  // Arrow key up/down list navigation
  useEffect(() => {
    const handleListKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "TEXTAREA"
      ) {
        return;
      }

      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        const currentIndex = conversations.findIndex((c) => c.id === selectedId);
        if (currentIndex < conversations.length - 1) {
          const nextConv = conversations[currentIndex + 1];
          if (nextConv) onSelect(nextConv.id);
        }
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        const currentIndex = conversations.findIndex((c) => c.id === selectedId);
        if (currentIndex > 0) {
          const prevConv = conversations[currentIndex - 1];
          if (prevConv) onSelect(prevConv.id);
        }
      }
    };

    window.addEventListener("keydown", handleListKeyDown);
    return () => window.removeEventListener("keydown", handleListKeyDown);
  }, [conversations, selectedId, onSelect]);

  // Measure active filter tab bounds for GPU clip-path pill animation
  useLayoutEffect(() => {
    const updateClip = () => {
      const container = tabContainerRef.current;
      const activeEl = tabButtonRefs.current[activeFilter];
      if (!container || !activeEl) return;

      const totalWidth = container.scrollWidth;
      if (totalWidth <= 0) return;

      const left = activeEl.offsetLeft;
      const right = Math.max(0, totalWidth - (left + activeEl.offsetWidth));
      setClipPath(`inset(0 ${right}px 0 ${left}px round 9999px)`);
      setHasMeasuredTabs(true);
    };

    updateClip();

    const container = tabContainerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateClip);
    observer.observe(container);
    return () => observer.disconnect();
  }, [activeFilter, counts.waiting]);

  const FILTER_TABS: Array<{ id: FilterTab; label: string; count?: number }> = [
    { id: "all", label: "All open" },
    { id: "waiting", label: "Waiting", count: counts.waiting },
    { id: "ai", label: "AI Agent" },
    { id: "you", label: "You" },
    { id: "closed", label: "Resolved" },
  ];

  return (
    <div className="flex flex-col h-full bg-background border-r border-border select-none">
      <style>{`
        @keyframes heyo-waiting-ring {
          0% {
            box-shadow: inset 0 0 0 1.5px rgba(37, 99, 235, 0.7);
            background-color: rgba(37, 99, 235, 0.1);
          }
          100% {
            box-shadow: inset 0 0 0 1.5px rgba(37, 99, 235, 0);
            background-color: transparent;
          }
        }
        .heyo-waiting-pulse-once {
          animation: heyo-waiting-ring 1.2s cubic-bezier(0.23, 1, 0.32, 1) 1;
        }
        @media (prefers-reduced-motion: reduce) {
          .heyo-waiting-pulse-once {
            animation: none;
          }
        }
      `}</style>

      {/* Top Header / Inbox Title & Filter Tabs */}
      <div className="p-4 border-b border-border space-y-3 shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-tight text-foreground">Inbox</h2>
            <Badge variant="waiting" className="rounded-full text-xs font-semibold px-2 py-0.5 tabular-nums">
              {counts.waiting} waiting
            </Badge>
          </div>

          <span className="text-[11px] font-mono text-muted-foreground hidden sm:inline tabular-nums">
            {conversations.length} total
          </span>
        </div>

        {/* Sliding clip-path pill filter tabs */}
        <div className="overflow-x-auto pb-0.5 scrollbar-none">
          <div
            ref={tabContainerRef}
            role="tablist"
            aria-label="Conversation filters"
            className="relative inline-flex min-w-full items-center gap-1 text-xs font-medium"
          >
            {FILTER_TABS.map((tab) => {
              const isActive = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabButtonRefs.current[tab.id] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onFilterChange(tab.id)}
                  className={cn(
                    "inline-flex items-center justify-center whitespace-nowrap px-3 py-1 rounded-full text-xs font-medium transition-colors duration-150 cursor-pointer shrink-0 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    !hasMeasuredTabs && isActive
                      ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 shadow-xs"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/70"
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span className="text-[11px] opacity-80 font-mono ml-1 tabular-nums">
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Active clipped pill overlay for seamless GPU text + background cross-cut */}
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute inset-0 flex items-center gap-1 motion-reduce:transition-none",
                !hasMeasuredTabs && "opacity-0"
              )}
              style={{
                clipPath,
                transition: "clip-path 220ms cubic-bezier(0.77, 0, 0.175, 1)",
              }}
            >
              {FILTER_TABS.map((tab) => (
                <span
                  key={tab.id}
                  className="inline-flex items-center justify-center whitespace-nowrap px-3 py-1 rounded-full text-xs font-medium bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 shadow-xs shrink-0"
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span className="text-[11px] opacity-85 font-mono ml-1 tabular-nums">
                      {tab.count}
                    </span>
                  )}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Search input */}
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search visitors and messages..."
            aria-label="Search visitors and conversations"
            className="pl-9 pr-8 h-9 text-xs rounded-full bg-muted/40 border-border focus-visible:bg-background placeholder:text-muted-foreground"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="absolute right-2.5 top-2.5 h-4 w-4 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Conversations Scrollable List */}
      <ScrollArea className="flex-1">
        {isLoading ? (
          <ConversationSkeletonRows />
        ) : conversations.length === 0 ? (
          searchQuery || activeFilter !== "all" ? (
            <div className="p-8 text-center text-xs text-muted-foreground space-y-2">
              <p className="font-medium text-foreground">No matching conversations</p>
              <p className="text-[11px]">Try selecting another tab or clear your search.</p>
            </div>
          ) : (
            <div className="p-6 text-center space-y-3.5 flex flex-col items-center justify-center h-full min-h-[300px]">
              <div className="h-12 w-12 rounded-2xl bg-muted/60 border border-border/80 flex items-center justify-center text-muted-foreground shadow-xs">
                <Inbox className="h-6 w-6 text-neutral-400 dark:text-neutral-500" />
              </div>
              <div className="space-y-1 max-w-[220px]">
                <p className="font-semibold text-foreground text-sm">Inbox is empty</p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  When visitors send a message via your widget, conversations will appear here in real time.
                </p>
              </div>
              {process.env.NODE_ENV === "development" && (
                <Button asChild size="sm" variant="outline" className="text-xs gap-1.5 shadow-xs cursor-pointer">
                  <a href="http://localhost:5000" target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-3.5 w-3.5 text-primary" />
                    <span>Open External Test Site</span>
                  </a>
                </Button>
              )}
            </div>
          )
        ) : (
          <div>
            {conversations.map((item) => (
              <ConversationRow
                key={item.id}
                item={item}
                isSelected={item.id === selectedId}
                isPulsing={Boolean(pulsingIds?.[item.id])}
                onSelect={onSelect}
                onResolveDirectly={onResolveDirectly}
              />
            ))}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}
