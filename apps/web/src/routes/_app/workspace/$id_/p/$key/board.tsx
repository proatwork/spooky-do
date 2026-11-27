import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Board } from "../../../../../../components/tasks/Board";
import { projectQuery } from "../../../../../../lib/projects";
import { useProjectAccess } from "./route";

/** A project's board (feature 003 User Story 1). */
export const Route = createFileRoute("/_app/workspace/$id_/p/$key/board")({
  component: BoardPage,
});

function BoardPage() {
  const { id, key } = Route.useParams();
  const project = useQuery(projectQuery(id, key));
  const { canEdit } = useProjectAccess(id);
  if (!project.data) return null;
  return (
    <Board
      workspaceId={id}
      projectKey={project.data.project.key}
      columns={project.data.columns}
      canEdit={canEdit && project.data.project.archivedAt === null}
    />
  );
}
