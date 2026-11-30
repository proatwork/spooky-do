/** Workspace, member and invitation reads (contracts/http-api.md "Workspaces", "Invitations"). */
import type { WorkspaceRole } from "@ppm/shared";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "./api";
import { auditKeys } from "./audit";
import { type Me, meQuery } from "./me";

export type Member = InferResponseType<
  (typeof api.api.workspaces)[":id"]["members"]["$get"],
  200
>[number];
export type Invitation = InferResponseType<
  (typeof api.api.workspaces)[":id"]["invitations"]["$get"],
  200
>[number];
export type WorkspaceListItem = InferResponseType<typeof api.api.workspaces.$get, 200>[number];
export type WorkspaceSettings = InferResponseType<(typeof api.api.workspaces)[":id"]["$get"], 200>;

export const workspaceKeys = {
  all: ["workspaces"] as const,
  list: (archived: boolean) => ["workspaces", { archived }] as const,
  members: (id: string) => ["workspaces", id, "members"] as const,
  invitations: (id: string) => ["workspaces", id, "invitations"] as const,
};

/** Outside `workspaceKeys.all`, so invalidating workspaces doesn't resend the PATCH read below. */
export const workspaceSettingsKey = (id: string) => ["workspace-settings", id] as const;

/** Active (or only archived) workspaces; deployment admins get every one. */
export const workspacesQuery = (archived: boolean) =>
  queryOptions({
    queryKey: workspaceKeys.list(archived),
    queryFn: () =>
      unwrap<WorkspaceListItem[]>(
        api.api.workspaces.$get({ query: { archived: archived ? "true" : "false" } }),
      ),
  });

export const membersQuery = (id: string) =>
  queryOptions({
    queryKey: workspaceKeys.members(id),
    queryFn: () => unwrap<Member[]>(api.api.workspaces[":id"].members.$get({ param: { id } })),
  });

/** The members who are people: plugins' own members are left out of every person picker (011). */
export function peopleOf(members: readonly Member[] | undefined): Member[] {
  return (members ?? []).filter((m) => !m.robot);
}

export const invitationsQuery = (id: string) =>
  queryOptions({
    queryKey: workspaceKeys.invitations(id),
    queryFn: () =>
      unwrap<Invitation[]>(api.api.workspaces[":id"].invitations.$get({ param: { id } })),
  });

/** A workspace's settings, including auto-join and the no-email notice (spec User Story 5). */
export const workspaceSettingsQuery = (id: string) =>
  queryOptions({
    queryKey: workspaceSettingsKey(id),
    queryFn: () => unwrap<WorkspaceSettings>(api.api.workspaces[":id"].$get({ param: { id } })),
  });

/** Changes a member's role (contracts/http-api.md `PATCH /workspaces/{id}/members/{userId}`). */
export function changeMemberRole(workspaceId: string, userId: string, role: WorkspaceRole) {
  return unwrap(
    api.api.workspaces[":id"].members[":userId"].$patch({
      param: { id: workspaceId, userId },
      json: { role },
    }),
  );
}

/** Removes a member, or leaves when `userId` is the person's own. */
export function removeMember(workspaceId: string, userId: string): Promise<void> {
  return unwrap(
    api.api.workspaces[":id"].members[":userId"].$delete({ param: { id: workspaceId, userId } }),
  );
}

/**
 * Drops everything cached about a workspace the person can no longer see, including it from
 * `GET /me`, so no screen shows it while the refetch runs.
 */
export function forgetWorkspace(queryClient: QueryClient, id: string): void {
  queryClient.removeQueries({ queryKey: workspaceKeys.members(id) });
  queryClient.removeQueries({ queryKey: workspaceKeys.invitations(id) });
  queryClient.removeQueries({ queryKey: workspaceSettingsKey(id) });
  queryClient.removeQueries({ queryKey: auditKeys.list(id) });
  queryClient.setQueryData<Me>(meQuery.queryKey, (me) =>
    me ? { ...me, workspaces: me.workspaces.filter((w) => w.id !== id) } : me,
  );
}

/** The display name of each workspace role (FR-013). */
export function useRoleLabel(): (role: WorkspaceRole) => string {
  const { t } = useTranslation();
  const labels: Record<WorkspaceRole, () => string> = {
    admin: () => t("roles.admin"),
    member: () => t("roles.member"),
    viewer: () => t("roles.viewer"),
  };
  return (role) => labels[role]();
}
