import { getDashboardContext } from "@/app/dashboard/_lib/get-workspace";
import { KnowledgeBaseView } from "@/components/dashboard/knowledge/KnowledgeBaseView";

export const dynamic = "force-dynamic";

export default async function KnowledgePage() {
  const { workspace } = await getDashboardContext();

  return (
    <div className="h-full w-full overflow-y-auto p-4 sm:p-6 md:p-8">
      <KnowledgeBaseView
        workspaceId={workspace.id}
        handoffThreshold={workspace.widgetSettings?.handoffThreshold ?? 0.55}
      />
    </div>
  );
}
