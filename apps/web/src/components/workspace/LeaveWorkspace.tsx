/**
 * "Leave workspace" (spec User Story 6). Only for actual members: deployment admins see every
 * workspace with admin rights without being in it. The last admin is refused by the server.
 * This session gets no live message for its own change, so it forgets the workspace itself.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { meQuery } from "../../lib/me";
import { forgetWorkspace, membersQuery, removeMember } from "../../lib/workspaces";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";

/** "/" opens another workspace, or the "no workspace yet" state. */
const AFTER_LEAVING = "/";

export function LeaveWorkspace({
  workspace,
  disabled,
}: {
  workspace: { id: string; name: string };
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: me } = useQuery(meQuery);
  const { data: members } = useQuery(membersQuery(workspace.id));
  const [open, setOpen] = useState(false);
  if (!me || !members?.some((m) => m.userId === me.user.id)) return null;
  const userId = me.user.id;

  async function leave() {
    try {
      await removeMember(workspace.id, userId);
    } catch (e) {
      throw new Error(e instanceof ApiError ? e.message : t("common.unexpectedError"));
    }
    forgetWorkspace(queryClient, workspace.id);
    await navigate({ to: AFTER_LEAVING });
  }

  return (
    <>
      <Button
        variant="secondary"
        className="self-start"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {t("members.leave")}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("members.leave")}
        message={t("members.leaveConfirm", { workspace: workspace.name })}
        confirmLabel={t("members.leave")}
        danger
        onConfirm={leave}
      />
    </>
  );
}
