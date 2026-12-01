/**
 * Reading and changing notifications (feature 006 contracts/http-api.md). Every read is scoped to
 * the recipient and filtered by membership (research R6): leaving a workspace hides its
 * notifications at once, and rejoining doesn't bring back the ones from before.
 */
import {
  ACTIVITY_EXCERPT_LENGTH,
  type ChangeVia,
  EMAIL_SETTING_TYPES,
  type EmailSettings,
  formatTaskRef,
  INBOX_PAGE_SIZE,
  NOTIFICATION_EVENTS_SHOWN,
  NOTIFICATION_SETTING_TYPES,
  type NotificationKind,
  type NotificationReason,
  type NotificationSettings,
} from "@ppm/shared";
import { type SqlBool, sql } from "kysely";
import { AppError } from "../http/errors";
import { raw } from "./change-events";
import { getDb } from "./db";
import { decodeCursor, encodeCursor } from "./tasks";

/**
 * The membership filter for a notification aliased `n` (research R6). `member.createdAt` is an ISO
 * string written by better-auth; notifications are epoch milliseconds.
 */
export const visible = (alias: string) => {
  const n = sql.ref(alias);
  return sql<SqlBool>`exists (select 1 from member m
    where m."organizationId" = ${n}.workspace_id and m."userId" = ${n}.user_id
      and ${n}.created_at >= cast(unixepoch(m."createdAt", 'subsec') * 1000 as integer))`;
};
export const VISIBLE = visible("n");

/** Unread counts for several people at once (the drain's pushes). */
export async function unreadCounts(d1: D1Database, userIds: readonly string[]) {
  const counts = new Map<string, number>(userIds.map((u) => [u, 0]));
  if (userIds.length === 0) return counts;
  const rows = await getDb(d1)
    .k.selectFrom("notification as n")
    .select(["n.user_id", (eb) => eb.fn.countAll<number>().as("unread")])
    .where("n.read_at", "is", null)
    .where(
      "n.user_id",
      "in",
      sql<string>`(select value from json_each(${JSON.stringify(userIds)}))`,
    )
    .where(VISIBLE)
    .groupBy("n.user_id")
    .execute();
  for (const r of rows) counts.set(r.user_id, Number(r.unread));
  return counts;
}

/** Rows deleted per retention statement, and the most statements per run (research R10). */
export const RETENTION_CHUNK = 500;
export const RETENTION_MAX_CHUNKS = 50;

/**
 * Deletes notifications last updated before `before`, read or not (spec FR-028), and follows of
 * people no longer in the task's workspace. Bounded per run; the next day's run continues.
 */
export async function purgeExpired(
  d1: D1Database,
  before: number,
): Promise<{ notifications: number; follows: number }> {
  const db = getDb(d1);
  let notifications = 0;
  for (let i = 0; i < RETENTION_MAX_CHUNKS; i++) {
    const chunk = sql`(select id from notification where last_event_at < ${before}
      limit ${RETENTION_CHUNK})`;
    const [, deleted] = await db.batch([
      {
        compile: () =>
          sql`delete from notification_event where notification_id in ${chunk}`.compile(db.k),
      },
      { compile: () => sql`delete from notification where id in ${chunk}`.compile(db.k) },
    ]);
    const n = deleted?.changes ?? 0;
    notifications += n;
    if (n < RETENTION_CHUNK) break;
  }
  const [gone] = await db.batch([
    {
      compile: () =>
        sql`delete from task_follow where not exists (select 1 from member m
          where m."organizationId" = task_follow.workspace_id
            and m."userId" = task_follow.user_id)`.compile(db.k),
    },
  ]);
  return { notifications, follows: gone?.changes ?? 0 };
}

// ---------------------------------------------------------------------------------------------
// The inbox (contracts/http-api.md "Notifications and My tasks")

export interface InboxEvent {
  changeEventId: string;
  sequence: number;
  /** The timeline entry a link to this change opens (research R7). */
  target: { eventId: string; sequence: number };
  reason: NotificationReason;
  at: number;
  action: string;
  actorId: string;
  via: ChangeVia;
  changes: Record<string, unknown>;
  commentDeleted?: true;
}

export interface InboxNotification {
  id: string;
  kind: NotificationKind;
  readAt: number | null;
  firstEventAt: number;
  lastEventAt: number;
  eventCount: number;
  actorIds: string[];
  events: InboxEvent[];
  moreEvents: number;
  excerpt: string | null;
  task: { id: string; ref: string; number: number; title: string; archived: boolean };
  project: { key: string; name: string };
  workspace: { id: string; name: string };
}

