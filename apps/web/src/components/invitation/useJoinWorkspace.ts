/** What happens after an invitation is accepted: fresh session, then into the workspace. */
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { meQuery } from "../../lib/me";
import { sessionQuery } from "../../lib/session";

export function useJoinWorkspace() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async (workspaceId: string) => {
    // The route guard reads the cached session, which predates the new cookie.
    try {
      await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 });
    } catch {
      window.location.assign(`/workspace/${encodeURIComponent(workspaceId)}`);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
    await navigate({ to: "/workspace/$id", params: { id: workspaceId } });
  };
}
