/**
 * Project settings → Public link (feature 014 User Story 3, FR-007, FR-009). Every member sees
 * whether it's on, and the link with "Copy link". Workspace Admins turn it on, off or replace it,
 * each after a confirmation that says what happens.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { useCopy } from "../../lib/clipboard";
import { projectKeys } from "../../lib/projects";
import {
  type PublicLink,
  publicLinkKeys,
  publicLinkQuery,
  replacePublicLink,
  turnOffPublicLink,
  turnOnPublicLink,
} from "../../lib/share";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { CONTROL_CLASS, LABEL_CLASS } from "../ui/field";
import { SettingsSection } from "../ui/settings-section";
import { ErrorState, Skeleton } from "../ui/states";

type Action = "on" | "off" | "replace";

export function PublicLinkSection({
  workspaceId,
  projectKey,
  isAdmin,
  archived,
}: {
  workspaceId: string;
  projectKey: string;
  isAdmin: boolean;
  /** An archived project's link can be turned off but not on or replaced. */
  archived: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const inputId = useId();
  const link = useQuery(publicLinkQuery(workspaceId, projectKey));
  const [confirming, setConfirming] = useState<Action | null>(null);
  const { copy, status } = useCopy();

  const actions: Record<
    Action,
    { label: string; message: string; run: () => Promise<PublicLink> }
  > = {
    on: {
      label: t("publicLink.turnOn"),
      message: t("publicLink.turnOnConfirm"),
      run: () => turnOnPublicLink(workspaceId, projectKey),
    },
    off: {
      label: t("publicLink.turnOff"),
      message: t("publicLink.turnOffConfirm"),
      run: () => turnOffPublicLink(workspaceId, projectKey),
    },
    replace: {
      label: t("publicLink.replace"),
      message: t("publicLink.replaceConfirm"),
      run: () => replacePublicLink(workspaceId, projectKey),
    },
  };

  async function confirm(action: Action) {
    try {
      const next = await actions[action].run();
      queryClient.setQueryData(publicLinkKeys.project(workspaceId, projectKey), next);
      // The header's "Public" badge reads the project.
      await queryClient.invalidateQueries({ queryKey: projectKeys.all(workspaceId) });
    } catch (e) {
      throw new Error(e instanceof ApiError ? e.message : t("tasks.saveFailed"));
    }
  }

  let body: React.ReactNode;
  if (link.isError && !link.data) {
    body = (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={() => link.refetch()}
        retrying={link.isFetching}
      />
    );
  } else if (!link.data) {
    body = <Skeleton rows={1} />;
  } else if (!link.data.enabled || !link.data.url) {
    body = (
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm text-ink">{t("publicLink.off")}</p>
        {isAdmin && !archived ? (
          <Button variant="secondary" onClick={() => setConfirming("on")}>
            {t("publicLink.turnOn")}
          </Button>
        ) : null}
      </div>
    );
  } else {
    const url = link.data.url;
    body = (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-ink">{t("publicLink.on")}</p>
        <label htmlFor={inputId} className={LABEL_CLASS}>
          {t("publicLink.title")}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id={inputId}
            readOnly
            value={url}
            onFocus={(e) => e.target.select()}
            className={`${CONTROL_CLASS} min-w-0 flex-1 font-mono text-xs`}
          />
          <Button variant="secondary" onClick={() => void copy(url, t("copy.linkCopied"))}>
            {t("publicLink.copy")}
          </Button>
          {status}
        </div>
        {isAdmin ? (
          <div className="flex flex-wrap gap-2">
            {archived ? null : (
              <Button variant="ghost" onClick={() => setConfirming("replace")}>
                {t("publicLink.replace")}
              </Button>
            )}
            <Button variant="danger" onClick={() => setConfirming("off")}>
              {t("publicLink.turnOff")}
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <SettingsSection
      title={t("publicLink.title")}
      description={isAdmin ? undefined : t("publicLink.adminOnly")}
    >
      {body}
      {confirming ? (
        <ConfirmDialog
          open
          danger={confirming !== "on"}
          onOpenChange={(open) => (open ? undefined : setConfirming(null))}
          title={actions[confirming].label}
          message={actions[confirming].message}
          confirmLabel={actions[confirming].label}
          onConfirm={() => confirm(confirming)}
        />
      ) : null}
    </SettingsSection>
  );
}
