/**
 * Task search (feature 010 research R3–R6): FTS5 matches of tasks (and, when asked, comments),
 * narrowed by the compiled filters, ranked by BM25, with highlights and ancestor chains. Two
 * batches: the page with its total, value checks and task-number jump; then the page's
 * highlights, comment excerpts and ancestors.
 */
import {
  MAX_SEARCH_RESULTS,
  type ParsedQuery,
  type Priority,
  parseQuery,
  SEARCH_PAGE_SIZE,
  type StatusCategory,
} from "@ppm/shared";
import { type RawBuilder, sql } from "kysely";
import { AppError } from "../http/errors";
import { raw } from "./change-events";
import { getDb } from "./db";
import { compileQuery, type SearchProblem, type SearchScope } from "./search-compile";
import { ancestorsQuery, groupAncestors, type TaskAncestor } from "./tasks";

/** A piece of highlighted text (contracts "Segment"). */
export interface Segment {
  text: string;
  match: boolean;
}

export interface SearchResult {
  task: {
    id: string;
    ref: string;
    title: string;
    columnId: string;
    statusCategory: StatusCategory;
    priority: Priority;
    dueDate: string | null;
    archivedAt: number | null;
  };
  workspace: { id: string; name: string };
  project: { key: string; name: string };
  column: { name: string };
  ancestors: TaskAncestor[];
  title: Segment[];
  excerpt: Segment[] | null;
  comment: { id: string; excerpt: Segment[] } | null;
}

export interface SearchPage {
  items: SearchResult[];
  nextCursor: string | null;
  total: number;
  problems: SearchProblem[];
  jump: { ref: string; workspaceId: string } | null;
}

export type SearchWhere =
  | { kind: "member"; userId: string }
  | { kind: "workspace"; workspaceId: string }
  | { kind: "project"; workspaceId: string; key: string };

export interface SearchInput {
  q: string;
  where: SearchWhere;
  actorId: string;
  comments: boolean;
  cursor: string | undefined;
  timeZone: string;
  now: number;
}

const START = "\u0002";
const END = "\u0003";

/** FTS5 `highlight()`/`snippet()` output with START/END markers, as segments (research R6). */
export function segments(marked: string | null): Segment[] | null {
  if (marked === null) return null;
  const out: Segment[] = [];
  for (const [i, part] of marked.split(new RegExp(`[${START}${END}]`)).entries()) {
    if (part) out.push({ text: part, match: i % 2 === 1 });
  }
  return out;
}

function scopeOf(where: SearchWhere, actorId: string): SearchScope {
  switch (where.kind) {
    case "member":
      return {
        workspaces: sql`select m.organizationId from member m where m.userId = ${where.userId}`,
        actorId,
      };
    case "workspace":
      return { workspaces: sql`select ${where.workspaceId}`, actorId };
    case "project":
      return {
        workspaces: sql`select ${where.workspaceId}`,
        projectId: sql`(select id from project where workspace_id = ${where.workspaceId}
          and key = ${where.key.toUpperCase()})`,
        actorId,
      };
  }
}

/** Task ids matching the words (tasks, and comments when asked), with their best score. */
function hitsSql(match: string, comments: boolean): RawBuilder<unknown> {
  const tasks = sql`select s.task_id, bm25(task_fts, 10.0, 1.0) as score
    from task_fts join task_search s on s.rowid = task_fts.rowid where task_fts match ${match}`;
  if (!comments) return tasks;
  return sql`select task_id, min(score) as score from (
      ${tasks}
      union all
      select c.task_id, bm25(comment_fts) as score
      from comment_fts join comment_search cs on cs.rowid = comment_fts.rowid
      join comment c on c.id = cs.comment_id
      where comment_fts match ${match} and c.body is not null)
    group by task_id`;
}

/**
 * The ids of tasks a query selects within a scope, for narrowing other reads (the board's column
 * pages, research R8). Null when the query has no words and no filters.
 */
