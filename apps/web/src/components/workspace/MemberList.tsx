/**
 * A workspace's members with their avatars and roles (FR-008b, FR-013). Admins change roles and
 * remove members here (spec User Story 6); the server refuses removing or demoting the last
 * admin (LAST_WORKSPACE_ADMIN), and its sentence is shown as is. A plugin's own member shows as
 * "{plugin} (Plugin)", with no email, role or remove controls (feature 011).
 */
import type { WorkspaceRole } from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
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
import { ErrorText } from "../ui/field";
import { ErrorState, Skeleton } from "../ui/states";

const ROW_CLASS = "flex scroll-mt-20 flex-wrap items-center gap-3 px-4 py-3 target:bg-accent-soft";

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
  const membersRead = useQuery(membersQuery(workspace.id));
  const members = membersRead.data;
  const { data: me } = useQuery(meQuery);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A mention links to `#member-{userId}` (feature 004 research R6); the rows load after the
  // page, so scroll to the person once they're there.
  useEffect(() => {
    if (!members) return;
    const target = window.location.hash.slice(1);
    if (target.startsWith("member-")) {
      document.getElementById(target)?.scrollIntoView?.({ block: "center" });
    }
  }, [members]);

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

  if (membersRead.isError && !membersRead.data) {
    return (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={() => membersRead.refetch()}
        retrying={membersRead.isFetching}
      />
    );
  }
  if (!members) return <Skeleton rows={3} />;
  return (
    <div className="flex flex-col gap-3">
      {error ? <ErrorText>{error}</ErrorText> : null}
      {status ? (
        <p role="status" className="text-sm text-ink">
          {status}
        </p>
      ) : null}
      <ul className="divide-y divide-line rounded-lg border border-line bg-surface-raised">
        {members.map((m) => {
          const isMe = m.userId === me?.user.id;
          // A plugin's own member: its name, marked "(Plugin)"; managed in Workspace → Plugins.
          if (m.robot) {
            return (
              <li key={m.userId} id={`member-${m.userId}`} className={ROW_CLASS}>
                <UserAvatar name={m.name} image={m.image} />
                <span className="min-w-0 flex-1 basis-40 text-sm font-medium break-words text-ink">
                  {t("members.robot", { plugin: m.name })}
                </span>
              </li>
            );
          }
          return (
            <li key={m.userId} id={`member-${m.userId}`} className={ROW_CLASS}>
              <UserAvatar name={m.name} image={m.image} />
              <div className="flex min-w-0 flex-1 basis-40 flex-col">
                <span className="text-sm font-medium break-words text-ink">
                  {isMe ? `${m.name} ${t("common.you")}` : m.name}
                </span>
                <span className="text-sm break-words text-muted">
                  {m.position ? `${m.position} · ${m.email}` : m.email}
                </span>
              </div>
              {canManage ? (
                <div className="flex flex-wrap items-center gap-2">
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
                </div>
              ) : (
                <span className="text-sm text-muted">{roleLabel(m.role)}</span>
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
