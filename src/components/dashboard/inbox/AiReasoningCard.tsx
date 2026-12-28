"use client";

import React, { useState } from "react";
import { Sparkles, ChevronDown } from "lucide-react";
import { AiReasoning } from "./types";
import { cn } from "@/lib/utils";

interface AiReasoningCardProps {
  reasoning: AiReasoning;
}

export function AiReasoningCard({ reasoning }: AiReasoningCardProps) {
  const [isOpen, setIsOpen] = useState(true);

  return (
    <div className="w-full my-3 rounded-2xl border border-amber-500/30 dark:border-amber-500/25 bg-amber-500/5 dark:bg-amber-950/20 overflow-hidden text-xs shadow-xs transition-colors duration-150">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-amber-500/10 transition-colors duration-150 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-5 w-5 rounded-md bg-amber-500/20 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <span className="font-bold text-foreground text-xs truncate">
            Heyo AI Agent · Autonomous Reasoning
          </span>
          <span className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-amber-500/20 text-amber-700 dark:text-amber-300 font-semibold shrink-0">
            Step 3
          </span>
        </div>
        <ChevronDown
          className={cn(
            "h-4 w-4 text-muted-foreground shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
            isOpen && "rotate-180"
          )}
        />
      </button>

      {/* Smooth GPU-friendly grid-row accordion */}
      <div
        className="grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
        style={{
          gridTemplateRows: isOpen ? "1fr" : "0fr",
          opacity: isOpen ? 1 : 0,
        }}
        aria-hidden={!isOpen}
      >
        <div className="overflow-hidden">
          <div className="px-4 pb-4 pt-1 space-y-3.5 border-t border-amber-500/20 dark:border-amber-500/15">
            <div className="space-y-1 pt-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-background border border-border text-foreground font-mono">
                  {reasoning.classificationLabel}
                </span>
                <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Cosine &ge; {reasoning.bestMatchThreshold.toFixed(2)} Grounded
                </span>
              </div>
              <h4 className="text-xs font-bold text-foreground pt-0.5">
                {reasoning.statusBadge}
              </h4>
              <p className="text-[11px] text-muted-foreground leading-normal">
                {reasoning.thresholdNote}
              </p>
            </div>

            <div className="space-y-2 p-3 rounded-xl bg-background/60 dark:bg-black/30 border border-border/80">
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground font-mono pb-1 border-b border-border/50">
                Vector Retrieval Telemetry (pgvector 384d)
              </div>
              {reasoning.retrievedChunks.map((chunk, idx) => {
                const isUsed = chunk.status === "USED";
                const clampedSimilarity = Math.max(0, Math.min(1, chunk.similarity));

                return (
                  <div
                    key={idx}
                    className="grid grid-cols-12 items-center gap-2 text-xs py-1"
                  >
                    <span className="col-span-5 font-mono text-[11px] text-foreground truncate font-medium">
                      {chunk.documentName}
                    </span>

                    <div className="col-span-4 flex items-center gap-2">
                      <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className={cn(
                            "h-full w-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
                            isUsed ? "bg-amber-500 dark:bg-amber-400" : "bg-muted-foreground/30"
                          )}
                          style={{ transform: `scaleX(${clampedSimilarity})` }}
                        />
                      </div>
                      <span className="font-mono text-[10px] text-muted-foreground shrink-0 tabular-nums">
                        {chunk.similarity.toFixed(2)}
                      </span>
                    </div>

                    <div className="col-span-3 text-right">
                      <span
                        className={cn(
                          "text-[10px] font-mono uppercase px-1.5 py-0.5 rounded",
                          isUsed
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-semibold"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        {isUsed ? "Grounded" : `Below ${reasoning.bestMatchThreshold.toFixed(2)}`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-2 border-t border-amber-500/20 text-[10px] text-muted-foreground font-mono flex items-center justify-between flex-wrap gap-2">
              <span>{reasoning.modelsUsed} · Groq LPU</span>
              <span className="tabular-nums">
                First token {(reasoning.latencyFirstWordMs / 1000).toFixed(1)}s · Done in{" "}
                {reasoning.latencyTotalSeconds}s · {reasoning.tokensIn.toLocaleString()} in /{" "}
                {reasoning.tokensOut} out
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