export interface InboxPerson {
  id: string;
  name: string;
  image: string | null;
  inWorkspace: boolean;
}

export interface InboxPage {
  items: InboxNotification[];
  nextCursor: string | null;
  unreadCount: number;
  people: Record<string, InboxPerson>;
  columns: Record<string, { name: string }>;
  multipleWorkspaces: boolean;
}

export interface InboxRow {
  id: string;
  kind: NotificationKind;
  read_at: number | null;
  first_event_at: number;
  last_event_at: number;
  event_count: number;
  task_id: string;
  workspace_id: string;
  number: number;
  title: string;
  task_archived_at: number | null;
  project_key: string;
  project_name: string;
  workspace_name: string;
  events: string;
  total_events: number;
  actor_ids: string;
  excerpt: string | null;
  unread_count: number;
  workspace_count: number;
}

/**
 * The columns and joins of one notification as the inbox shows it, for a notification aliased
 * `n`. Shared with feature 007's digests, so a digest lists exactly what the inbox would.
 */
export const NOTIFICATION_COLUMNS = sql`n.id, n.kind, n.read_at, n.first_event_at,
    n.last_event_at, n.event_count, n.task_id, n.workspace_id, t.number, t.title,
    t.archived_at as task_archived_at, p.key as project_key, p.name as project_name,
    o.name as workspace_name,
    (select json_group_array(json_object('changeEventId', e.id, 'sequence', e.sequence,
        -- Where a deep link lands (research R7): a comment's own timeline entry is its
        -- comment.created event, also for a mention added by an edit. A reply sits under its
        -- thread, so the page loads down to the thread's own entry (feature 008 research R6).
        -- json(): a subquery's result loses its JSON type, and would nest as a string.
        'target', json((select json_object('eventId', te.id, 'sequence', coalesce(
            (select pe.sequence from change_event pe where pe.subject_type = 'task'
              and pe.subject_id = te.subject_id and pe.action = 'comment.created'
              and json_extract(pe.changes, '$.commentId') = json_extract(te.changes, '$.parentId')),
            te.sequence))
          from change_event te where te.id = coalesce((select ce.id from change_event ce
            where e.action = 'comment.edited' and ce.subject_type = 'task'
              and ce.subject_id = e.subject_id and ce.action = 'comment.created'
              and json_extract(ce.changes, '$.commentId') = json_extract(e.changes, '$.commentId')),
            e.id))),
        'reason', ne.reason, 'at', ne.at, 'action', e.action, 'actorId', e.actor_id,
        'via', e.via, 'changes', json(e.changes),
        'commentDeleted', (select c.deleted_at is not null from comment c
          where c.id = json_extract(e.changes, '$.commentId'))))
      from (select * from notification_event x where x.notification_id = n.id
        order by x.at, x.change_event_id limit ${NOTIFICATION_EVENTS_SHOWN}) ne
      join change_event e on e.id = ne.change_event_id) as events,
    (select count(*) from notification_event x where x.notification_id = n.id)
      as total_events,
    (select json_group_array(actor_id) from (select e.actor_id, min(x.at) as first_at
        from notification_event x join change_event e on e.id = x.change_event_id
        where x.notification_id = n.id group by e.actor_id order by first_at))
      as actor_ids,
    (select substr(c.body, 1, ${ACTIVITY_EXCERPT_LENGTH}) from notification_event x
        join change_event e on e.id = x.change_event_id
        join comment c on c.id = json_extract(e.changes, '$.commentId')
        where x.notification_id = n.id
          and e.action in ('comment.created', 'comment.edited')
          and c.deleted_at is null
        order by x.at desc limit 1) as excerpt`;

export const NOTIFICATION_JOINS = sql`from notification n
    join task t on t.id = n.task_id
    join project p on p.id = t.project_id
    join "organization" o on o.id = n.workspace_id`;

