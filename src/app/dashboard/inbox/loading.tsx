import React from "react";

export default function InboxLoading() {
  return (
    <div
      className="h-full w-full flex overflow-hidden bg-background"
      aria-busy="true"
      aria-label="Loading Live Conversation Inbox"
    >
      {/* Left Conversation List Column */}
      <div className="w-full lg:w-[28%] lg:min-w-[280px] border-r border-border flex flex-col h-full">
        <div className="p-4 border-b border-border space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="h-6 w-16 rounded-md bg-muted/70 animate-pulse" />
              <div className="h-5 w-20 rounded-full bg-muted/60 animate-pulse" />
            </div>
            <div className="h-4 w-12 rounded bg-muted/50 animate-pulse" />
          </div>
          <div className="flex items-center gap-1.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-7 w-16 rounded-full bg-muted/60 animate-pulse"
              />
            ))}
          </div>
          <div className="h-9 w-full rounded-full bg-muted/50 animate-pulse" />
        </div>

        <div className="flex-1 divide-y divide-border/40 overflow-hidden">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="p-3.5 flex items-start gap-3">
              <div className="h-9 w-9 rounded-full bg-muted/70 animate-pulse shrink-0" />
              <div className="flex-1 space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-3.5 w-24 rounded bg-muted/70 animate-pulse" />
                  <div className="h-3 w-10 rounded bg-muted/50 animate-pulse" />
                </div>
                <div className="h-3 w-4/5 rounded bg-muted/50 animate-pulse" />
                <div className="h-4 w-16 rounded-full bg-muted/60 animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Middle Thread Area */}
      <div className="hidden lg:flex flex-1 flex-col h-full border-r border-border">
        <div className="h-16 px-6 border-b border-border flex items-center justify-between bg-card/60">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-full bg-muted/70 animate-pulse" />
            <div className="space-y-1.5">
              <div className="h-3.5 w-28 rounded bg-muted/70 animate-pulse" />
              <div className="h-3 w-36 rounded bg-muted/50 animate-pulse" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-24 rounded-lg bg-muted/60 animate-pulse" />
            <div className="h-8 w-20 rounded-lg bg-muted/60 animate-pulse" />
          </div>
        </div>

        <div className="flex-1 p-6 space-y-5 overflow-hidden">
          <div className="h-12 w-2/3 rounded-2xl bg-muted/50 animate-pulse" />
          <div className="h-28 w-4/5 ml-auto rounded-2xl bg-muted/60 animate-pulse" />
          <div className="h-12 w-1/2 rounded-2xl bg-muted/50 animate-pulse" />
        </div>

        <div className="p-4 border-t border-border">
          <div className="h-24 w-full rounded-2xl bg-muted/50 animate-pulse" />
        </div>
      </div>

      {/* Right Visitor Inspector */}
      <div className="hidden xl:flex w-[25%] min-w-[240px] flex-col p-5 space-y-4 bg-card/40">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-full bg-muted/70 animate-pulse" />
          <div className="space-y-1.5">
            <div className="h-3.5 w-24 rounded bg-muted/70 animate-pulse" />
            <div className="h-3 w-20 rounded bg-muted/50 animate-pulse" />
          </div>
        </div>
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-10 w-full rounded-xl bg-muted/50 animate-pulse" />
        ))}
      </div>
    </div>
  );
}
