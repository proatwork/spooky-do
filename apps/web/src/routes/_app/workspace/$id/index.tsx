import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { buttonClass } from "../../../../components/ui/button";
import { EmptyState } from "../../../../components/ui/states";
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
    <EmptyState
      title={t("workspace.emptyTitle")}
      titleAs="h2"
      action={
        canInvite ? (
          <Link to="/workspace/$id/members" params={{ id }} className={buttonClass("secondary")}>
            {t("workspace.members")}
          </Link>
        ) : null
      }
    >
      {canInvite ? t("workspace.emptyAdmin") : t("workspace.emptyMember")}
    </EmptyState>
  );
}
