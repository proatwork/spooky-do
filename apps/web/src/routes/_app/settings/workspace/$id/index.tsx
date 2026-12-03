import { createFileRoute, redirect } from "@tanstack/react-router";
import { meQuery } from "../../../../../lib/me";
import { firstWorkspaceSettingsPage } from "../../../../../lib/settings-nav";

/**
 * Bare /settings/workspace/{id} opens the first page the person's role may use (feature 016
 * contracts/ui-routes.md). Someone outside the workspace stays here and gets the layout's "not
 * found".
 */
export const Route = createFileRoute("/_app/settings/workspace/$id/")({
  beforeLoad: async ({ context, params }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    const workspace = me.workspaces.find((w) => w.id === params.id);
    if (workspace) {
      throw redirect({
        to: `/settings/workspace/$id/${firstWorkspaceSettingsPage(workspace.role)}`,
        params: { id: params.id },
      });
    }
  },
});
