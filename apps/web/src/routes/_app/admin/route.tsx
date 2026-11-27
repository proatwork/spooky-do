import { createFileRoute, Link, Outlet, redirect } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { meQuery } from "../../../lib/me";

/** The deployment-admin section (FR-009, User Stories 4, 5 and 8). Others go to "/". */
export const Route = createFileRoute("/_app/admin")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me.user.isDeploymentAdmin) throw redirect({ to: "/" });
  },
  component: AdminLayout,
});

/** The section's pages. Users, sign-in, domains and audit arrive with later stories. */
const NAV_LINK_CLASS = "rounded-md px-2 py-1 text-sm hover:bg-gray-100";
const ACTIVE_NAV_LINK_CLASS = "bg-gray-100 font-medium";

function AdminLayout() {
  const { t } = useTranslation();
  const nav = [
    { to: "/admin/workspaces", label: t("admin.navWorkspaces") },
    { to: "/admin/users", label: t("admin.navUsers") },
    { to: "/admin/sign-in", label: t("admin.navSignIn") },
    { to: "/admin/domains", label: t("admin.navDomains") },
    { to: "/admin/audit", label: t("admin.navAudit") },
  ];
  return (
    <div className="flex flex-col gap-4 md:flex-row md:gap-8">
      <nav aria-label={t("admin.title")} className="flex flex-row gap-1 md:w-48 md:flex-col">
        {nav.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className={NAV_LINK_CLASS}
            activeProps={{ className: ACTIVE_NAV_LINK_CLASS }}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="min-w-0 flex-1">
        <Outlet />
      </div>
    </div>
  );
}
