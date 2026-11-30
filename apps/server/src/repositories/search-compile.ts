/**
 * Turns a parsed search query into SQL (feature 010 research R3, R7): an FTS5 `MATCH` expression
 * for the words, and conditions on the task (alias `t`, its project `p`) for the filters. Values
 * travel as bound parameters, lists as one JSON parameter, and no condition uses `LIKE`
 * (constitution XV). Names (labels, people, columns, parent tasks) are looked up only inside the
 * search's workspaces, and a `checks` query reports the values that matched nothing.
 */
import {
  type IsValue,
  labelNameKey,
  localDate,
  type ParsedQuery,
  PRIORITIES,
  parseTaskRef,
  type SearchFilter,
  type SearchFilterKey,
  zonedTime,
} from "@ppm/shared";
import { type RawBuilder, sql } from "kysely";

export type SearchProblemCode =
  | "unknown_filter"
  | "too_many_words"
  | "too_many_filters"
  | "unknown_label"
  | "unknown_person"
  | "unknown_column"
  | "bad_priority"
  | "bad_date"
  | "bad_state"
  | "unknown_task";

export interface SearchProblem {
  code: SearchProblemCode;
  raw: string;
}

/** Where a search looks: `workspaces` is SQL selecting workspace ids. */
export interface SearchScope {
  workspaces: RawBuilder<unknown>;
  projectId?: RawBuilder<unknown>;
  actorId: string;
}

export interface CompiledQuery {
  /** The FTS5 expression for the words, or null for a filters-only search. */
  match: string | null;
  /** Conditions on `t` (and `p`), already including scope and the archived rule. */
  where: RawBuilder<unknown>;
  /** Problems found without the database. */
  problems: SearchProblem[];
  /** Value checks to run with the search: `[raw, code, exists-SQL]`. */
  checks: { raw: string; code: SearchProblemCode; exists: RawBuilder<unknown> }[];
}

const DAY_MS = 24 * 60 * 60_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RELATIVE_DAYS = /^([+-])(\d{1,3})d$/;

/** A word as an FTS5 prefix term: quoted, so nothing typed is ever FTS syntax (spec Edge Cases). */
function ftsTerm(word: string): string {
  return `"${word.replaceAll('"', "")}"*`;
}

/** The words as one FTS5 expression, all required; null when there are none. */
export function matchExpression(words: readonly string[]): string | null {
  const terms = words.filter((w) => w.replaceAll('"', "") !== "").map(ftsTerm);
  return terms.length > 0 ? terms.join(" ") : null;
}

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whether `YYYY-MM-DD` is a day that exists (no 31 February). */
function realDate(date: string): boolean {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === date;
}

/** Monday of the week holding `date` (ISO weeks, as 007's weekly digest). */
function weekStart(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return addDays(date, -weekday);
}

/** A date value as an inclusive range of local dates, or null if it isn't one (research R7). */
export function dateRange(value: string, today: string): { from: string; to: string } | null {
  const v = value.toLowerCase();
  if (DATE.test(v)) return realDate(v) ? { from: v, to: v } : null;
  switch (v) {
    case "today":
      return { from: today, to: today };
    case "tomorrow": {
      const d = addDays(today, 1);
      return { from: d, to: d };
    }
    case "yesterday": {
      const d = addDays(today, -1);
      return { from: d, to: d };
    }
    case "this-week": {
      const from = weekStart(today);
      return { from, to: addDays(from, 6) };
    }
    case "next-week": {
      const from = addDays(weekStart(today), 7);
      return { from, to: addDays(from, 6) };
    }
    case "last-week": {
      const from = addDays(weekStart(today), -7);
      return { from, to: addDays(from, 6) };
    }
  }
  const rel = RELATIVE_DAYS.exec(v);
  if (rel) {
    const n = Number(rel[2]);
    return rel[1] === "+"
      ? { from: today, to: addDays(today, n) }
      : { from: addDays(today, -n), to: today };
  }
  return null;
}

/** Local midnight of a date in a zone, as epoch milliseconds. */
function midnight(date: string, timeZone: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return zonedTime(y, m, d, 0, timeZone);
}

const OPEN = sql`t.status_category not in ('done', 'cancelled')`;

