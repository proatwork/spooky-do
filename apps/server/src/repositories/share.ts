/**
 * Public links (feature 014 research R5, R6).
 *
 * - **For members:** read, turn on, turn off and replace a project's public link. Every function
 *   takes a WorkspaceScope.
 * - **For anyone with the link:** read the project, a page of one status and one task. These have
 *   no scope. The token's hash resolves to one live project in a live workspace, and every
 *   statement is pinned to that project. Answers are built field by field (an allowlist). Nothing
 *   here reads people, comments or activity.
 */
import {
  type ColorPreset,
  type ColumnIcon,
  formatTaskRef,
  type Priority,
  redactImages,
  redactMentions,
  SHARE_PATH,
  SHARE_TOKEN_BYTES,
  type StatusCategory,
} from "@ppm/shared";
import { type RawBuilder, sql } from "kysely";
import { AppError } from "../http/errors";
import { t } from "../i18n";
import { randomBase64Url, sha256Hex } from "../lib/random";
import { decryptSecret, encryptSecret } from "../ports/secrets";
import { type AuditAction, auditWhenChanged } from "./audit";
import { raw } from "./change-events";
import { getDb } from "./db";
import type { WorkspaceScope } from "./scope";
import { decodeCursor, encodeCursor, PAGE_SIZE } from "./tasks";

/**
 * Text as a public page shows it: no mentions (014 research R6) and no images (feature 008
 * research R15), since a public page never shows files.
 */
const publicText = (text: string) => redactImages(redactMentions(text), t("share.image"));

// ---------------------------------------------------------------------------------------------
// The link, for members and admins

export interface PublicLink {
  enabled: boolean;
  url: string | null;
  enabledAt: number | null;
}

interface LinkRow {
  id: string;
  key: string;
  name: string;
  archived_at: number | null;
  public_token_hash: string | null;
  public_token_enc: string | null;
  public_enabled_at: number | null;
}

/** Where the app answers, for building the link (the request's origin). */
export interface LinkContext {
  secretsKey: string;
  origin: string;
}

const OFF: PublicLink = { enabled: false, url: null, enabledAt: null };

function linkRowQuery(d1: D1Database, scope: WorkspaceScope, key: string) {
  return getDb(d1)
    .k.selectFrom("project")
    .select([
      "id",
      "key",
      "name",
      "archived_at",
      "public_token_hash",
      "public_token_enc",
      "public_enabled_at",
    ])
    .where("workspace_id", "=", scope.workspaceId)
    .where("key", "=", key.toUpperCase());
}

