"use client";

import React from "react";
import { ShieldCheck, Database, Radio, ArrowRight } from "lucide-react";

interface AuthShowcasePanelProps {
  contextLabel?: string;
}

export function AuthShowcasePanel({
  contextLabel = "WORKSPACE ARCHITECTURE",
}: AuthShowcasePanelProps) {
  return (
    <div className="hidden lg:flex w-1/2 relative bg-muted/35 dark:bg-zinc-950/90 border-l border-border p-10 xl:p-12 flex-col justify-between overflow-hidden">
      {/* Subtle monochrome ambient lighting */}
      <div
        className="pointer-events-none absolute -top-24 right-0 h-80 w-80 rounded-full bg-foreground/[0.04] blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-24 left-0 h-80 w-80 rounded-full bg-foreground/[0.03] blur-3xl"
        aria-hidden="true"
      />

      {/* Top Metadata Strip */}
      <div className="relative z-10 flex items-center justify-between gap-4">
        <span className="text-[10px] font-pixel tracking-widest text-muted-foreground uppercase">
          // {contextLabel}
        </span>
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1 backdrop-blur-md">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          <span className="text-[11px] font-mono text-muted-foreground">
            &lt;800ms TTFT · Groq LPU
          </span>
        </div>
      </div>

      {/* Center Editorial Liquid-Glass Trace Card */}
      <div className="relative z-10 my-auto py-8">
        <div className="mx-auto max-w-md space-y-5">
          <div className="space-y-2">
            <h2 className="text-2xl font-medium tracking-tight text-foreground leading-snug">
              Deterministic guardrails,{" "}
              <span className="font-serif italic text-[1.08em] text-muted-foreground font-normal">
                instant
              </span>{" "}
              Operator handoff.
            </h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Every Visitor message runs through Heyo&apos;s 3-step pipeline before touching vector retrieval or generating an AI Agent reply.
            </p>
          </div>

          <div className="relative rounded-2xl border border-border bg-card/90 backdrop-blur-2xl p-5 shadow-2xl overflow-hidden space-y-3">
            {/* Liquid-metal top edge reflection */}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-foreground/25 to-transparent"
              aria-hidden="true"
            />

            <div className="flex items-center justify-between pb-3 border-b border-border/80">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
                  <svg
                    className="w-3.5 h-3.5 fill-current"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <g transform="rotate(-30 12 12)">
                      <circle cx="7.3" cy="3.2" r="1.45" />
                      <rect x="5.5" y="4.7" width="3.6" height="14.6" rx="1.8" />
                      <rect x="14.9" y="4.7" width="3.6" height="14.6" rx="1.8" />
                      <circle cx="16.7" cy="20.8" r="1.45" />
                    </g>
                  </svg>
                </div>
                <div>
                  <div className="text-xs font-semibold text-foreground">
                    Live Guardrail Trace
                  </div>
                  <div className="text-[10px] text-muted-foreground font-mono">
                    Conversation · Step 3 → Vector 384d → Handoff
                  </div>
                </div>
              </div>
              <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                Grounded
              </span>
            </div>

            {/* Step 1 */}
            <div className="rounded-xl border border-border/70 bg-background/60 p-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                  <ShieldCheck className="h-3.5 w-3.5 text-foreground" />
                  01 · Step 3 Intent Classifier
                </span>
                <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                  ON_TOPIC
                </span>
              </div>
              <p className="text-xs text-foreground/90 leading-relaxed">
                Screens 3 Conversation turns via{" "}
                <code className="font-mono text-[11px] bg-muted px-1 py-0.5 rounded">
                  llama-3.1-8b-instant
                </code>{" "}
                to block off-topic prompts pre-retrieval.
              </p>
            </div>

            {/* Step 2 */}
            <div className="rounded-xl border border-border/70 bg-background/60 p-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                  <Database className="h-3.5 w-3.5 text-foreground" />
                  02 · pgvector 384d Retrieval
                </span>
                <span className="text-[10px] font-mono text-foreground">
                  0.86 ≥ 0.65
                </span>
              </div>
              <p className="text-xs text-foreground/90 leading-relaxed">
                Matches top{" "}
                <code className="font-mono text-[11px] bg-muted px-1 py-0.5 rounded">
                  DocumentChunk
                </code>{" "}
                vectors inside Neon Postgres isolated to your Workspace.
              </p>
            </div>

            {/* Step 3 */}
            <div className="rounded-xl border border-border/70 bg-background/60 p-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                  <Radio className="h-3.5 w-3.5 text-foreground" />
                  03 · AI Agent / Handoff Gate
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-muted-foreground">
                  <span>WAITING_HUMAN</span>
                  <ArrowRight className="h-3 w-3" />
                </span>
              </div>
              <p className="text-xs text-foreground/90 leading-relaxed">
                Streams cited answers via WebSockets or transitions cleanly to an Operator when confidence falls below{" "}
                <code className="font-mono text-[11px] bg-muted px-1 py-0.5 rounded">
                  0.65
                </code>
                .
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Capabilities Footer */}
      <div className="relative z-10 flex items-center justify-between gap-4 border-t border-border/60 pt-4 text-[11px] text-muted-foreground font-mono">
        <span>Neon Postgres + pgvector 384d</span>
        <span>PartyKit Edge WebSockets</span>
      </div>
    </div>
  );
}
