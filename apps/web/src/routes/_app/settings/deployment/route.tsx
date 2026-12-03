import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { BackupOverdueNotice } from "../../../../components/admin/BackupOverdueNotice";
import { meQuery } from "../../../../lib/me";

/**
 * The deployment-admin section (feature 001 FR-009, User Stories 4, 5 and 8). Others go to "/".
 * Its pages are under the Settings menu's Deployment heading (feature 016 FR-009). Every page
 * warns when backups are overdue (feature 015 FR-008).
 */
export const Route = createFileRoute("/_app/settings/deployment")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me.user.isDeploymentAdmin) throw redirect({ to: "/" });
  },
  component: AdminLayout,
});

function AdminLayout() {
  return (
    <>
      <BackupOverdueNotice />
      <Outlet />
    </>
  );
}
