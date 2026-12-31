import { getDashboardContext } from "@/app/dashboard/_lib/get-workspace";
import { HomeDashboardOverview } from "@/components/dashboard/home/HomeDashboardOverview";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const { session, workspace } = await getDashboardContext();

  return (
    <div className="h-full w-full overflow-y-auto p-4 sm:p-6 md:p-8">
      <HomeDashboardOverview
        userName={session.user.name || "Operator"}
        workspaceName={workspace.name}
        initialWorkspace={workspace}
      />
    </div>
  );
}
