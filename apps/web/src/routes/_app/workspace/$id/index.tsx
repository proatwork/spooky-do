import { createFileRoute } from "@tanstack/react-router";
import { ProjectList } from "../../../../components/projects/ProjectList";
import { useWorkspace } from "../../../../lib/me";

/** The workspace home: its projects (feature 003 FR-006), replacing 002's empty state. */
export const Route = createFileRoute("/_app/workspace/$id/")({
  component: WorkspaceHome,
});

function WorkspaceHome() {
  const { id } = Route.useParams();
  const { workspace } = useWorkspace(id);
  if (!workspace) return null;
  const canCreate = workspace.role !== "viewer" && !workspace.archived;
  return <ProjectList workspaceId={id} canCreate={canCreate} />;
}
