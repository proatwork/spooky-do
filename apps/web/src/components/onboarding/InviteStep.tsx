/**
 * Onboarding step 2, "Invite your colleagues" (FR-003a): invites into the workspace made in
 * step 1, or, when that was skipped, the first workspace the admin has. Skip is always offered.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { meQuery } from "../../lib/me";
import { InviteForm } from "../InviteDialog";
import { Button } from "../ui/button";

export function InviteStep({
  workspaceId,
  onNext,
}: {
  workspaceId: string | undefined;
  onNext: () => void;
}) {
  const { t } = useTranslation();
  const [invited, setInvited] = useState(false);
  const { data: me } = useQuery({ ...meQuery, enabled: !workspaceId });
  const target = workspaceId ?? me?.workspaces.find((w) => !w.archived)?.id;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("onboarding.inviteStep")}</h1>
      {target ? <InviteForm workspaceId={target} onInvited={() => setInvited(true)} /> : null}
      <div className="flex gap-2">
        {invited ? (
          <Button className="self-start" onClick={onNext}>
            {t("common.continue")}
          </Button>
        ) : null}
        <Button variant="ghost" className="self-start" onClick={onNext}>
          {t("common.skip")}
        </Button>
      </div>
    </div>
  );
}
