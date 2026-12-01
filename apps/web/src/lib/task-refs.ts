/**
 * What task references in a text point to (feature 008 research R8): one lookup per text, cached
 * by react-query, so a long thread costs a few requests. A changed status shows on the next load
 * (US4 scenario 3).
 */
import { findTaskRefs } from "@ppm/shared";
import { queryOptions, useQuery } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useMemo } from "react";
import { api, unwrap } from "./api";

type RefsEndpoint = (typeof api.api.workspaces)[":id"]["task-refs"]["$get"];
export type TaskRef = InferResponseType<RefsEndpoint, 200>["refs"][number];

export const taskRefsQuery = (workspaceId: string, refs: readonly string[]) =>
  queryOptions({
    queryKey: ["workspace", workspaceId, "task-refs", ...refs] as const,
    queryFn: () =>
      unwrap<{ refs: TaskRef[] }>(
        api.api.workspaces[":id"]["task-refs"].$get({
          param: { id: workspaceId },
          query: { refs: refs.join(",") },
        }),
      ),
  });

/**
 * The visible tasks a text refers to, by reference; null while they load, empty when the text
 * refers to none or there's no workspace to look in.
 */
export function useTaskRefs(
  workspaceId: string | null,
  text: string,
): Readonly<Record<string, TaskRef>> | null {
  const refs = useMemo(() => (workspaceId ? findTaskRefs(text).sort() : []), [workspaceId, text]);
  const query = useQuery({
    ...taskRefsQuery(workspaceId ?? "", refs),
    enabled: workspaceId !== null && refs.length > 0,
  });
  return useMemo(() => {
    if (refs.length === 0) return {};
    if (!query.data) return query.isError ? {} : null;
    return Object.fromEntries(query.data.refs.map((r) => [r.ref, r]));
  }, [refs, query.data, query.isError]);
}