export function matchingTaskIds(
  query: ParsedQuery,
  where: SearchWhere,
  actorId: string,
  timeZone: string,
  now: number,
): { ids: RawBuilder<unknown>; problems: SearchProblem[]; checks: ReturnType<typeof checksSql> } {
  const compiled = compileQuery(query, scopeOf(where, actorId), timeZone, now);
  const from = compiled.match
    ? sql`(${hitsSql(compiled.match, false)}) h join task t on t.id = h.task_id`
    : sql`task t`;
  return {
    ids: sql`select t.id from ${from} join project p on p.id = t.project_id
      where ${compiled.where}`,
    problems: compiled.problems,
    checks: checksSql(compiled.checks),
  };
}

function checksSql(checks: ReturnType<typeof compileQuery>["checks"]) {
  return {
    sql:
      checks.length > 0
        ? sql`select ${sql.join(checks.map((c, i) => sql`${c.exists} as ${sql.raw(`c${i}`)}`))}`
        : null,
    read(row: Record<string, unknown> | undefined): SearchProblem[] {
      return checks
        .filter((_, i) => Number(row?.[`c${i}`] ?? 0) === 0)
        .map((c) => ({ code: c.code, raw: c.raw }));
    },
  };
}

interface PageRow {
  id: string;
  number: number;
  title: string;
  column_id: string;
  status_category: StatusCategory;
  priority: Priority;
  due_date: string | null;
  archived_at: number | null;
  project_key: string;
  project_name: string;
  workspace_id: string;
  workspace_name: string;
  column_name: string;
}

function offsetOf(cursor: string | undefined): number {
  const n = cursor ? Number.parseInt(cursor, 10) : 0;
  return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_SEARCH_RESULTS) : 0;
}

