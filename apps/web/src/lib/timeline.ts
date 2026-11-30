/**
 * A task's timeline and a project's activity (feature 004 contracts/http-api.md, research R8):
 * the queries, the "Comments only" preference, and the sentence for each recorded change. The API
 * returns changes as recorded; every word on screen comes from the catalogue here.
 */
import {
  excerptText,
  type SentenceContext as SharedSentenceContext,
  sentencesFor as sharedSentencesFor,
  viaFor as sharedViaFor,
  type Translate,
} from "@ppm/shared";
import { infiniteQueryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import type { TFunction } from "i18next";
import { useState } from "react";
import { api, unwrap } from "./api";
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
export function mergedMaps(
  pages: readonly Pick<TimelinePage, "people" | "tasks" | "columns">[] | undefined,
) {
  const people: Record<string, Person> = {};
  const tasks: Record<string, { ref: string; title: string }> = {};
  const columnNames: Record<string, { name: string }> = {};
  for (const page of pages ?? []) {
    Object.assign(people, page.people);
    Object.assign(tasks, page.tasks);
    Object.assign(columnNames, page.columns);
  }
  return { people, tasks, columnNames };
}

/**
 * The columns sentences can name: the project's current ones, then any the entries refer to that
 * are gone from it, removed or from an earlier workflow (feature 009 research R6).
 */
export function historyColumns(
  current: readonly Pick<Column, "id" | "name">[],
  names: Readonly<Record<string, { name: string }>>,
): Pick<Column, "id" | "name">[] {
  const known = new Set(current.map((c) => c.id));
  const gone = Object.entries(names)
    .filter(([id]) => !known.has(id))
    .map(([id, { name }]) => ({ id, name }));
  return [...current, ...gone];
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
// Sentences (spec Communication "Change sentences"): built in @ppm/shared so email digests use
// the same words (feature 007 research R8). Here they take i18next's typed `t`.

export interface SentenceContext {
  people: Readonly<Record<string, Person>>;
  tasks: Readonly<Record<string, { ref: string; title: string }>>;
  columns: readonly Pick<Column, "id" | "name">[];
  t: TFunction;
  language: string;
}

type Entry = Pick<TimelineEntry, "action" | "actorId" | "changes">;

/** The shared builders' context: the same, with `t` as a plain string-keyed function. */
export function sharedContext(ctx: SentenceContext): SharedSentenceContext {
  return { ...ctx, t: ctx.t as unknown as Translate };
}

/** The plain sentences for a recorded change, each naming who did it (FR-013). */
export function sentencesFor(entry: Entry, ctx: SentenceContext): string[] {
  return sharedSentencesFor(entry, sharedContext(ctx));
}

/** "via the API", "via MCP" or "via a plugin"; nothing for the app itself (FR-014). */
export function viaFor(entry: Pick<TimelineEntry, "via">, t: TFunction): string | null {
  return sharedViaFor(entry, t as unknown as Translate);
}

export { excerptText };
