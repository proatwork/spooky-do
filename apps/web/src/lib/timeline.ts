/**
 * A task's timeline and a project's activity (feature 004 contracts/http-api.md, research R8):
 * the queries, the "Comments only" preference, and the sentence for each recorded change. The API
 * returns changes as recorded; every word on screen comes from the catalogue here.
 */
import { ACTIVITY_EXCERPT_LENGTH, type ChangeAction, MENTION_PATTERN } from "@ppm/shared";
import { infiniteQueryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import type { TFunction } from "i18next";
import { useState } from "react";
import { api, unwrap } from "./api";
import { formatDueDate } from "./due-date";
import type { Column } from "./projects";
import { taskKeys } from "./tasks";

type TimelineEndpoint = (typeof api.api.workspaces)[":id"]["tasks"][":ref"]["timeline"];
type ActivityEndpoint = (typeof api.api.workspaces)[":id"]["projects"][":key"]["activity"];
export type TimelinePage = InferResponseType<TimelineEndpoint["$get"], 200>;
export type TimelineEntry = TimelinePage["items"][number];
export type ActivityPage = InferResponseType<ActivityEndpoint["$get"], 200>;
export type ActivityEntry = ActivityPage["items"][number];
export type Person = TimelinePage["people"][string];
export type TimelineComment = NonNullable<TimelineEntry["comment"]>;

export type TimelineFilter = "all" | "comments";

/**
 * Under the task's own key, and the project's, so 003's refetches (and live messages) that name a
 * task or project also refresh its history (research R10).
 */
export const timelineKeys = {
  task: (workspaceId: string, ref: string) =>
    [...taskKeys.one(workspaceId, ref), "timeline"] as const,
  taskFiltered: (workspaceId: string, ref: string, filter: TimelineFilter) =>
    [...timelineKeys.task(workspaceId, ref), filter] as const,
  project: (workspaceId: string, key: string) =>
    [...taskKeys.project(workspaceId, key), "activity"] as const,
  projectFiltered: (workspaceId: string, key: string, filter: TimelineFilter) =>
    [...timelineKeys.project(workspaceId, key), filter] as const,
};

const filterQuery = (filter: TimelineFilter, cursor: string | undefined) => ({
  ...(filter === "comments" ? { filter } : {}),
  ...(cursor ? { cursor } : {}),
});

/** Pages newest first; the timeline shows them reversed, oldest at the top (research R9). */
export const timelineQuery = (
  workspaceId: string,
  ref: string,
  filter: TimelineFilter,
  /** Feature 006 research R7: the first page reaches down to this entry's sequence. */
  through?: number,
) =>
  infiniteQueryOptions({
    queryKey:
      through === undefined
        ? timelineKeys.taskFiltered(workspaceId, ref, filter)
        : ([...timelineKeys.taskFiltered(workspaceId, ref, filter), { through }] as const),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: TimelinePage) => last.nextCursor ?? undefined,
    queryFn: ({ pageParam }) =>
      unwrap<TimelinePage>(
        api.api.workspaces[":id"].tasks[":ref"].timeline.$get({
          param: { id: workspaceId, ref },
          query: {
            ...filterQuery(filter, pageParam),
            ...(through !== undefined && !pageParam ? { through: String(through) } : {}),
          },
        }),
      ),
  });

export const activityQuery = (workspaceId: string, key: string, filter: TimelineFilter) =>
  infiniteQueryOptions({
    queryKey: timelineKeys.projectFiltered(workspaceId, key, filter),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: ActivityPage) => last.nextCursor ?? undefined,
    queryFn: ({ pageParam }) =>
      unwrap<ActivityPage>(
        api.api.workspaces[":id"].projects[":key"].activity.$get({
          param: { id: workspaceId, key },
          query: filterQuery(filter, pageParam),
        }),
      ),
  });

/** Every page's people and tasks, merged: later pages may name someone earlier ones didn't. */
export function mergedMaps(pages: readonly Pick<TimelinePage, "people" | "tasks">[] | undefined) {
  const people: Record<string, Person> = {};
  const tasks: Record<string, { ref: string; title: string }> = {};
  for (const page of pages ?? []) {
    Object.assign(people, page.people);
    Object.assign(tasks, page.tasks);
  }
  return { people, tasks };
}

