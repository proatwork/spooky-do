/**
 * A workspace's members with their avatars and roles (FR-008b, FR-013). Admins change roles and
 * remove members here (spec User Story 6); the server refuses removing or demoting the last
 * admin (LAST_WORKSPACE_ADMIN), and its sentence is shown as is.
 */
import type { WorkspaceRole } from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { meQuery } from "../../lib/me";
import {
  changeMemberRole,
  type Member,
  membersQuery,
  removeMember,
  useRoleLabel,
  workspaceKeys,
} from "../../lib/workspaces";
import { RoleSelect } from "../RoleSelect";
import { UserAvatar } from "../UserAvatar";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";

/** Rejects with the sentence to show, for ConfirmDialog and inline errors. */
function withMessage(error: unknown, fallback: string): Error {
  return new Error(error instanceof ApiError ? error.message : fallback);
}

export function MemberList({
  workspace,
  canManage,
}: {
  workspace: { id: string; name: string };
  /** Admins of a workspace that isn't archived. */
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const roleLabel = useRoleLabel();
  const queryClient = useQueryClient();
  const { data: members, isError } = useQuery(membersQuery(workspace.id));
  const { data: me } = useQuery(meQuery);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: workspaceKeys.members(workspace.id) }),
      // A change to one's own role gets no live message in this session (constitution X).
      queryClient.invalidateQueries({ queryKey: meQuery.queryKey }),
    ]);

  async function changeRole(member: Member, role: WorkspaceRole) {
    setStatus(null);
    setError(null);
    try {
      await changeMemberRole(workspace.id, member.userId, role);
      setStatus(t("members.roleChanged", { name: member.name, role: roleLabel(role) }));
    } catch (e) {
      setError(withMessage(e, t("common.unexpectedError")).message);
    }
    await refresh();
  }

  async function remove(member: Member) {
    try {
      await removeMember(workspace.id, member.userId);
    } catch (e) {
      throw withMessage(e, t("common.unexpectedError"));
    }
    await refresh();
  }

  if (isError) return <p role="alert">{t("common.unexpectedError")}</p>;
  if (!members) return <p className="text-muted">{t("common.loading")}</p>;
  return (
    <div className="flex flex-col gap-2">
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {status ? (
        <p role="status" className="text-sm">
          {status}
        </p>
      ) : null}
      <ul className="divide-y divide-line">
        {members.map((m) => {
          const isMe = m.userId === me?.user.id;
          return (
            <li key={m.userId} className="flex flex-wrap items-center gap-3 py-2">
              <UserAvatar name={m.name} image={m.image} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-medium">
                  {isMe ? `${m.name} ${t("common.you")}` : m.name}
                </span>
                <span className="text-sm text-muted">
                  {m.position ? `${m.position} · ${m.email}` : m.email}
                </span>
              </div>
              {canManage ? (
                <>
                  <RoleSelect
                    label={t("members.roleOf", { name: m.name })}
                    hideLabel
                    value={m.role}
                    onChange={(role) => changeRole(m, role)}
                  />
                  {isMe ? null : (
                    <Button variant="secondary" onClick={() => setRemoving(m)}>
                      {t("members.remove")}
                    </Button>
                  )}
                </>
              ) : (
                <span className="text-sm">{roleLabel(m.role)}</span>
              )}
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={removing ? t("members.removeTitle", { name: removing.name }) : null}
        message={
          removing
            ? t("confirm.removeMember", { name: removing.name, workspace: workspace.name })
            : null
        }
        confirmLabel={t("members.remove")}
        danger
        onConfirm={() => (removing ? remove(removing) : Promise.resolve())}
      />
    </div>
  );
}
