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
import { Dialog, DialogActions } from "../ui/dialog";
import { ErrorText } from "../ui/field";
import { EmptyState, ErrorState, Skeleton } from "../ui/states";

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
        <p role="status" className="text-sm text-ink">
          {t("members.resent", { email: resent.invitation.email })}
        </p>
      ) : null}
      <DialogActions>
        <Button variant="secondary" onClick={onClose}>
          {t("common.close")}
        </Button>
      </DialogActions>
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
  const invitationsRead = useQuery(invitationsQuery(workspaceId));
  const invitations = invitationsRead.data;
  const [revoking, setRevoking] = useState<Invitation | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [resent, setResent] = useState<Resent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: workspaceKeys.invitations(workspaceId) });

  async function resend(invitation: Invitation) {
    setError(null);
    setResendingId(invitation.id);
    try {
      setResent(
        await unwrap<Resent>(
          api.api.invitations[":id"].resend.$post({ param: { id: invitation.id } }),
        ),
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("common.unexpectedError"));
    } finally {
      setResendingId(null);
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

  if (invitationsRead.isError && !invitationsRead.data) {
    return (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={() => invitationsRead.refetch()}
        retrying={invitationsRead.isFetching}
      />
    );
  }
  if (!invitations) return <Skeleton rows={3} />;
  return (
    <div className="flex flex-col gap-3">
      {error ? <ErrorText>{error}</ErrorText> : null}
      {invitations.length === 0 ? (
        <EmptyState>{t("members.noPending")}</EmptyState>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface-raised">
          {invitations.map((inv) => (
            <li key={inv.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="flex min-w-0 flex-1 basis-40 flex-col">
                <span className="text-sm font-medium break-words text-ink">{inv.email}</span>
                <span className="text-sm text-muted">
                  {roleLabel(inv.role)} ·{" "}
                  {t("members.expires", { date: formatDate(inv.expiresAt) })}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  disabled={readOnly}
                  pending={resendingId === inv.id}
                  onClick={() => resend(inv)}
                >
                  {t("members.resend")}
                </Button>
                <Button variant="secondary" disabled={readOnly} onClick={() => setRevoking(inv)}>
                  {t("members.revoke")}
                </Button>
              </div>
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