export async function inboxPage(
  d1: D1Database,
  userId: string,
  opts: { cursor?: string; unreadOnly?: boolean },
): Promise<InboxPage> {
  const db = getDb(d1);
  const decoded = decodeCursor(opts.cursor);
  // A cursor this endpoint didn't make reads as the first page, not as a server error.
  const after =
    decoded && typeof decoded[0] === "number" && typeof decoded[1] === "string" ? decoded : null;
  const keyset = after
    ? sql`and (n.last_event_at < ${after[0] as number}
        or (n.last_event_at = ${after[0] as number} and n.id < ${after[1] as string}))`
    : sql``;
  const unread = opts.unreadOnly ? sql`and n.read_at is null` : sql``;
  const [page] = await db.batch([
    raw(
      db,
      sql`select ${NOTIFICATION_COLUMNS},
          (select count(*) from notification n where n.user_id = ${userId}
              and n.read_at is null and ${VISIBLE}) as unread_count,
          (select count(*) from member m where m."userId" = ${userId}) as workspace_count
        ${NOTIFICATION_JOINS}
        where n.user_id = ${userId} and ${VISIBLE} ${unread} ${keyset}
        order by n.last_event_at desc, n.id desc
        limit ${INBOX_PAGE_SIZE + 1}`,
    ),
  ]);
  const rows = (page?.rows ?? []) as unknown as InboxRow[];
  const more = rows.length > INBOX_PAGE_SIZE;
  const items = rows.slice(0, INBOX_PAGE_SIZE).map(toInbox);
  const { people, columns } = await peopleAndColumns(d1, items);
  const first = rows[0];
  const last = items.at(-1);
  return {
    items,
    nextCursor: more && last ? encodeCursor([last.lastEventAt, last.id]) : null,
    unreadCount: first ? Number(first.unread_count) : await unreadCount(d1, userId),
    people,
    columns,
    multipleWorkspaces: first ? Number(first.workspace_count) > 1 : false,
  };
}

/** The people and columns the notifications' sentences name. One batch, or none when empty. */
export async function peopleAndColumns(
  d1: D1Database,
  items: readonly InboxNotification[],
): Promise<Pick<InboxPage, "people" | "columns">> {
  const db = getDb(d1);
  const actorIds = new Set(items.flatMap((i) => i.actorIds));
  const columnIds = new Set<string>();
  for (const item of items) {
    for (const e of item.events) {
      for (const key of ["columnId", "fromColumnId"]) {
        const v = e.changes[key];
        if (typeof v === "string") columnIds.add(v);
      }
    }
  }
  const workspaceIds = [...new Set(items.map((i) => i.workspace.id))];
  const [peopleRes, columnRes] =
    actorIds.size + columnIds.size > 0
      ? await db.batch([
          raw(
            db,
            sql`select u.id, u.name, u.image, exists (select 1 from member m
                where m."userId" = u.id and m."organizationId" in
                  (select value from json_each(${JSON.stringify(workspaceIds)}))) as in_workspace
              from "user" u where u.id in (select value from json_each(${JSON.stringify([...actorIds])}))`,
          ),
          raw(
            db,
            sql`select id, name from workflow_column
              where id in (select value from json_each(${JSON.stringify([...columnIds])}))`,
          ),
        ])
      : [undefined, undefined];
  const people: Record<string, InboxPerson> = {};
  for (const r of (peopleRes?.rows ?? []) as {
    id: string;
    name: string;
    image: string | null;
    in_workspace: number;
  }[]) {
    people[r.id] = { id: r.id, name: r.name, image: r.image, inWorkspace: r.in_workspace === 1 };
  }
  const columns: Record<string, { name: string }> = {};
  for (const r of (columnRes?.rows ?? []) as { id: string; name: string }[]) {
    columns[r.id] = { name: r.name };
  }
  return { people, columns };
}

export function toInbox(r: InboxRow): InboxNotification {
  const events = (
    JSON.parse(r.events) as (Omit<InboxEvent, "commentDeleted" | "changes"> & {
      changes: Record<string, unknown>;
      commentDeleted: number | null;
    })[]
  )
    .map(({ commentDeleted, ...e }) => ({
      ...e,
      ...(commentDeleted === 1 ? { commentDeleted: true as const } : {}),
    }))
    .sort((a, b) => a.at - b.at || a.sequence - b.sequence);
  return {
    id: r.id,
    kind: r.kind,
    readAt: r.read_at,
    firstEventAt: r.first_event_at,
    lastEventAt: r.last_event_at,
    eventCount: r.event_count,
    actorIds: JSON.parse(r.actor_ids) as string[],
    events,
    moreEvents: Math.max(0, Number(r.total_events) - events.length),
    excerpt: r.excerpt,
    task: {
      id: r.task_id,
      ref: formatTaskRef(r.project_key, r.number),
      number: r.number,
      title: r.title,
      archived: r.task_archived_at !== null,
    },
    project: { key: r.project_key, name: r.project_name },
    workspace: { id: r.workspace_id, name: r.workspace_name },
  };
}

