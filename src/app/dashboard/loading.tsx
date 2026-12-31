import React from "react";

export default function DashboardLoading() {
  return (
    <div
      className="h-full w-full overflow-y-auto p-4 sm:p-6 md:p-8"
      aria-busy="true"
      aria-label="Loading Workspace Overview"
    >
      <div className="space-y-8 max-w-7xl mx-auto pb-16">
        {/* Header Banner Skeleton */}
        <div className="rounded-2xl border border-border bg-card/80 p-6 md:p-7 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-2.5 flex-1">
              <div className="h-3.5 w-44 rounded-md bg-muted/70 animate-pulse" />
              <div className="h-8 w-72 max-w-full rounded-lg bg-muted/70 animate-pulse" />
              <div className="h-4 w-full max-w-xl rounded-md bg-muted/50 animate-pulse" />
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="h-8 w-40 rounded-xl bg-muted/60 animate-pulse" />
              <div className="h-8 w-44 rounded-xl bg-muted/60 animate-pulse" />
            </div>
          </div>
        </div>

        {/* 4-column KPI Grid Skeleton */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="rounded-2xl border border-border bg-card/80 p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="h-3.5 w-28 rounded bg-muted/70 animate-pulse" />
                <div className="h-8 w-8 rounded-xl bg-muted/60 animate-pulse" />
              </div>
              <div className="h-8 w-24 rounded-lg bg-muted/70 animate-pulse" />
              <div className="pt-2 border-t border-border/50 flex items-center justify-between">
                <div className="h-3 w-20 rounded bg-muted/50 animate-pulse" />
                <div className="h-4 w-16 rounded-full bg-muted/60 animate-pulse" />
              </div>
            </div>
          ))}
        </div>

        {/* Config Panel + Live Simulator Split Skeleton */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-6">
            <div className="rounded-2xl border border-border bg-card/80 p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="h-7 w-7 rounded-lg bg-muted/70 animate-pulse" />
                <div className="space-y-1.5">
                  <div className="h-4 w-36 rounded bg-muted/70 animate-pulse" />
                  <div className="h-3 w-64 rounded bg-muted/50 animate-pulse" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="h-9 rounded-lg bg-muted/60 animate-pulse" />
                <div className="h-9 rounded-lg bg-muted/60 animate-pulse" />
              </div>
              <div className="h-9 rounded-lg bg-muted/60 animate-pulse" />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-20 rounded-xl bg-muted/50 animate-pulse"
                  />
                ))}
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-card/80 p-6 space-y-3">
              <div className="h-4 w-48 rounded bg-muted/70 animate-pulse" />
              <div className="h-14 rounded-xl bg-muted/50 animate-pulse" />
              <div className="h-14 rounded-xl bg-muted/50 animate-pulse" />
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-border bg-card/80 min-h-[580px] p-4 flex flex-col justify-between">
              <div className="h-10 rounded-xl bg-muted/60 animate-pulse" />
              <div className="ml-auto w-full sm:w-[360px] h-[460px] rounded-2xl border border-border bg-muted/40 animate-pulse" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