const IS_SQL: Record<Exclude<IsValue, "archived">, RawBuilder<unknown>> = {
  open: OPEN,
  done: sql`t.status_category = 'done'`,
  backlog: sql`t.status_category = 'backlog'`,
  todo: sql`t.status_category = 'todo'`,
  in_progress: sql`t.status_category = 'in_progress'`,
  cancelled: sql`t.status_category = 'cancelled'`,
};

const PRIORITY_RANK = sql`(case t.priority when 'urgent' then 4 when 'high' then 3
  when 'medium' then 2 when 'low' then 1 else 0 end)`;

function compare(
  column: RawBuilder<unknown>,
  op: SearchFilter["op"],
  from: unknown,
  to: unknown,
): RawBuilder<unknown> {
  switch (op) {
    case "<":
      return sql`${column} < ${from}`;
    case "<=":
      return sql`${column} <= ${to}`;
    case ">":
      return sql`${column} > ${to}`;
    case ">=":
      return sql`${column} >= ${from}`;
    default:
      return sql`(${column} >= ${from} and ${column} <= ${to})`;
  }
}

/** Compiles a parsed query for a scope (research R3, R4). `timeZone` resolves relative dates. */
export function compileQuery(
  query: ParsedQuery,
  scope: SearchScope,
  timeZone: string,
  now: number,
): CompiledQuery {
  // A task reference searches as text wherever it's used; the search endpoint also offers the
  // jump (spec Edge Cases). The board and the search page then agree on the same `q`.
  if (query.ref) query = { ...query, words: [query.ref.key, String(query.ref.number)] };
  const problems: SearchProblem[] = query.problems.map((p) => ({ code: p.code, raw: p.raw }));
  const checks: CompiledQuery["checks"] = [];
  const today = localDate(now, timeZone);
  const inScope = sql`t.workspace_id in (${scope.workspaces})`;
  /** Columns of the templates of projects in scope, by id. */
  const scopeColumns = sql`select c.id from workflow_column c
    where c.template_id in (select template_id from project where workspace_id in (${scope.workspaces}))`;

  function condition(f: SearchFilter): RawBuilder<unknown> | null {
    const v = f.value;
    switch (f.key) {
      case "assignee": {
        if (v.toLowerCase() === "me") {
          return sql`exists (select 1 from task_assignee a where a.task_id = t.id
            and a.user_id = ${scope.actorId})`;
        }
        if (v.toLowerCase() === "none") {
          return sql`not exists (select 1 from task_assignee a where a.task_id = t.id)`;
        }
        const needle = v.toLowerCase();
        const person = (u: RawBuilder<unknown>) =>
          sql`(instr(lower(${u}.name), ${needle}) > 0 or instr(lower(${u}.email), ${needle}) > 0)`;
        checks.push({
          raw: f.raw,
          code: "unknown_person",
          exists: sql`exists (select 1 from member m join "user" u on u.id = m.userId
            where m.organizationId in (${scope.workspaces}) and u.robot = 0 and ${person(sql`u`)})`,
        });
        // Feature 011 research R3: plugins' robot members aren't people to filter by.
        return sql`exists (select 1 from task_assignee a join "user" u on u.id = a.user_id
          where a.task_id = t.id and u.robot = 0 and ${person(sql`u`)})`;
      }
      case "label": {
        const key = labelNameKey(v);
        checks.push({
          raw: f.raw,
          code: "unknown_label",
          exists: sql`exists (select 1 from label l where l.workspace_id in (${scope.workspaces})
            and l.name_key = ${key})`,
        });
        return sql`exists (select 1 from task_label tl join label l on l.id = tl.label_id
          where tl.task_id = t.id and l.name_key = ${key})`;
      }
      case "status": {
        const key = labelNameKey(v);
        checks.push({
          raw: f.raw,
          code: "unknown_column",
          exists: sql`exists (select 1 from workflow_column c where c.id in (${scopeColumns})
            and lower(trim(c.name)) = ${key})`,
        });
        return sql`exists (select 1 from workflow_column c where c.id = t.column_id
          and lower(trim(c.name)) = ${key})`;
      }
      case "is": {
        const known = IS_SQL[v as keyof typeof IS_SQL];
        if (!known) problems.push({ code: "bad_state", raw: f.raw });
        return known ?? null;
      }
      case "priority": {
        const rank = (p: string) => (PRIORITIES as readonly string[]).indexOf(p.toLowerCase());
        const from = rank(v);
        const to = f.op === ".." ? rank(f.to ?? "") : from;
        if (from < 0 || to < 0) {
          problems.push({ code: "bad_priority", raw: f.raw });
          return null;
        }
        if (f.op === "=") return sql`t.priority = ${PRIORITIES[from]}`;
        return compare(PRIORITY_RANK, f.op, from, to);
      }
      case "due": {
        const word = v.toLowerCase();
        if (f.op === "=" && word === "none") return sql`t.due_date is null`;
        if (f.op === "=" && word === "overdue") {
          // Not null first, so `-due:overdue` keeps undated tasks (NULL would drop them).
          return sql`(t.due_date is not null and t.due_date < ${today} and ${OPEN})`;
        }
        const from = dateRange(v, today);
        const to = f.op === ".." ? dateRange(f.to ?? "", today) : from;
        if (!from || !to) {
          problems.push({ code: "bad_date", raw: f.raw });
          return null;
        }
        const op = f.op === "=" ? ".." : f.op;
        return sql`(t.due_date is not null and ${compare(sql`t.due_date`, op, from.from, to.to)})`;
      }
      case "created": {
        const from = dateRange(v, today);
        const to = f.op === ".." ? dateRange(f.to ?? "", today) : from;
        if (!from || !to) {
          problems.push({ code: "bad_date", raw: f.raw });
          return null;
        }
        const start = midnight(from.from, timeZone);
        const end = midnight(addDays(to.to, 1), timeZone) - 1;
        const op = f.op === "=" ? ".." : f.op;
        // `<` and `>=` use the range's start; `<=` and `>` its end (compare()).
        return compare(sql`t.created_at`, op, start, end);
      }
      case "parent": {
        const ref = parseTaskRef(v);
        if (!ref) {
          problems.push({ code: "unknown_task", raw: f.raw });
          return null;
        }
        const parent = sql`(select pt.id from task pt join project pp on pp.id = pt.project_id
          where pt.workspace_id in (${scope.workspaces}) and pp.key = ${ref.key}
            and pt.number = ${ref.number})`;
        checks.push({ raw: f.raw, code: "unknown_task", exists: sql`exists ${parent}` });
        return sql`t.id in (with recursive sub(id) as (
            select id from task where parent_id in ${parent}
            union all select c.id from task c join sub on c.parent_id = sub.id)
          select id from sub)`;
      }
    }
  }

  // "Any of" within one filter, all of across filters; negated ones each exclude (spec).
  const groups = new Map<SearchFilterKey, RawBuilder<unknown>[]>();
  const excluded: RawBuilder<unknown>[] = [];
  let archived = false;
  for (const f of query.filters) {
    // `is:archived` widens the search to archived tasks (spec FR-011, US3 scenario 7); it's not
    // a condition of its own. `-is:archived` is the default.
    if (f.key === "is" && f.value === "archived") {
      if (!f.negated) archived = true;
      continue;
    }
    const c = condition(f);
    if (!c) continue;
    if (f.negated) excluded.push(sql`not (${c})`);
    else groups.set(f.key, [...(groups.get(f.key) ?? []), c]);
  }
  const parts: RawBuilder<unknown>[] = [inScope];
  if (scope.projectId) parts.push(sql`t.project_id = ${scope.projectId}`);
  if (!archived) parts.push(sql`t.archived_at is null and p.archived_at is null`);
  for (const list of groups.values()) parts.push(sql`(${sql.join(list, sql` or `)})`);
  parts.push(...excluded);
  return {
    match: matchExpression(query.words),
    where: sql.join(parts, sql` and `),
    problems,
    checks,
  };
}

export type SearchWhere =
  | { kind: "member"; userId: string }
  | { kind: "workspace"; workspaceId: string }
  | { kind: "project"; workspaceId: string; key: string };

export function scopeOf(where: SearchWhere, actorId: string): SearchScope {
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
export function hitsSql(match: string, comments: boolean): RawBuilder<unknown> {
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

export function checksSql(checks: ReturnType<typeof compileQuery>["checks"]) {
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
