"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Sparkles,
  Zap,
  ShieldAlert,
  MessageSquare,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useDashboardOptional } from "@/components/dashboard/DashboardContext";
import { orpc } from "@/lib/orpc";
import { cn } from "@/lib/utils";

interface KpiMetricsGridProps {
  workspaceId?: string;
}

interface KpiMetricsState {
  totalCount: number;
  activeCount: number;
  aiCount: number;
  waitingCount: number;
  resolvedCount: number;
  deflectedCount: number;
  deflectionRate: number | null;
  isLoaded: boolean;
}

const INITIAL_METRICS: KpiMetricsState = {
  totalCount: 0,
  activeCount: 0,
  aiCount: 0,
  waitingCount: 0,
  resolvedCount: 0,
  deflectedCount: 0,
  deflectionRate: null,
  isLoaded: false,
};

export function KpiMetricsGrid({ workspaceId }: KpiMetricsGridProps) {
  const dashboard = useDashboardOptional();
  const metricsRevision = dashboard?.metricsRevision ?? 0;

  const [metrics, setMetrics] = useState<KpiMetricsState>(INITIAL_METRICS);
  const [isUpdating, setIsUpdating] = useState(false);
  const hasLoadedOnceRef = useRef(false);

  useEffect(() => {
    if (!workspaceId) return;
    let mounted = true;

    if (hasLoadedOnceRef.current) {
      setIsUpdating(true);
    }

    orpc.conversation
      .listConversations({ workspaceId })
      .then((convs) => {
        if (!mounted || !convs) return;

        const totalCount = convs.length;
        const aiCount = convs.filter((c) => c.status === "AI_ANSWERING").length;
        const waitingCount = convs.filter((c) => c.status === "WAITING_HUMAN").length;
        const operatorCount = convs.filter(
          (c) => c.status === "OPERATOR_ANSWERED"
        ).length;
        const resolvedCount = convs.filter((c) => c.status === "RESOLVED").length;
        const activeCount = totalCount - resolvedCount;

        const deflectedCount = Math.max(
          0,
          totalCount - waitingCount - operatorCount
        );
        const deflectionRate =
          totalCount > 0
            ? Math.max(
                0,
                Math.min(100, Math.round((deflectedCount / totalCount) * 1000) / 10)
              )
            : null;

        hasLoadedOnceRef.current = true;
        setMetrics({
          totalCount,
          activeCount,
          aiCount,
          waitingCount,
          resolvedCount,
          deflectedCount,
          deflectionRate,
          isLoaded: true,
        });
      })
      .catch((err) => {
        console.error("[KpiMetricsGrid] Failed to fetch stats:", err);
        if (mounted && !hasLoadedOnceRef.current) {
          setMetrics((prev) => ({ ...prev, isLoaded: true }));
        }
      })
      .finally(() => {
        if (mounted) {
          setIsUpdating(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [workspaceId, metricsRevision]);

  const cardClassName =
    "rounded-2xl border-border bg-card/80 backdrop-blur-sm shadow-xs transition-[border-color,box-shadow] duration-200 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] hover:border-border/80 hover:shadow-md";

  const valueFadeClass = cn(
    "transition-opacity duration-200 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)]",
    isUpdating ? "opacity-65" : "opacity-100"
  );

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {/* 1. AI Deflection Rate */}
      <Card className={cardClassName}>
        <CardContent className="p-5 space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium">AI Deflection Rate</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Sparkles className="h-4 w-4" />
            </div>
          </div>

          {!metrics.isLoaded ? (
            <div className="space-y-2.5 pt-0.5">
              <div className="h-9 w-24 rounded-lg bg-muted/70 animate-pulse" />
              <div className="h-4 w-full rounded bg-muted/50 animate-pulse" />
            </div>
          ) : (
            <div className={cn("space-y-2", valueFadeClass)}>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-extrabold tracking-tight text-foreground font-mono tabular-nums">
                  {metrics.deflectionRate !== null
                    ? `${metrics.deflectionRate.toFixed(1)}%`
                    : "—"}
                </span>
                <span className="text-xs text-muted-foreground font-mono tabular-nums">
                  {metrics.totalCount > 0
                    ? `${metrics.deflectedCount}/${metrics.totalCount} handled`
                    : "No chats yet"}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/50">
                <span>Target: &ge; 55%</span>
                <Badge
                  variant="outline"
                  className={cn(
                    "text-[10px] font-medium",
                    metrics.deflectionRate === null
                      ? "border-border text-muted-foreground bg-muted/40"
                      : metrics.deflectionRate >= 55
                      ? "border-emerald-500/30 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10"
                      : "border-amber-500/30 text-amber-600 dark:text-amber-400 bg-amber-500/10"
                  )}
                >
                  {metrics.deflectionRate === null
                    ? "Awaiting traffic"
                    : metrics.deflectionRate >= 55
                    ? "Above target"
                    : "Below target"}
                </Badge>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 2. First Response Time (FRT) */}
      <Card className={cardClassName}>
        <CardContent className="p-5 space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium">First Response Time (FRT)</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <Zap className="h-4 w-4" />
            </div>
          </div>

          {!metrics.isLoaded ? (
            <div className="space-y-2.5 pt-0.5">
              <div className="h-9 w-36 rounded-lg bg-muted/70 animate-pulse" />
              <div className="h-4 w-full rounded bg-muted/50 animate-pulse" />
            </div>
          ) : (
            <div className={cn("space-y-2", valueFadeClass)}>
              <div className="flex items-baseline gap-2">
                <span className="text-lg font-bold tracking-tight text-foreground">
                  Telemetry pending
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/50">
                <span>Target: &lt; 800ms TTFT</span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  Groq LPU
                </span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3. Step 3 Off-Topic Declinations */}
      <Card className={cardClassName}>
        <CardContent className="p-5 space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium">Step 3 Intent Guardrail</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
              <ShieldAlert className="h-4 w-4" />
            </div>
          </div>

          {!metrics.isLoaded ? (
            <div className="space-y-2.5 pt-0.5">
              <div className="h-9 w-36 rounded-lg bg-muted/70 animate-pulse" />
              <div className="h-4 w-full rounded bg-muted/50 animate-pulse" />
            </div>
          ) : (
            <div className={cn("space-y-2", valueFadeClass)}>
              <div className="flex items-baseline gap-2">
                <span className="text-lg font-bold tracking-tight text-foreground">
                  Telemetry pending
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/50">
                <span className="truncate">Pre-retrieval off-topic gate</span>
                <span className="font-mono text-[10px] text-muted-foreground shrink-0">
                  llama-3.1-8b
                </span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 4. Active Conversations */}
      <Card className={cardClassName}>
        <CardContent className="p-5 space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium">Active Conversations</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <MessageSquare className="h-4 w-4" />
            </div>
          </div>

          {!metrics.isLoaded ? (
            <div className="space-y-2.5 pt-0.5">
              <div className="h-9 w-16 rounded-lg bg-muted/70 animate-pulse" />
              <div className="h-4 w-full rounded bg-muted/50 animate-pulse" />
            </div>
          ) : (
            <div className={cn("space-y-2", valueFadeClass)}>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-extrabold tracking-tight text-foreground font-mono tabular-nums">
                  {metrics.activeCount}
                </span>
                <span className="text-xs text-muted-foreground">
                  {metrics.activeCount === 1 ? "open thread" : "total active"}
                </span>
              </div>
              <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-1 border-t border-border/50 tabular-nums">
                <span className="flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                  {metrics.aiCount} AI Agent
                </span>
                <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                  {metrics.waitingCount} Waiting
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/50" />
                  {metrics.resolvedCount} Resolved
                </span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