async function linkRow(d1: D1Database, scope: WorkspaceScope, key: string): Promise<LinkRow> {
  const row = await linkRowQuery(d1, scope, key).executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

async function toLink(row: LinkRow | undefined, ctx: LinkContext): Promise<PublicLink> {
  if (!row?.public_token_enc) return OFF;
  const token = await decryptSecret(ctx.secretsKey, row.public_token_enc);
  return {
    enabled: true,
    url: `${ctx.origin}${SHARE_PATH}${token}`,
    enabledAt: row.public_enabled_at,
  };
}

function audit(d1: D1Database, scope: WorkspaceScope, row: LinkRow, action: AuditAction) {
  return auditWhenChanged(d1, {
    action,
    actor: scope.actor,
    target: { type: "project", id: row.id, snapshot: { name: row.name, key: row.key } },
    workspaceId: scope.workspaceId,
  });
}

async function newToken(ctx: LinkContext) {
  const token = randomBase64Url(SHARE_TOKEN_BYTES);
  return { hash: await sha256Hex(token), enc: await encryptSecret(ctx.secretsKey, token) };
}

/** The project's link as members see it. One query. */
export async function getPublicLink(
  d1: D1Database,
  scope: WorkspaceScope,
  key: string,
  ctx: LinkContext,
): Promise<PublicLink> {
  return toLink(await linkRow(d1, scope, key), ctx);
}

/**
 * Turns the link on (spec FR-007). Already on: the same link. Two at once: the conditional update
 * lets one win, and both read back the winner's token. Two queries.
 */
export async function enablePublicLink(
  d1: D1Database,
  scope: WorkspaceScope,
  key: string,
  ctx: LinkContext,
): Promise<PublicLink> {
  const row = await linkRow(d1, scope, key);
  if (row.archived_at !== null) throw new AppError("PROJECT_ARCHIVED");
  if (row.public_token_hash) return toLink(row, ctx);
  const db = getDb(d1);
  const { hash, enc } = await newToken(ctx);
  const results = await db.batch([
    db.k
      .updateTable("project")
      .set({
        public_token_hash: hash,
        public_token_enc: enc,
        public_enabled_by: scope.actor.userId,
        public_enabled_at: Date.now(),
      })
      .where("id", "=", row.id)
      .where("archived_at", "is", null)
      .where("public_token_hash", "is", null),
    audit(d1, scope, row, "project.public_link_enabled"),
    linkRowQuery(d1, scope, key),
  ]);
  return toLink(results[2]?.rows[0] as LinkRow | undefined, ctx);
}

/** Turns the link off; the token stops working at once (spec FR-012). Two queries. */
export async function disablePublicLink(
  d1: D1Database,
  scope: WorkspaceScope,
  key: string,
): Promise<PublicLink> {
  const row = await linkRow(d1, scope, key);
  if (!row.public_token_hash) return OFF;
  const db = getDb(d1);
  await db.batch([
    db.k
      .updateTable("project")
      .set({
        public_token_hash: null,
        public_token_enc: null,
        public_enabled_by: null,
        public_enabled_at: null,
      })
      .where("id", "=", row.id)
      .where("public_token_hash", "=", row.public_token_hash),
    audit(d1, scope, row, "project.public_link_disabled"),
  ]);
  return OFF;
}

/** A new token in place of the current one (spec User Story 3 scenario 7). Two queries. */
export async function replacePublicLink(
  d1: D1Database,
  scope: WorkspaceScope,
  key: string,
  ctx: LinkContext,
): Promise<PublicLink> {
  const row = await linkRow(d1, scope, key);
  if (!row.public_token_hash) throw new AppError("NOT_FOUND");
  if (row.archived_at !== null) throw new AppError("PROJECT_ARCHIVED");
  const db = getDb(d1);
  const { hash, enc } = await newToken(ctx);
  const results = await db.batch([
    db.k
      .updateTable("project")
      .set({
        public_token_hash: hash,
        public_token_enc: enc,
        public_enabled_by: scope.actor.userId,
        public_enabled_at: Date.now(),
      })
      .where("id", "=", row.id)
      .where("public_token_hash", "=", row.public_token_hash),
    audit(d1, scope, row, "project.public_link_replaced"),
    linkRowQuery(d1, scope, key),
  ]);
  return toLink(results[2]?.rows[0] as LinkRow | undefined, ctx);
}

// ---------------------------------------------------------------------------------------------
// The public view, for anyone with the link

export interface PublicProject {
  key: string;
  name: string;
  description: string | null;
}

export interface PublicColumn {
  id: string;
  name: string;
  category: StatusCategory;
  color: ColorPreset;
  icon: ColumnIcon;
  taskCount: number;
}

export interface PublicTask {
  ref: string;
  number: number;
  title: string;
  columnId: string;
  statusCategory: StatusCategory;
  priority: Priority;
  dueDate: string | null;
  progress: { done: number; total: number };
  labels: { name: string; color: ColorPreset }[];
}

export interface PublicTaskDetail extends PublicTask {
  description: string;
  parent: { ref: string; title: string } | null;
  subtasks: PublicTask[];
  moreSubtasks: number;
}

/** The live project a token opens, or nothing (off, replaced, unknown, archived). */
function sharedProject(hash: string): RawBuilder<unknown> {
  return sql`(select p.id from project p join "organization" o on o.id = p.workspace_id
    where p.public_token_hash = ${hash} and p.archived_at is null and o."archivedAt" is null)`;
}

/** Only these task columns ever leave through a public answer. */
const PUBLIC_TASK_SELECT = sql`t.id, t.number, t.title, t.column_id, t.status_category, t.priority,
  t.due_date, t.descendant_count, t.descendant_done_count, t.rank,
  (select json_group_array(json_object('name', l.name, 'color', l.color))
    from task_label tl join label l on l.id = tl.label_id where tl.task_id = t.id) as labels`;

interface PublicTaskRow {
  id: string;
  number: number;
  title: string;
  column_id: string;
  status_category: StatusCategory;
  priority: Priority;
  due_date: string | null;
  descendant_count: number;
  descendant_done_count: number;
  rank: string;
  labels: string | null;
}

function toPublicTask(key: string, row: PublicTaskRow): PublicTask {
  const labels = (JSON.parse(row.labels ?? "[]") as PublicTask["labels"]).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  return {
    ref: formatTaskRef(key, row.number),
    number: row.number,
    title: publicText(row.title),
    columnId: row.column_id,
    statusCategory: row.status_category,
    priority: row.priority,
    dueDate: row.due_date,
    progress: { done: row.descendant_done_count, total: row.descendant_count },
    labels,
  };
}

const shareHash = (token: string) => sha256Hex(token);

/** The project and its statuses with their top-level task counts. One batch. */
export async function publicProject(
  d1: D1Database,
  token: string,
): Promise<{ project: PublicProject; columns: PublicColumn[] }> {
  const shared = sharedProject(await shareHash(token));
  const db = getDb(d1);
  const [projectRows, columnRows] = await db.batch([
    raw(db, sql`select p.key, p.name, p.description from project p where p.id = ${shared}`),
    // Live columns, plus any this project is still emptying (feature 009 research R6).
    raw(
      db,
      sql`select c.id, c.name, c.category, c.color, c.icon,
        (select count(*) from task t where t.project_id = p.id and t.column_id = c.id
          and t.archived_at is null and t.depth = 1) as task_count
      from project p join workflow_column c on (c.template_id = p.template_id
        and c.removed_at is null) or exists (select 1 from column_move m
          where m.project_id = p.id and m.from_column_id = c.id)
      where p.id = ${shared} order by c.rank, c.id`,
    ),
  ]);
  const project = projectRows?.rows[0] as PublicProject | undefined;
  if (!project) throw new AppError("NOT_FOUND");
  const columns = (columnRows?.rows ?? []) as unknown as (Omit<PublicColumn, "taskCount"> & {
    task_count: number;
  })[];
  return {
    project: {
      key: project.key,
      name: project.name,
      description: project.description === null ? null : publicText(project.description),
    },
    columns: columns.map(({ task_count, id, name, category, color, icon }) => ({
      id,
      name,
      category,
      color,
      icon,
      taskCount: Number(task_count),
    })),
  };
}

/** One page of a status's top-level tasks in board order (spec FR-016). One batch. */
export async function publicColumnPage(
  d1: D1Database,
  token: string,
  columnId: string,
  cursor: string | undefined,
): Promise<{ items: PublicTask[]; nextCursor: string | null; total?: number }> {
  const shared = sharedProject(await shareHash(token));
  // Only a cursor this route made (rank and id, both text); anything else starts from the top.
  const decoded = decodeCursor(cursor);
  const after =
    decoded && typeof decoded[0] === "string" && typeof decoded[1] === "string" ? decoded : null;
  const db = getDb(d1);
  const inColumn = sql`from task t where t.project_id = ${shared} and t.column_id = ${columnId}
    and t.archived_at is null and t.depth = 1`;
  const keyset = sql`(${after === null ? 1 : 0} or t.rank > ${after?.[0] ?? ""}
    or (t.rank = ${after?.[0] ?? ""} and t.id > ${after?.[1] ?? ""}))`;
  const [keyRows, checkRows, pageRows, countRows] = await db.batch([
    raw(db, sql`select p.key from project p where p.id = ${shared}`),
    raw(
      db,
      sql`select c.id from project p join workflow_column c on c.id = ${columnId}
        and ((c.template_id = p.template_id and c.removed_at is null) or exists (
          select 1 from column_move m where m.project_id = p.id and m.from_column_id = c.id))
      where p.id = ${shared}`,
    ),
    raw(
      db,
      sql`select ${PUBLIC_TASK_SELECT} ${inColumn} and ${keyset}
        order by t.rank, t.id limit ${PAGE_SIZE + 1}`,
    ),
    raw(db, after === null ? sql`select count(*) as n ${inColumn}` : sql`select 0 as n`),
  ]);
  const key = (keyRows?.rows[0] as { key: string } | undefined)?.key;
  if (!key || (checkRows?.rows ?? []).length === 0) throw new AppError("NOT_FOUND");
  const rows = (pageRows?.rows ?? []) as unknown as PublicTaskRow[];
  const page = rows.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: page.map((r) => toPublicTask(key, r)),
    nextCursor: rows.length > PAGE_SIZE && last ? encodeCursor([last.rank, last.id]) : null,
    ...(after === null ? { total: Number(countRows?.rows[0]?.n ?? 0) } : {}),
  };
}

