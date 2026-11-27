/**
 * Pending invitations with resend and revoke (FR-011). Resending issues a new link and the old
 * one stops working; without email the new link is shown to copy.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, api, unwrap } from "../../lib/api";
import { formatDate } from "../../lib/format";
import {
  type Invitation,
  invitationsQuery,
  useRoleLabel,
  workspaceKeys,
} from "../../lib/workspaces";
import { InviteLinkNotice } from "../InviteLinkNotice";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { Dialog } from "../ui/dialog";

type Resent = InferResponseType<(typeof api.api.invitations)[":id"]["resend"]["$post"], 200>;

function ResentDialog({ resent, onClose }: { resent: Resent | null; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={resent !== null}
      onOpenChange={(open) => !open && onClose()}
      title={t("members.resend")}
    >
      {resent?.link ? (
        <InviteLinkNotice
          email={resent.invitation.email}
          expiresAt={resent.invitation.expiresAt}
          link={resent.link}
        />
      ) : resent ? (
        <p role="status" className="text-sm">
          {t("members.resent", { email: resent.invitation.email })}
        </p>
      ) : null}
      <div className="mt-4 flex justify-end">
        <Button variant="ghost" onClick={onClose}>
          {t("common.close")}
        </Button>
      </div>
    </Dialog>
  );
}

export function PendingInvitations({
  workspaceId,
  readOnly,
}: {
  workspaceId: string;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const roleLabel = useRoleLabel();
  const queryClient = useQueryClient();
  const { data: invitations, isError } = useQuery(invitationsQuery(workspaceId));
  const [revoking, setRevoking] = useState<Invitation | null>(null);
  const [resent, setResent] = useState<Resent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: workspaceKeys.invitations(workspaceId) });

  async function resend(invitation: Invitation) {
    setError(null);
    try {
      setResent(
        await unwrap<Resent>(
          api.api.invitations[":id"].resend.$post({ param: { id: invitation.id } }),
        ),
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("common.unexpectedError"));
    }
    await refresh();
  }

  async function revoke(invitation: Invitation) {
    try {
      await unwrap(api.api.invitations[":id"].$delete({ param: { id: invitation.id } }));
    } catch (e) {
      throw new Error(e instanceof ApiError ? e.message : t("common.unexpectedError"));
    }
    await refresh();
  }

  if (isError) return <p role="alert">{t("common.unexpectedError")}</p>;
  if (!invitations) return <p className="text-muted">{t("common.loading")}</p>;
  return (
    <div className="flex flex-col gap-2">
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {invitations.length === 0 ? (
        <p className="text-sm text-muted">{t("members.noPending")}</p>
      ) : (
        <ul className="divide-y divide-line">
          {invitations.map((inv) => (
            <li key={inv.id} className="flex flex-wrap items-center gap-3 py-2">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-medium">{inv.email}</span>
                <span className="text-sm text-muted">
                  {roleLabel(inv.role)} ·{" "}
                  {t("members.expires", { date: formatDate(inv.expiresAt) })}
                </span>
              </div>
              <Button variant="secondary" disabled={readOnly} onClick={() => resend(inv)}>
                {t("members.resend")}
              </Button>
              <Button variant="secondary" disabled={readOnly} onClick={() => setRevoking(inv)}>
                {t("members.revoke")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={t("members.revoke")}
        message={revoking ? t("members.revokeConfirm", { email: revoking.email }) : null}
        confirmLabel={t("members.revoke")}
        danger
        onConfirm={() => (revoking ? revoke(revoking) : Promise.resolve())}
      />
      <ResentDialog resent={resent} onClose={() => setResent(null)} />
    </div>
  );
}
