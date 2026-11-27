/** A signed-in visitor accepts with their current account (spec User Story 3 scenario 4, FR-012). */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import {
  acceptInvitation,
  CLOSED_INVITATION_CODES,
  publicInvitationQuery,
} from "../../lib/invitation";
import { Button } from "../ui/button";
import { useJoinWorkspace } from "./useJoinWorkspace";

export function AcceptButton({ invitationId }: { invitationId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const join = useJoinWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const { workspaceId } = await acceptInvitation(invitationId);
      await join(workspaceId);
    } catch (e) {
      if (e instanceof ApiError && CLOSED_INVITATION_CODES.has(e.code)) {
        await queryClient.invalidateQueries({
          queryKey: publicInvitationQuery(invitationId).queryKey,
        });
      } else {
        setError(e instanceof ApiError ? e.message : t("common.unexpectedError"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Button className="self-start" disabled={busy} onClick={accept}>
        {t("invitation.accept")}
      </Button>
    </div>
  );
}
