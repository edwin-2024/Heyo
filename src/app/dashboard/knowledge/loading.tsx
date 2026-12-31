import React from "react";

export default function KnowledgeLoading() {
  return (
    <div
      className="h-full w-full overflow-y-auto p-4 sm:p-6 md:p-8"
      aria-busy="true"
      aria-label="Loading Knowledge Base"
    >
      <div className="max-w-6xl mx-auto space-y-6 pb-12">
        {/* Header Banner Skeleton */}
        <div className="rounded-2xl border border-border bg-card/80 p-6 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-2 flex-1">
              <div className="flex items-center gap-2">
                <div className="h-5 w-40 rounded-md bg-muted/70 animate-pulse" />
                <div className="h-4 w-28 rounded bg-muted/50 animate-pulse" />
              </div>
              <div className="h-7 w-72 max-w-full rounded-lg bg-muted/70 animate-pulse" />
              <div className="h-4 w-full max-w-xl rounded bg-muted/50 animate-pulse" />
            </div>
            <div className="h-16 w-48 rounded-xl bg-muted/60 animate-pulse shrink-0" />
          </div>
        </div>

        {/* Knowledge Base Card Skeleton */}
        <div className="rounded-2xl border border-border bg-card/80 overflow-hidden">
          <div className="p-6 border-b border-border/60 bg-muted/20 flex items-center justify-between">
            <div className="space-y-1.5">
              <div className="h-5 w-52 rounded bg-muted/70 animate-pulse" />
              <div className="h-3.5 w-80 max-w-full rounded bg-muted/50 animate-pulse" />
            </div>
            <div className="h-7 w-20 rounded-md bg-muted/60 animate-pulse" />
          </div>

          <div className="p-6 space-y-4">
            <div className="h-36 rounded-xl border-2 border-dashed border-border/80 bg-muted/20 animate-pulse" />

            <div className="space-y-2 pt-2">
              {Array.from({ length: 4 }).map((_, index) => (
                <div
                  key={index}
                  className="flex items-center justify-between p-3 rounded-xl border border-border/80 bg-card gap-3"
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div className="h-8 w-8 rounded-lg bg-muted/70 animate-pulse shrink-0" />
                    <div className="space-y-1.5 flex-1">
                      <div className="h-3.5 w-48 max-w-full rounded bg-muted/70 animate-pulse" />
                      <div className="h-2.5 w-32 rounded bg-muted/50 animate-pulse" />
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="h-5 w-16 rounded-full bg-muted/60 animate-pulse" />
                    <div className="h-7 w-7 rounded-md bg-muted/50 animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
