import { getDashboardContext } from "@/app/dashboard/_lib/get-workspace";
import { InboxClient } from "./InboxClient";

export const dynamic = "force-dynamic";

export default async function InboxPage() {
  const { workspace } = await getDashboardContext();

  return <InboxClient workspaceId={workspace.id} />;
}
