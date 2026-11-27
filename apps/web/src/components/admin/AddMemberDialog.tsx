/**
 * Add an existing person to a workspace directly, with any role, effective immediately
 * (FR-009). This is how a deployment admin appoints workspace admins.
 */
import type { WorkspaceRole } from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type AdminUser, adminUsersQuery, USER_SEARCH_DEBOUNCE_MS } from "../../lib/admin-users";
import { ApiError, api, unwrap } from "../../lib/api";
import { useDebouncedValue } from "../../lib/use-debounced-value";
import { useRoleLabel, workspaceKeys } from "../../lib/workspaces";
import { RoleSelect } from "../RoleSelect";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Field } from "../ui/field";

/** Appointing workspace admins is the main reason to add someone directly. */
const DEFAULT_ROLE: WorkspaceRole = "admin";

type Workspace = { id: string; name: string };

function useUserSearch(query: string) {
  return useQuery(adminUsersQuery(useDebouncedValue(query.trim(), USER_SEARCH_DEBOUNCE_MS)));
}

function UserResults({
  query,
  selected,
  onSelect,
}: {
  query: string;
  selected: AdminUser | null;
  onSelect: (user: AdminUser) => void;
}) {
  const { t } = useTranslation();
  const { data, isError } = useUserSearch(query);
  if (isError) return <p role="alert">{t("common.unexpectedError")}</p>;
  if (!data) return <p className="text-sm text-muted">{t("common.loading")}</p>;
  if (data.users.length === 0)
    return <p className="text-sm text-muted">{t("adminWorkspaces.noResults")}</p>;
  return (
    <ul className="max-h-56 overflow-y-auto rounded-md border border-line">
      {data.users.map((user) => (
        <li key={user.id}>
          <button
            type="button"
            aria-pressed={selected?.id === user.id}
            onClick={() => onSelect(user)}
            className="flex w-full flex-col px-3 py-2 text-left text-sm hover:bg-gray-50 aria-pressed:bg-accent/10"
          >
            <span className="font-medium">{user.name}</span>
            <span className="text-muted">{user.email}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function AddMemberForm({ workspace }: { workspace: Workspace }) {
  const { t } = useTranslation();
  const roleLabel = useRoleLabel();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [role, setRole] = useState<WorkspaceRole>(DEFAULT_ROLE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  async function add() {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setAdded(null);
    try {
      await unwrap(
        api.api.workspaces[":id"].members.$post({
          param: { id: workspace.id },
          json: { userId: selected.id, role },
        }),
      );
      setAdded(
        t("adminWorkspaces.added", {
          name: selected.name,
          workspace: workspace.name,
          role: roleLabel(role),
        }),
      );
      setSelected(null);
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.members(workspace.id) });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("common.unexpectedError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Field
        label={t("adminWorkspaces.searchLabel")}
        type="search"
        autoComplete="off"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <UserResults query={query} selected={selected} onSelect={setSelected} />
      <RoleSelect label={t("adminWorkspaces.roleLabel")} value={role} onChange={setRole} />
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {added ? (
        <p role="status" className="text-sm">
          {added}
        </p>
      ) : null}
      <Button className="self-start" disabled={busy || !selected} onClick={add}>
        {t("adminWorkspaces.add")}
      </Button>
    </div>
  );
}

export function AddMemberDialog({
  workspace,
  onClose,
}: {
  workspace: Workspace | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={workspace !== null}
      onOpenChange={(open) => !open && onClose()}
      title={workspace ? t("adminWorkspaces.addMemberTitle", { name: workspace.name }) : ""}
    >
      {workspace ? <AddMemberForm key={workspace.id} workspace={workspace} /> : null}
      <div className="mt-4 flex justify-end">
        <Button variant="ghost" onClick={onClose}>
          {t("common.close")}
        </Button>
      </div>
    </Dialog>
  );
}