/** One page of a search (contracts `GET /search`). */
export async function searchTasks(d1: D1Database, input: SearchInput): Promise<SearchPage> {
  const db = getDb(d1);
  const parsed = parseQuery(input.q);
  // A reference that isn't a task you can see searches as text (spec Edge Cases).
  const query: ParsedQuery = parsed.ref
    ? { ...parsed, words: [parsed.ref.key, String(parsed.ref.number)] }
    : parsed;
  const scope = scopeOf(input.where, input.actorId);
  const compiled = compileQuery(query, scope, input.timeZone, input.now);
  const checks = checksSql(compiled.checks);
  const offset = offsetOf(input.cursor);
  const from = compiled.match
    ? sql`(${hitsSql(compiled.match, input.comments)}) h join task t on t.id = h.task_id`
    : sql`task t`;
  const base = sql`from ${from} join project p on p.id = t.project_id
    join "organization" o on o.id = t.workspace_id
    join workflow_column c on c.id = t.column_id
    where ${compiled.where}`;
  const order = compiled.match ? sql`h.score, t.id` : sql`t.updated_at desc, t.id`;

  const statements = [
    raw(
      db,
      sql`select t.id, t.number, t.title, t.column_id, t.status_category, t.priority, t.due_date,
          t.archived_at, p.key as project_key, p.name as project_name, o.id as workspace_id,
          o.name as workspace_name, c.name as column_name
        ${base} order by ${order} limit ${SEARCH_PAGE_SIZE + 1} offset ${offset}`,
    ),
    raw(db, sql`select count(*) as n from (select 1 ${base} limit ${MAX_SEARCH_RESULTS})`),
    raw(
      db,
      parsed.ref
        ? sql`select p.key, t.number, t.workspace_id from task t join project p on p.id = t.project_id
            where t.workspace_id in (${scope.workspaces}) and p.key = ${parsed.ref.key}
              and t.number = ${parsed.ref.number}`
        : sql`select null where 0`,
    ),
    raw(db, checks.sql ?? sql`select 1 as none`),
    raw(
      db,
      input.where.kind === "project" ? sql`select (${scope.projectId}) as id` : sql`select 1 as id`,
    ),
  ];
  const [pageRows, totalRows, jumpRows, checkRows, projectRows] = await db.batch(statements);
  if (!projectRows?.rows[0]?.id) throw new AppError("NOT_FOUND");
  const rows = (pageRows?.rows ?? []) as unknown as PageRow[];
  const page = rows.slice(0, SEARCH_PAGE_SIZE);
  const ids = JSON.stringify(page.map((r) => r.id));
  const jumpRow = jumpRows?.rows[0] as
    | { key: string; number: number; workspace_id: string }
    | undefined;

  let titles = new Map<string, { title: string | null; excerpt: string | null }>();
  let commentHits = new Map<string, { id: string; excerpt: string }>();
  let ancestors = new Map<string, TaskAncestor[]>();
  if (page.length > 0) {
    const extra = [
      ancestorsQuery(db, sql`select value from json_each(${ids})`),
      ...(compiled.match
        ? [
            raw(
              db,
              sql`select s.task_id, highlight(task_fts, 0, ${START}, ${END}) as title,
                  snippet(task_fts, 1, ${START}, ${END}, '…', 16) as excerpt
                from task_fts join task_search s on s.rowid = task_fts.rowid
                where task_fts match ${compiled.match}
                  and s.task_id in (select value from json_each(${ids}))`,
            ),
          ]
        : []),
      ...(compiled.match && input.comments
        ? [
            raw(
              db,
              sql`select c.task_id, c.id, snippet(comment_fts, 0, ${START}, ${END}, '…', 16) as excerpt
                from comment_fts join comment_search cs on cs.rowid = comment_fts.rowid
                join comment c on c.id = cs.comment_id
                where comment_fts match ${compiled.match} and c.body is not null
                  and c.task_id in (select value from json_each(${ids}))
                order by bm25(comment_fts)`,
            ),
          ]
        : []),
    ];
    const [ancestorRows, highlightRows, commentRows] = await db.batch(extra);
    ancestors = groupAncestors(ancestorRows?.rows ?? []);
    titles = new Map(
      ((highlightRows?.rows ?? []) as { task_id: string; title: string; excerpt: string }[]).map(
        (r) => [r.task_id, { title: r.title, excerpt: r.excerpt }],
      ),
    );
    commentHits = new Map();
    for (const r of (commentRows?.rows ?? []) as {
      task_id: string;
      id: string;
      excerpt: string;
    }[]) {
      if (!commentHits.has(r.task_id)) commentHits.set(r.task_id, { id: r.id, excerpt: r.excerpt });
    }
  }

  const items: SearchResult[] = page.map((r) => {
    const marked = titles.get(r.id);
    const excerpt = segments(marked?.excerpt ?? null);
    const comment = commentHits.get(r.id);
    return {
      task: {
        id: r.id,
        ref: `${r.project_key}-${r.number}`,
        title: r.title,
        columnId: r.column_id,
        statusCategory: r.status_category,
        priority: r.priority,
        dueDate: r.due_date,
        archivedAt: r.archived_at,
      },
      workspace: { id: r.workspace_id, name: r.workspace_name },
      project: { key: r.project_key, name: r.project_name },
      column: { name: r.column_name },
      ancestors: ancestors.get(r.id) ?? [],
      title: segments(marked?.title ?? null) ?? [{ text: r.title, match: false }],
      // Only an excerpt that shows a match is worth showing.
      excerpt: excerpt?.some((s) => s.match) ? excerpt : null,
      comment: comment ? { id: comment.id, excerpt: segments(comment.excerpt) ?? [] } : null,
    };
  });
  return {
    items,
    nextCursor:
      rows.length > SEARCH_PAGE_SIZE && offset + SEARCH_PAGE_SIZE < MAX_SEARCH_RESULTS
        ? String(offset + SEARCH_PAGE_SIZE)
        : null,
    total: Number(totalRows?.rows[0]?.n ?? 0),
    problems: [...compiled.problems, ...checks.read(checkRows?.rows[0])],
    jump: jumpRow
      ? { ref: `${jumpRow.key}-${jumpRow.number}`, workspaceId: jumpRow.workspace_id }
      : null,
  };
}
