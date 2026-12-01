/**
 * One task's body, shared by the task drawer and the full page (feature 005 research R5, R14): for
 * a subtask "↗ Subtask of {parent}" and the path of ancestors, the number and the title edited in
 * place, then the description, the Subtasks section and the task's Activity (feature 004). The
 * shells add the header actions and the properties; `properties` goes between the title and the
 * description, so on the full page the Properties panel comes before the description in DOM
 * order, as it does on screen on phones.
 */
import { MAX_TASK_DESCRIPTION_LENGTH, MAX_TASK_TITLE_LENGTH } from "@ppm/shared";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { useWorkspace } from "../../lib/me";
import { useArchivedBy } from "../../lib/project-live";
import type { Column, Project } from "../../lib/projects";
import { patchTask, type TaskDetail as TaskDetailData, type TaskPatch } from "../../lib/tasks";
import { ParentIcon } from "../icons";
import { InlineMarkdown } from "../ui/inline-markdown";
import { InlineText } from "../ui/inline-text";
import { Skeleton } from "../ui/states";
import { FilesSection } from "./FilesSection";
import { Subtasks } from "./Subtasks";
import { TaskFilesProvider } from "./TaskFiles";
import { useStoreTask } from "./TaskProperties";
import { type ClosedReason, Timeline } from "./Timeline";

/**
 * The full page's grid (research R14): head, properties and body in DOM order; on wide screens the
 * properties sit in a sticky column on the right. Its breakpoint is the sidebar's (feature 002).
 */
const SLOT = "\u2063";

const PAGE_GRID =
  "grid min-w-0 gap-6 [grid-template-areas:'head'_'props'_'body'] md:grid-cols-[minmax(0,1fr)_18rem] md:gap-x-10 md:[grid-template-areas:'head_props'_'body_props']";

