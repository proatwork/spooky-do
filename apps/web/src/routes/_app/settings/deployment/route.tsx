import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { BackupOverdueNotice } from "../../../components/admin/BackupOverdueNotice";
import { meQuery } from "../../../lib/me";

/**
 * The deployment-admin section (FR-009, User Stories 4, 5 and 8). Others go to "/". Its pages
 * are in the sidebar's admin view (feature 002 FR-004). Every page warns when backups are overdue
 * (feature 015 FR-008).
 */
export const Route = createFileRoute("/_app/admin")({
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