/**
 * One live task of the project, with its parent and first subtasks. One batch. NOT_FOUND with
 * `reason: "task"` when the link works but the task isn't in it (spec Communication).
 */
export async function publicTask(
  d1: D1Database,
  token: string,
  ref: { key: string; number: number },
): Promise<PublicTaskDetail> {
  const shared = sharedProject(await shareHash(token));
  const db = getDb(d1);
  const taskId = sql`(select x.id from task x where x.project_id = ${shared}
    and x.number = ${ref.number} and x.archived_at is null)`;
  const [keyRows, taskRows, parentRows, childRows, childCount] = await db.batch([
    raw(db, sql`select p.key from project p where p.id = ${shared}`),
    raw(db, sql`select ${PUBLIC_TASK_SELECT}, t.description from task t where t.id = ${taskId}`),
    raw(
      db,
      sql`select x.number, x.title from task x join task t on x.id = t.parent_id
        where t.id = ${taskId} and x.archived_at is null`,
    ),
    raw(
      db,
      sql`select ${PUBLIC_TASK_SELECT} from task t where t.parent_id = ${taskId}
        and t.archived_at is null order by t.rank, t.id limit ${PAGE_SIZE}`,
    ),
    raw(
      db,
      sql`select count(*) as n from task t where t.parent_id = ${taskId} and t.archived_at is null`,
    ),
  ]);
  const key = (keyRows?.rows[0] as { key: string } | undefined)?.key;
  if (!key) throw new AppError("NOT_FOUND");
  const row = taskRows?.rows[0] as (PublicTaskRow & { description: string | null }) | undefined;
  if (!row || ref.key !== key) throw new AppError("NOT_FOUND", { reason: "task" });
  const parent = parentRows?.rows[0] as { number: number; title: string } | undefined;
  const subtasks = ((childRows?.rows ?? []) as unknown as PublicTaskRow[]).map((r) =>
    toPublicTask(key, r),
  );
  return {
    ...toPublicTask(key, row),
    description: publicText(row.description ?? ""),
    parent: parent
      ? { ref: formatTaskRef(key, parent.number), title: publicText(parent.title) }
      : null,
    subtasks,
    moreSubtasks: Math.max(0, Number(childCount?.rows[0]?.n ?? 0) - subtasks.length),
  };
}
