import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useWorkspace } from "../../../../lib/me";

/** The workspace home: an empty state until projects arrive in feature 002. */
export const Route = createFileRoute("/_app/workspace/$id/")({
  component: WorkspaceHome,
});

function WorkspaceHome() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const { workspace } = useWorkspace(id);
  if (!workspace) return null;
  const canInvite = workspace.role === "admin" && !workspace.archived;
  return (
    <section className="flex flex-col items-center gap-2 py-12 text-center">
      <h2 className="text-lg font-semibold">{t("workspace.emptyTitle")}</h2>
      {canInvite ? (
        <>
          <p className="text-muted">{t("workspace.emptyAdmin")}</p>
          <Link to="/workspace/$id/members" params={{ id }} className="text-accent underline">
            {t("workspace.members")}
          </Link>
        </>
      ) : (
        <p className="text-muted">{t("workspace.emptyMember")}</p>
      )}
    </section>
  );
}
