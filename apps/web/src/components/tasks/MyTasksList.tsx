/**
 * My tasks (feature 006 User Story 5, contracts/ui-contract.md "My tasks"): open assigned tasks
 * by project, soonest due first. A row opens the task in the drawer over its project's board.
 */
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { formatDueDate } from "../../lib/due-date";
import { groupByProject, isOverdue, localToday, type MyTask } from "../../lib/my-tasks";
import { CalendarIcon, PriorityIcon, StatusIcon } from "../icons";
import { PRIORITY_LEVEL } from "../ui/priority";

export function MyTasksList({ workspaceId, items }: { workspaceId: string; items: MyTask[] }) {
  const { t, i18n } = useTranslation();
  const today = localToday();
  return (
    <div className="flex flex-col gap-6">
      {groupByProject(items, i18n.language).map((g) => (
        <section
          key={g.project.key}
          aria-labelledby={`my-${g.project.key}`}
          className="flex flex-col gap-1"
        >
          <h2
            id={`my-${g.project.key}`}
            className="flex items-baseline gap-2 text-sm font-semibold text-ink"
          >
            {g.project.name}
            <span className="text-xs font-normal text-muted">{g.items.length}</span>
          </h2>
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
            {g.items.map((task) => {
              const overdue = isOverdue(task.dueDate, today);
              return (
                <li key={task.id}>
                  <Link
                    to="/workspace/$id/p/$key/board"
                    params={{ id: workspaceId, key: task.project.key }}
                    search={{ task: task.ref }}
                    className="flex min-h-10 items-center gap-3 px-3 py-2 text-sm text-ink no-underline hover:bg-hover"
                  >
                    <StatusIcon category={task.column.category} className="shrink-0 text-muted" />
                    <span className="sr-only">{task.column.name}</span>
                    <span className="shrink-0 font-mono text-xs text-muted">{task.ref}</span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      {task.ancestors.length > 0 ? (
                        <span className="truncate text-xs text-muted">
                          {task.ancestors.map((a) => a.title).join(" / ")}
                        </span>
                      ) : null}
                      <span className="truncate">{task.title}</span>
                    </span>
                    {task.priority !== "none" ? (
                      <>
                        <PriorityIcon level={PRIORITY_LEVEL[task.priority]} className="shrink-0" />
                        <span className="sr-only">{t(`tasks.priorities.${task.priority}`)}</span>
                      </>
                    ) : null}
                    {task.dueDate ? (
                      <span
                        className={`flex shrink-0 items-center gap-1 text-xs ${overdue ? "font-semibold text-danger" : "text-muted"}`}
                      >
                        <CalendarIcon size={14} />
                        <span aria-hidden={overdue}>
                          {formatDueDate(task.dueDate, i18n.language)}
                        </span>
                        {overdue ? (
                          <span className="sr-only">
                            {t("myTasks.overdue", {
                              date: formatDueDate(task.dueDate, i18n.language),
                            })}
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