export async function unreadCount(d1: D1Database, userId: string): Promise<number> {
  return (await unreadCounts(d1, [userId])).get(userId) ?? 0;
}

/**
 * Marks one notification read or unread. Reading sets `ever_read`, which never clears, so a read
 * notification never takes new events (research R5). Someone else's ID, or one hidden by the
 * membership filter, is `NOT_FOUND` (contracts "the recipient").
 */
export async function setRead(
  d1: D1Database,
  userId: string,
  id: string,
  read: boolean,
): Promise<{ notification: { id: string; readAt: number | null }; unreadCount: number }> {
  const db = getDb(d1);
  const now = Date.now();
  const mine = sql`id = ${id} and user_id = ${userId} and ${visible("notification")}`;
  const [, readBack, count] = await db.batch([
    raw(
      db,
      read
        ? sql`update notification set read_at = coalesce(read_at, ${now}), ever_read = 1
            where ${mine}`
        : sql`update notification set read_at = null where ${mine}`,
    ),
    raw(db, sql`select id, read_at from notification where ${mine}`),
    raw(
      db,
      sql`select count(*) as n from notification n where n.user_id = ${userId}
        and n.read_at is null and ${VISIBLE}`,
    ),
  ]);
  const row = readBack?.rows[0] as { id: string; read_at: number | null } | undefined;
  if (!row) throw new AppError("NOT_FOUND");
  return {
    notification: { id: row.id, readAt: row.read_at },
    unreadCount: Number((count?.rows[0] as { n: number } | undefined)?.n ?? 0),
  };
}

export async function readAll(d1: D1Database, userId: string): Promise<void> {
  const db = getDb(d1);
  await db.batch([
    raw(
      db,
      sql`update notification set read_at = ${Date.now()}, ever_read = 1
        where user_id = ${userId} and read_at is null and ${visible("notification")}`,
    ),
  ]);
}

// ---------------------------------------------------------------------------------------------
// Settings (research R12): a row means that update type is off. Feature 007 adds the email
// choice per type, in `notification_email_setting` the same way (007 research R11).

export type SettingsWithEmail = NotificationSettings & { email: EmailSettings };

const settingsReads = (db: ReturnType<typeof getDb>, userId: string) => [
  raw(db, sql`select type from notification_setting where user_id = ${userId}`),
  raw(db, sql`select type from notification_email_setting where user_id = ${userId}`),
];

function fromRows(app: unknown[] | undefined, email: unknown[] | undefined): SettingsWithEmail {
  const types = (rows: unknown[] | undefined) =>
    ((rows ?? []) as { type: string }[]).map((r) => r.type);
  return { ...toSettings(types(app)), email: toEmailSettings(types(email)) };
}

export async function getSettings(d1: D1Database, userId: string): Promise<SettingsWithEmail> {
  const db = getDb(d1);
  const [app, email] = await db.batch(settingsReads(db, userId));
  return fromRows(app?.rows, email?.rows);
}

export async function updateSettings(
  d1: D1Database,
  userId: string,
  patch: Partial<NotificationSettings>,
  emailPatch: Partial<EmailSettings> = {},
): Promise<SettingsWithEmail> {
  const db = getDb(d1);
  const now = Date.now();
  const writes = Object.entries(patch).map(([type, on]) =>
    raw(
      db,
      on
        ? sql`delete from notification_setting where user_id = ${userId} and type = ${type}`
        : sql`insert or ignore into notification_setting (user_id, type, updated_at)
            values (${userId}, ${type}, ${now})`,
    ),
  );
  const emailWrites = Object.entries(emailPatch).map(([type, on]) =>
    raw(
      db,
      on
        ? sql`delete from notification_email_setting where user_id = ${userId} and type = ${type}`
        : sql`insert or ignore into notification_email_setting (user_id, type, updated_at)
            values (${userId}, ${type}, ${now})`,
    ),
  );
  const results = await db.batch([...writes, ...emailWrites, ...settingsReads(db, userId)]);
  return fromRows(results.at(-2)?.rows, results.at(-1)?.rows);
}

function toEmailSettings(off: readonly string[]): EmailSettings {
  return Object.fromEntries(EMAIL_SETTING_TYPES.map((t) => [t, !off.includes(t)])) as EmailSettings;
}

function toSettings(off: readonly string[]): NotificationSettings {
  return Object.fromEntries(
    NOTIFICATION_SETTING_TYPES.map((t) => [t, !off.includes(t)]),
  ) as NotificationSettings;
}
