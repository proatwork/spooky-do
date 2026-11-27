import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { TaskTree } from "../../../../../../components/tasks/TaskTree";
import { projectQuery, rememberView } from "../../../../../../lib/projects";

/** A project's list view (feature 003 FR-020, FR-022). */
export const Route = createFileRoute("/_app/workspace/$id_/p/$key/list")({
  component: ListPage,
});

function ListPage() {
  const { id, key } = Route.useParams();
  const project = useQuery(projectQuery(id, key));
  useEffect(() => rememberView(id, key, "list"), [id, key]);
  if (!project.data) return null;
  return (
    <TaskTree
      workspaceId={id}
      projectId={project.data.project.id}
      projectKey={project.data.project.key}
      columns={project.data.columns}
    />
  );
}