// ---------------------------------------------------------------------------------------------
// The filter, remembered in this browser (data-model.md "Browser state", FR-015)

export const TIMELINE_FILTER_KEY = "ppm.timeline.filter";

export function rememberedFilter(): TimelineFilter {
  try {
    return localStorage.getItem(TIMELINE_FILTER_KEY) === "comments" ? "comments" : "all";
  } catch {
    return "all";
  }
}

export function useTimelineFilter(): [TimelineFilter, (filter: TimelineFilter) => void] {
  const [filter, setFilter] = useState(rememberedFilter);
  return [
    filter,
    (next) => {
      setFilter(next);
      try {
        localStorage.setItem(TIMELINE_FILTER_KEY, next);
      } catch {
        // Not remembering is harmless; "All activity" is the default.
      }
    },
  ];
}

// ---------------------------------------------------------------------------------------------
// Sentences (spec Communication "Change sentences")

export interface SentenceContext {
  people: Readonly<Record<string, Person>>;
  tasks: Readonly<Record<string, { ref: string; title: string }>>;
  columns: readonly Pick<Column, "id" | "name">[];
  t: TFunction;
  language: string;
}

type Entry = Pick<TimelineEntry, "action" | "actorId" | "changes">;
type Sentences = (entry: Entry, ctx: SentenceContext, person: string) => string[];

const str = (value: unknown) => (typeof value === "string" ? value : null);
const ids = (value: unknown) =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

function personName(ctx: SentenceContext, id: string): string {
  return ctx.people[id]?.name ?? ctx.t("timeline.someone");
}

function taskName(ctx: SentenceContext, id: string | null): string {
  const task = id ? ctx.tasks[id] : undefined;
  return task ? `${task.ref} ${task.title}` : ctx.t("timeline.aTask");
}

function columnName(ctx: SentenceContext, id: string | null): string {
  return ctx.columns.find((c) => c.id === id)?.name ?? ctx.t("timeline.unknownColumn");
}

function peopleList(ctx: SentenceContext, list: string[]): string {
  const names = list.map((id) => personName(ctx, id));
  return new Intl.ListFormat(ctx.language, { style: "long", type: "conjunction" }).format(names);
}

/**
 * One builder per recorded action. Typed over every action, so a feature that adds one can't
 * forget its sentence (SC-004).
 */
