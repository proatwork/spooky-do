import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { FilteredTree } from "../../../../../../components/search/FilteredTree";
import { ProjectFilter, useProjectFilter } from "../../../../../../components/search/ProjectFilter";
import { TaskTree } from "../../../../../../components/tasks/TaskTree";
import { projectQuery, rememberView } from "../../../../../../lib/projects";

/**
 * A project's list view (feature 003 FR-020, FR-022). With `?q=` it shows the matches under their
 * dimmed ancestors instead of the collapsible tree (feature 010 FR-016).
 */
export const Route = createFileRoute("/_app/workspace/$id_/p/$key/list")({
  component: ListPage,
});

function ListPage() {
  const { id, key } = Route.useParams();
  const project = useQuery(projectQuery(id, key));
  const filter = useProjectFilter();
  useEffect(() => rememberView(id, key, "list"), [id, key]);
  if (!project.data) return null;
  return (
    <div className="flex flex-col gap-3">
      <ProjectFilter workspaceId={id} columns={project.data.columns} filter={filter} />
      {filter.q ? (
        <FilteredTree workspaceId={id} projectKey={project.data.project.key} q={filter.q} />
      ) : (
        <TaskTree
          workspaceId={id}
          projectId={project.data.project.id}
          projectKey={project.data.project.key}
          columns={project.data.columns}
        />
      )}
    </div>
  );
}
