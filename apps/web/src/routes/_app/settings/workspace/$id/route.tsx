import { createFileRoute } from "@tanstack/react-router";
import { WorkspaceLayout } from "../../../../../components/shell/WorkspaceLayout";

/**
 * A workspace's Settings pages (feature 016 FR-009, FR-015): the same frame and guard as its
 * daily pages (research R2). The Settings menu lists them.
 */
export const Route = createFileRoute("/_app/settings/workspace/$id")({
  component: function WorkspaceSettingsRoute() {
    return <WorkspaceLayout id={Route.useParams().id} />;
  },
});
