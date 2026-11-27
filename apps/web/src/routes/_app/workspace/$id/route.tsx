import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ArchivedBanner } from "../../../../components/ArchivedBanner";
import { useWorkspace } from "../../../../lib/me";

/** A workspace's pages. Someone who can't see it gets the same "not found" as a bad id (FR-016). */
export const Route = createFileRoute("/_app/workspace/$id")({
  component: WorkspaceLayout,
});

const TAB_CLASS = "border-b-2 border-transparent px-1 pb-2 text-sm";
const ACTIVE_TAB_CLASS = "border-accent font-medium";

function WorkspaceLayout() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const { workspace, pending, isError } = useWorkspace(id);

  if (isError) return <p role="alert">{t("common.unexpectedError")}</p>;
  if (pending) return <p className="text-muted">{t("common.loading")}</p>;
  if (!workspace) return <p role="alert">{t("common.notFound")}</p>;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{workspace.name}</h1>
      {workspace.archived ? <ArchivedBanner /> : null}
      <nav className="flex gap-4 border-b border-line">
        <Link
          to="/workspace/$id"
          params={{ id }}
          activeOptions={{ exact: true }}
          className={TAB_CLASS}
          activeProps={{ className: ACTIVE_TAB_CLASS }}
        >
          {t("workspace.home")}
        </Link>
        <Link
          to="/workspace/$id/members"
          params={{ id }}
          className={TAB_CLASS}
          activeProps={{ className: ACTIVE_TAB_CLASS }}
        >
          {t("workspace.members")}
        </Link>
        {/* Workspace admins only (deployment admins count as admins everywhere, FR-016a). */}
        {workspace.role === "admin" ? (
          <>
            <Link
              to="/workspace/$id/settings"
              params={{ id }}
              className={TAB_CLASS}
              activeProps={{ className: ACTIVE_TAB_CLASS }}
            >
              {t("workspace.settings")}
            </Link>
            <Link
              to="/workspace/$id/audit"
              params={{ id }}
              className={TAB_CLASS}
              activeProps={{ className: ACTIVE_TAB_CLASS }}
            >
              {t("workspace.audit")}
            </Link>
          </>
        ) : null}
      </nav>
      <Outlet />
    </div>
  );
}
