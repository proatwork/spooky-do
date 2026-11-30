/**
 * Task search (feature 010 research R3–R6): FTS5 matches of tasks (and, when asked, comments),
 * narrowed by the compiled filters, ranked by BM25, with highlights and ancestor chains. Two
 * batches: the page with its total, value checks and task-number jump; then the page's
 * highlights, comment excerpts and ancestors.
 */
import {
  MAX_SEARCH_RESULTS,
  type Priority,
  parseQuery,
  SEARCH_PAGE_SIZE,
  type StatusCategory,
} from "@ppm/shared";
import { sql } from "kysely";
import { AppError } from "../http/errors";
import { raw } from "./change-events";
import { getDb } from "./db";
import {
  checksSql,
  compileQuery,
  hitsSql,
  type SearchProblem,
  type SearchWhere,
  scopeOf,
} from "./search-compile";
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
  /** `eventId` and `sequence` open the task at that comment, as 006's deep links do. */
  comment: {
    id: string;
    excerpt: Segment[];
    eventId: string | null;
    sequence: number | null;
  } | null;
}

export interface SearchPage {
  items: SearchResult[];
  nextCursor: string | null;
  total: number;
  problems: SearchProblem[];
  jump: { ref: string; workspaceId: string } | null;
}

export type { SearchWhere };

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

/** The cursor's offset; null past the 1,000-result cap (research R3). */
function offsetOf(cursor: string | undefined): number | null {
  const n = cursor ? Number.parseInt(cursor, 10) : 0;
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n < MAX_SEARCH_RESULTS ? n : null;
}

/** One page of a search (contracts `GET /search`). */
export async function searchTasks(d1: D1Database, input: SearchInput): Promise<SearchPage> {
  const db = getDb(d1);
  const parsed = parseQuery(input.q);
  const scope = scopeOf(input.where, input.actorId);
  const compiled = compileQuery(parsed, scope, input.timeZone, input.now);
  const checks = checksSql(compiled.checks);
  const offset = offsetOf(input.cursor);
  if (offset === null) {
    return { items: [], nextCursor: null, total: 0, problems: [], jump: null };
  }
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
              and t.number = ${parsed.ref.number}
            order by t.workspace_id limit 2`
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
  // The same reference in two of the person's workspaces is ambiguous: list both, jump to neither.
  const jumpRow =
    (jumpRows?.rows.length ?? 0) === 1
      ? (jumpRows?.rows[0] as { key: string; number: number; workspace_id: string })
      : undefined;

  let titles = new Map<string, { title: string | null; excerpt: string | null }>();
  let commentHits = new Map<
    string,
    { id: string; excerpt: string; event_id: string | null; sequence: number | null }
  >();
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
              sql`select c.task_id, c.id, snippet(comment_fts, 0, ${START}, ${END}, '…', 16) as excerpt,
                  e.id as event_id, e.sequence
                from comment_fts join comment_search cs on cs.rowid = comment_fts.rowid
                join comment c on c.id = cs.comment_id
                left join change_event e on e.subject_type = 'task' and e.subject_id = c.task_id
                  and e.action = 'comment.created' and json_extract(e.changes, '$.commentId') = c.id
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
      event_id: string | null;
      sequence: number | null;
    }[]) {
      // Rows come best first: keep each task's best comment.
      if (!commentHits.has(r.task_id)) commentHits.set(r.task_id, r);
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
      comment: comment
        ? {
            id: comment.id,
            excerpt: segments(comment.excerpt) ?? [],
            eventId: comment.event_id,
            sequence: comment.sequence === null ? null : Number(comment.sequence),
          }
        : null,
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
