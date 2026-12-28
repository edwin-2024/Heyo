"use client";

import React from "react";
import { LiveInbox } from "@/components/dashboard/inbox/LiveInbox";
import { useDashboardOptional } from "@/components/dashboard/DashboardContext";

interface InboxClientProps {
  workspaceId: string;
}

export function InboxClient({ workspaceId }: InboxClientProps) {
  const dashboard = useDashboardOptional();
  const effectiveWorkspaceId = dashboard?.workspaceId || workspaceId;

  return (
    <div className="h-full w-full">
      <LiveInbox
        workspaceId={effectiveWorkspaceId}
        onWaitingCountChange={dashboard?.setWaitingCount}
      />
    </div>
  );
}
