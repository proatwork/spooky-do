import { createFileRoute } from "@tanstack/react-router";
import { WorkspaceLayout } from "../../../../components/shell/WorkspaceLayout";

/** A workspace's daily pages: Home, My tasks, projects and tasks (feature 016 FR-017). */
export const Route = createFileRoute("/_app/workspace/$id")({
  component: function WorkspaceRoute() {
    return <WorkspaceLayout id={Route.useParams().id} />;
  },
});