const SENTENCES: Record<ChangeAction, Sentences> = {
  "task.created": (_e, { t }, person) => [t("timeline.created", { person })],
  "task.updated": ({ changes: c }, { t, language }, person) => {
    const out: string[] = [];
    const title = str(c.title);
    const fromTitle = str(c.fromTitle);
    if (title !== null) {
      out.push(
        fromTitle !== null
          ? t("timeline.renamed", { person, old: fromTitle, new: title })
          : t("timeline.renamedTo", { person, new: title }),
      );
    }
    if (c.descriptionChanged) out.push(t("timeline.description", { person }));
    if (str(c.priority) !== null) {
      out.push(
        c.priority === "none"
          ? t("timeline.priorityCleared", { person })
          : t("timeline.priority", {
              person,
              priority: t(`tasks.priorities.${c.priority as "low"}`),
            }),
      );
    }
    if ("dueDate" in c) {
      const date = str(c.dueDate);
      out.push(
        date === null
          ? t("timeline.dueDateCleared", { person })
          : t("timeline.dueDate", { person, date: formatDueDate(date, language) }),
      );
    }
    return out.length > 0 ? out : [t("timeline.change", { person })];
  },
  "task.moved": ({ changes: c }, ctx, person) => {
    const to = columnName(ctx, str(c.columnId));
    const from = str(c.fromColumnId);
    return [
      from === null
        ? ctx.t("timeline.movedTo", { person, to })
        : ctx.t("timeline.moved", { person, from: columnName(ctx, from), to }),
    ];
  },
  "task.reparented": ({ changes: c }, ctx, person) => {
    const parent = str(c.parentId);
    return [
      parent === null
        ? ctx.t("timeline.topLevel", { person })
        : ctx.t("timeline.reparented", { person, task: taskName(ctx, parent) }),
    ];
  },
  "task.archived": ({ changes: c }, ctx, person) => {
    const root = str(c.archiveRootId);
    return [
      root === null
        ? ctx.t("timeline.archived", { person })
        : ctx.t("timeline.archivedWith", { person, task: taskName(ctx, root) }),
    ];
  },
  // A subtask restored with its parent says the same; the parent's own entry names it.
  "task.restored": (_e, { t }, person) => [t("timeline.restored", { person })],
  "task.assignees_changed": ({ changes: c }, ctx, person) => {
    const out: string[] = [];
    const added = ids(c.added);
    const removed = ids(c.removed);
    if (added.length > 0)
      out.push(ctx.t("timeline.assigned", { person, people: peopleList(ctx, added) }));
    if (removed.length > 0) {
      out.push(ctx.t("timeline.unassigned", { person, people: peopleList(ctx, removed) }));
    }
    return out.length > 0 ? out : [ctx.t("timeline.change", { person })];
  },
  "comment.created": (_e, { t }, person) => [t("timeline.commented", { person })],
  "comment.edited": (_e, { t }, person) => [t("timeline.commentEdited", { person })],
  "comment.deleted": (_e, { t }, person) => [t("timeline.commentDeleted", { person })],
  // Never listed (feature 006 research R11); worded anyway so no action is left without words.
  "task.followed": (_e, { t }, person) => [t("timeline.followed", { person })],
  "task.unfollowed": (_e, { t }, person) => [t("timeline.unfollowed", { person })],
  "project.created": (_e, { t }, person) => [t("timeline.projectCreated", { person })],
  "project.updated": ({ changes: c }, { t }, person) => {
    const out: string[] = [];
    const name = str(c.name);
    if (name !== null) out.push(t("timeline.projectRenamed", { person, name }));
    if ("description" in c) out.push(t("timeline.projectDescription", { person }));
    if (typeof c.showSubtasksOnBoard === "boolean") {
      out.push(
        t(
          c.showSubtasksOnBoard
            ? "timeline.projectSubtasksShown"
            : "timeline.projectSubtasksHidden",
          {
            person,
          },
        ),
      );
    }
    return out.length > 0 ? out : [t("timeline.change", { person })];
  },
  "project.archived": (_e, { t }, person) => [t("timeline.projectArchived", { person })],
  "project.restored": (_e, { t }, person) => [t("timeline.projectRestored", { person })],
};

/** The plain sentences for a recorded change, each naming who did it (FR-013). */
export function sentencesFor(entry: Entry, ctx: SentenceContext): string[] {
  const person = personName(ctx, entry.actorId);
  const build = SENTENCES[entry.action as ChangeAction];
  return build ? build(entry, ctx, person) : [ctx.t("timeline.change", { person })];
}

/** "via the API", "via MCP" or "via a plugin"; nothing for the app itself (FR-014). */
export function viaFor(entry: Pick<TimelineEntry, "via">, t: TFunction): string | null {
  return entry.via === "app" ? null : t(`timeline.via.${entry.via}`);
}

/** A cut-off mention token at the end of an excerpt, e.g. `@[Ana Po`. */
const PARTIAL_MENTION = /@\[[^\]\n]*(\]\([^)\s]*)?$/;

/**
 * A comment's start as plain text for the project's activity (FR-018): mentions read as
 * "@{current name}", and a cut-off one is dropped. "…" when the comment goes on.
 */
export function excerptText(
  excerpt: string,
  people: Readonly<Record<string, Pick<Person, "name">>>,
): string {
  const cut = [...excerpt].length >= ACTIVITY_EXCERPT_LENGTH;
  const whole = cut ? excerpt.replace(PARTIAL_MENTION, "") : excerpt;
  const text = whole.replace(MENTION_PATTERN, (_m, label: string, id: string) => {
    return `@${people[id]?.name ?? label}`;
  });
  return cut ? `${text.trimEnd()}…` : text;
}
