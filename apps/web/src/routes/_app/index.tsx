import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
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
  return (
    <section className="mx-auto flex max-w-md flex-col gap-3 py-12 text-center">
      <h1 className="text-xl font-semibold">{t("landing.noWorkspaceTitle")}</h1>
      {me?.user.isDeploymentAdmin ? (
        <>
          <p className="text-muted">{t("landing.noWorkspaceAdmin")}</p>
          <Link to="/admin/workspaces" className="text-accent underline">
            {t("landing.openAdmin")}
          </Link>
        </>
      ) : (
        <p className="text-muted">{t("landing.noWorkspace")}</p>
      )}
    </section>
  );
}