export function TaskDetail({
  workspaceId,
  project,
  columns,
  data,
  canEdit,
  isAdmin = false,
  headingLevel = 1,
  properties,
  layout = "drawer",
  placeholder = false,
  highlight,
  through,
  onHighlightShown,
}: {
  workspaceId: string;
  project: Project;
  columns: Column[];
  data: TaskDetailData;
  canEdit: boolean;
  /** A workspace or deployment admin, who may delete anyone's comment (feature 004 FR-004). */
  isAdmin?: boolean;
  /** 1 on the full page, 2 in the drawer, where the project's name is the page's `h1`. */
  headingLevel?: 1 | 2;
  /** The full page's Properties panel, placed between the title and the description. */
  properties?: ReactNode;
  layout?: "drawer" | "page";
  /** The cached card stands in while the task loads: nothing is editable yet. */
  placeholder?: boolean;
  /** Feature 006: the timeline entry a notification opened, and its sequence; see `Timeline`. */
  highlight?: { eventId: string };
  through?: number;
  onHighlightShown?: () => void;
}) {
  const { t } = useTranslation();
  const store = useStoreTask(workspaceId, project.key);
  const { task } = data;
  const archivedByName = useArchivedBy(workspaceId, [
    task.ref,
    ...task.ancestors.map((a) => a.ref),
  ]);
  const editable = canEdit && !data.projectArchived && task.archivedAt === null && !placeholder;
  const { workspace } = useWorkspace(workspaceId);
  // Why comments are closed, if they are (feature 004 FR-006).
  const closed: ClosedReason = workspace?.archived
    ? "workspace"
    : workspace?.role === "viewer" || !canEdit
      ? "viewer"
      : data.projectArchived
        ? "project"
        : task.archivedAt !== null
          ? "task"
          : null;

  async function save(patch: TaskPatch) {
    const { task: saved } = await patchTask(workspaceId, task.ref, patch).catch((e: unknown) => {
      throw new Error(e instanceof ApiError ? e.message : t("tasks.saveFailed"));
    });
    store(saved);
  }

  const parent = task.ancestors.at(-1);
  // "Subtask of {task}" around the parent's link, wherever a language puts the placeholder.
  const subtaskOf = t("taskPage.subtaskOf", { task: SLOT }).split(SLOT);
  const Heading = headingLevel === 1 ? "h1" : "h2";
  // Subtasks and Activity sit one level below the title.
  const sectionLevel = headingLevel === 1 ? 2 : 3;
  const page = layout === "page";

  const head = (
    <header className={`flex min-w-0 flex-col gap-2 ${page ? "[grid-area:head]" : ""}`}>
      {archivedByName && task.archivedAt !== null ? (
        <p
          role="status"
          className="rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink"
        >
          {t("tasks.archivedBy", { person: archivedByName })}
        </p>
      ) : null}
      {parent ? (
        <>
          <p className="flex min-w-0 items-center gap-1 text-sm text-muted">
            <ParentIcon className="shrink-0" />
            <span className="min-w-0 break-words">
              {subtaskOf[0]}
              <Link
                to="/workspace/$id/t/$ref"
                params={{ id: workspaceId, ref: parent.ref }}
                className="text-accent underline"
              >
                {parent.title}
              </Link>
              {subtaskOf[1]}
            </span>
          </p>
          <nav aria-label={t("tasks.path")} className="text-sm">
            <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-muted">
              <li>
                <Link
                  to="/workspace/$id/p/$key"
                  params={{ id: workspaceId, key: project.key }}
                  className="text-accent underline"
                >
                  {project.name}
                </Link>
              </li>
              {task.ancestors.map((a) => (
                <li key={a.id} className="flex min-w-0 items-center gap-1.5">
                  <span aria-hidden="true">›</span>
                  <Link
                    to="/workspace/$id/t/$ref"
                    params={{ id: workspaceId, ref: a.ref }}
                    className="min-w-0 break-words text-accent underline"
                  >
                    {a.title}
                  </Link>
                </li>
              ))}
            </ol>
          </nav>
        </>
      ) : null}
      {/* The number isn't repeated above the title: the drawer's header and the full page's
          breadcrumb already show it (owner, 2026-11-28). */}
      <InlineText
        label={t("tasks.titleLabel")}
        value={task.title}
        maxLength={MAX_TASK_TITLE_LENGTH}
        readOnly={!editable}
        onSave={(title) => save({ title })}
        display={(v) => (
          <Heading className="text-2xl font-semibold break-words text-ink">{v}</Heading>
        )}
      />
    </header>
  );

  const body = (
    <TaskFilesProvider workspaceId={workspaceId} taskRef={task.ref}>
      <div className={`flex min-w-0 flex-col gap-8 ${page ? "[grid-area:body]" : ""}`}>
        {placeholder ? (
          <Skeleton rows={3} />
        ) : (
          <InlineMarkdown
            label={t("tasks.descriptionLabel")}
            value={task.description ?? ""}
            maxLength={MAX_TASK_DESCRIPTION_LENGTH}
            readOnly={!editable}
            onSave={(description) => save({ description })}
            uploads={{ workspaceId, taskRef: task.ref }}
          />
        )}
        {placeholder ? null : (
          <>
            <Subtasks
              workspaceId={workspaceId}
              project={project}
              task={task}
              columns={columns}
              editable={editable}
              headingLevel={sectionLevel}
            />
            <FilesSection
              // Uploads and their errors belong to one task, never the next one opened.
              key={task.ref}
              workspaceId={workspaceId}
              taskRef={task.ref}
              editable={editable}
              isAdmin={isAdmin}
              headingLevel={sectionLevel}
            />
            <Timeline
              // A fresh composer per task: a draft never follows the person to another task.
              key={task.ref}
              workspaceId={workspaceId}
              projectKey={project.key}
              taskRef={task.ref}
              columns={columns}
              closed={closed}
              isAdmin={isAdmin}
              headingLevel={sectionLevel}
              {...(highlight ? { highlight } : {})}
              {...(through !== undefined ? { through } : {})}
              {...(onHighlightShown ? { onHighlightShown } : {})}
            />
          </>
        )}
      </div>
    </TaskFilesProvider>
  );

  return (
    <article className={page ? PAGE_GRID : "flex min-w-0 flex-col gap-6"}>
      {head}
      {properties ? (
        <div className={page ? "[grid-area:props] md:sticky md:top-4 md:self-start" : ""}>
          {properties}
        </div>
      ) : null}
      {body}
    </article>
  );
}
