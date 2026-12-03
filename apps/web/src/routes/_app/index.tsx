import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { buttonClass } from "../../components/ui/button";
import { PageHeader } from "../../components/ui/page-header";
import { EmptyState } from "../../components/ui/states";
import { landingWorkspaceId } from "../../lib/landing";
import { meQuery } from "../../lib/me";

/** "/" opens the person's last-used workspace, else their only one (spec User Story 2). */
export const Route = createFileRoute("/_app/")({
  beforeLoad: async ({ context }) => {
    // fetchQuery, not ensureQueryData: a workspace may have been added since GET /me was cached.
    const me = await context.queryClient.fetchQuery(meQuery);
    const id = landingWorkspaceId(me.workspaces, context.session?.user.lastWorkspaceId);
    if (id) throw redirect({ to: "/workspace/$id", params: { id } });
  },
  component: NoWorkspace,
});

/** The "no workspace yet" empty state. */
function NoWorkspace() {
  const { t } = useTranslation();
  const { data: me } = useQuery(meQuery);
  const isAdmin = me?.user.isDeploymentAdmin ?? false;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("landing.noWorkspaceTitle")} />
      <EmptyState
        action={
          isAdmin ? (
            <Link to="/settings/deployment/workspaces" className={buttonClass("primary")}>
              {t("landing.openAdmin")}
            </Link>
          ) : null
        }
      >
        {isAdmin ? t("landing.noWorkspaceAdmin") : t("landing.noWorkspace")}
      </EmptyState>
    </div>
  );
}
