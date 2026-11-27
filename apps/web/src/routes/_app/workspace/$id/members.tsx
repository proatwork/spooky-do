import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { InviteDialog } from "../../../../components/InviteDialog";
import { Button } from "../../../../components/ui/button";
import { LeaveWorkspace } from "../../../../components/workspace/LeaveWorkspace";
import { MemberList } from "../../../../components/workspace/MemberList";
import { PendingInvitations } from "../../../../components/workspace/PendingInvitations";
import { useWorkspace } from "../../../../lib/me";

/**
 * Members, and for admins the invite button, role and remove controls and pending invitations
 * (FR-010, FR-011, spec User Story 6). Anyone in the workspace can leave it.
 */
export const Route = createFileRoute("/_app/workspace/$id/members")({
  component: MembersPage,
});

function MembersPage() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const { workspace } = useWorkspace(id);
  const [inviting, setInviting] = useState(false);
  if (!workspace) return null;
  const isAdmin = workspace.role === "admin";

  return (
    <div className="flex flex-col gap-6">
      {isAdmin ? (
        <Button
          className="self-start"
          disabled={workspace.archived}
          onClick={() => setInviting(true)}
        >
          {t("members.invite")}
        </Button>
      ) : null}
      <MemberList workspace={workspace} canManage={isAdmin && !workspace.archived} />
      {isAdmin ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{t("members.pendingTitle")}</h2>
          <PendingInvitations workspaceId={id} readOnly={workspace.archived} />
        </section>
      ) : null}
      <LeaveWorkspace workspace={workspace} disabled={workspace.archived} />
      {isAdmin ? (
        <InviteDialog
          open={inviting}
          onOpenChange={setInviting}
          workspaceId={id}
          workspaceName={workspace.name}
        />
      ) : null}
    </div>
  );
}
