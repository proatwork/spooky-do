/**
 * The signed-in person and their workspaces (contracts/http-api.md `GET /me`). This is the only
 * read the header may use: while `mustChangePassword` is set, every other endpoint is refused.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";

export type Me = InferResponseType<typeof api.api.me.$get, 200>;
export type MeWorkspace = Me["workspaces"][number];

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: () => unwrap<Me>(api.api.me.$get()),
});

/** The person's workspace with this id, or undefined when they can't see it (FR-016). */
export function findWorkspace(me: Me | undefined, id: string): MeWorkspace | undefined {
  return me?.workspaces.find((w) => w.id === id);
}

/**
 * The workspace with this id from `GET /me`. `pending` stays true while a refetch might still
 * bring it in (say, right after joining), so the page doesn't flash "not found".
 */
export function useWorkspace(id: string) {
  const { data: me, isFetching, isError, refetch } = useQuery(meQuery);
  const workspace = findWorkspace(me, id);
  return { me, workspace, pending: !workspace && isFetching, isError, refetch, isFetching };
}

/** Who may change a workspace's projects and tasks (feature 003 roles). */
export function useProjectAccess(workspaceId: string) {
  const { workspace } = useWorkspace(workspaceId);
  const canEdit = Boolean(workspace && workspace.role !== "viewer" && !workspace.archived);
  const isAdmin = Boolean(workspace && workspace.role === "admin" && !workspace.archived);
  return { workspace, canEdit, isAdmin, isViewer: workspace?.role === "viewer" };
}
