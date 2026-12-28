"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { AlertCircle, RotateCcw, Home } from "lucide-react";
import { Button } from "@/components/ui/button";

interface DashboardErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function DashboardError({ error, reset }: DashboardErrorProps) {
  useEffect(() => {
    console.error("[DashboardError]", error);
  }, [error]);

  return (
    <div className="h-full w-full flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-border bg-card p-6 shadow-xs text-center space-y-4">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-destructive/10 border border-destructive/20 text-destructive">
          <AlertCircle className="h-5 w-5" />
        </div>

        <div className="space-y-1.5">
          <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
            Workspace View Interrupted
          </p>
          <h2 className="text-base font-bold text-foreground tracking-tight">
            Unable to load this section
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {error.message || "An unexpected error occurred while loading your Workspace data."}
          </p>
        </div>

        <div className="flex items-center justify-center gap-2 pt-1">
          <Button
            type="button"
            size="sm"
            onClick={reset}
            className="h-8 text-xs gap-1.5 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Try again</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            asChild
            className="h-8 text-xs gap-1.5 cursor-pointer"
          >
            <Link href="/dashboard">
              <Home className="h-3.5 w-3.5" />
              <span>Workspace Overview</span>
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
