import { getDashboard, privateWorkspaceEnabled, sql } from "@/lib/db";
import { Workspace } from "@/components/workspace";

export const dynamic = "force-dynamic";

export default async function Page() {
  const initial = await getDashboard("april", {});
  return <Workspace initial={initial} canManage={privateWorkspaceEnabled} preview={!sql}/>;
}
