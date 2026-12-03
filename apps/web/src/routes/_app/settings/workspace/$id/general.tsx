import { autoJoinRoleSchema } from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { z } from "zod";
import { NameForm } from "../../../../../components/admin/WorkspaceNameDialog";
import { RoleSelect } from "../../../../../components/RoleSelect";
import { Button } from "../../../../../components/ui/button";
import { ErrorText } from "../../../../../components/ui/field";
import { SettingsSection } from "../../../../../components/ui/settings-section";
import { ErrorState, Skeleton } from "../../../../../components/ui/states";
import { ApiError, api, unwrap } from "../../../../../lib/api";
import { meQuery, useWorkspace } from "../../../../../lib/me";
import {
  type WorkspaceSettings,
  workspaceKeys,
  workspaceSettingsKey,
  workspaceSettingsQuery,
} from "../../../../../lib/workspaces";

/**
 * A workspace's settings, for its admins (spec User Story 5): the name, and whether people with
 * a company email join automatically, with which role. Automatic joining never grants admin.
 */
export const Route = createFileRoute("/_app/settings/workspace/$id/general")({
  component: WorkspaceSettingsPage,
});

type AutoJoinRole = z.infer<typeof autoJoinRoleSchema>;
const AUTO_JOIN_ROLES = autoJoinRoleSchema.options;
/** `PATCH /workspaces/{id}` notice: email isn't configured (spec Communication). */
const AUTO_JOIN_NEEDS_PROVIDER = "AUTO_JOIN_NEEDS_PROVIDER";

type PatchBody = { name?: string; autoJoinEnabled?: boolean; autoJoinRole?: AutoJoinRole };

function useSaveWorkspace(id: string) {
  const queryClient = useQueryClient();
  return async (json: PatchBody) => {
    const result = await unwrap<WorkspaceSettings>(
      api.api.workspaces[":id"].$patch({ param: { id }, json }),
    );
    queryClient.setQueryData(workspaceSettingsKey(id), result);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: workspaceKeys.all }),
      queryClient.invalidateQueries({ queryKey: meQuery.queryKey }),
    ]);
    return result;
  };
}

function AutoJoinForm({ workspace }: { workspace: WorkspaceSettings["workspace"] }) {
  const { t } = useTranslation();
  const save = useSaveWorkspace(workspace.id);
  const [enabled, setEnabled] = useState(workspace.autoJoinEnabled);
  const [role, setRole] = useState<AutoJoinRole>(workspace.autoJoinRole);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const { notice } = await save({ autoJoinEnabled: enabled, autoJoinRole: role });
      setMessage({
        text: notice === AUTO_JOIN_NEEDS_PROVIDER ? t("autoJoin.needsProvider") : t("common.saved"),
        error: false,
      });
    } catch (e) {
      setMessage({
        text: e instanceof ApiError ? e.message : t("common.unexpectedError"),
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      <label className="flex items-start gap-2 text-sm text-ink">
        <input
          type="checkbox"
          className="mt-1"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        <span>{t("autoJoin.label")}</span>
      </label>
      <RoleSelect
        label={t("autoJoin.roleLabel")}
        roles={AUTO_JOIN_ROLES}
        value={role}
        disabled={!enabled}
        onChange={setRole}
      />
      <p className="text-sm text-muted">{t("autoJoin.hint")}</p>
      {message?.error ? <ErrorText>{message.text}</ErrorText> : null}
      {message && !message.error ? (
        <p
          role="status"
          className="rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink"
        >
          {message.text}
        </p>
      ) : null}
      <Button type="submit" variant="secondary" className="self-start" pending={busy}>
        {t("autoJoin.save")}
      </Button>
    </form>
  );
}

function WorkspaceSettingsPage() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const { workspace } = useWorkspace(id);
  // Archived workspaces are read-only, and the layout's banner already says so.
  const editable = workspace?.role === "admin" && !workspace.archived;
  const settings = useQuery({ ...workspaceSettingsQuery(id), enabled: editable });
  const save = useSaveWorkspace(id);
  const [renamed, setRenamed] = useState(false);

  if (!workspace) return null;
  if (workspace.role !== "admin") return <ErrorState message={t("common.notFound")} />;
  if (!editable) return null;
  if (settings.isError) {
    return (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={() => settings.refetch()}
        retrying={settings.isFetching}
      />
    );
  }
  if (!settings.data) return <Skeleton rows={3} />;
  const details = settings.data.workspace;

  return (
    <div className="flex flex-col">
      <SettingsSection title={t("workspaceSettings.title")}>
        <div className="flex max-w-md flex-col gap-4">
          <NameForm
            key={details.name}
            initialName={details.name}
            submitLabel={t("workspaceSettings.rename")}
            submitVariant="secondary"
            onSubmit={async (name) => {
              setRenamed(false);
              await save({ name });
              setRenamed(true);
            }}
          />
          {renamed ? (
            <p role="status" className="text-sm text-ink">
              {t("workspaceSettings.renamed")}
            </p>
          ) : null}
        </div>
      </SettingsSection>
      <SettingsSection title={t("autoJoin.title")}>
        <div className="max-w-md">
          <AutoJoinForm key={details.id} workspace={details} />
        </div>
      </SettingsSection>
    </div>
  );
}
