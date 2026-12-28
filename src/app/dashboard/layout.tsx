import React from "react";
import { getDashboardContext } from "@/app/dashboard/_lib/get-workspace";
import { DashboardShell } from "@/components/dashboard/DashboardShell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { session, workspace, waitingCount } = await getDashboardContext();

  return (
    <DashboardShell
      initialSession={session}
      initialWorkspace={workspace}
      initialWaitingCount={waitingCount}
    >
      {children}
    </DashboardShell>
  );
}
