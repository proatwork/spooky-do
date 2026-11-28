# Research: Notifications, Inbox and My Tasks

Decisions for feature 006. Format: Decision, Rationale, Alternatives considered. Facts about the
existing code were checked against `apps/server/migrations/0001–0004`, `apps/server/src/` and
`apps/server/test/support/` on 2026-11-28. Queue facts come from the Cloudflare Queues docs
(batching-retries, consumer-concurrency, configure-queues, local-development), read 2026-11-28.

## R1. Notifications are produced from the outbox, through a Queue

**Decision:** Notifications are derived from `change_event`, the outbox 003 already writes in the
same `batch()` as every change. A new Queue, `ppm-events`, drives the work:

1. After a mutating request commits, it sends one small **wake-up message** (`{ kind: "drain" }`)
   to `ppm-events` from `waitUntil`. It makes no D1 query and adds nothing to the request's budget.
2. The Queue consumer (the same Worker's `queue()` handler) **drains the outbox**: it reads
   undelivered `change_event` rows oldest first, a page of 100 at a time, runs the in-core
   subscribers on them (this feature: notifications and auto-follows, R3–R5), and in the same
   `batch()` marks them delivered (R2).
3. A **Cron Trigger every minute** is the sweep (constitution IV): it enqueues a wake-up if any
   event is older than 30 seconds and still undelivered. Cron only enqueues (constitution I).

**Rationale:**

- Constitution IV prescribes commit → Queue → consumer with a scheduled sweep, and I routes jobs
  through Queues and Cron. Fanning out from `waitUntil` alone has no retries, and feature 011
  would replace it.
- The wake-up carries no event IDs because some changes write their events inside SQL
  (`changeEventsForTasks`, a whole archived subtree), so the request doesn't know the IDs. Reading
  the outbox in the consumer covers every writer, including ones later features add.
- Sending a Queue message costs no D1 round trip, so the 003/004 write budgets are untouched
  (spec: "Producing notifications MUST NOT slow the change"). Budget tests pass a no-op
  `waitUntil` (`test/support/fixtures.ts` `callWith`), so the send never counts against them.

**Deviation recorded (Constitution Check, IV):** the Queue message is a wake-up and the consumer
reads the events, instead of "the dispatcher sends the event to a Queue". Feature 011 adds
per-plugin delivery as a second subscriber of the same drain, sending one message per event and
plugin to its own delivery queue with idempotency keys; nothing here has to be undone.

**Alternatives considered:** fan out synchronously in the request's batch (adds 2–3 queries to
every task and comment write and couples write latency to follower count); `waitUntil` fan-out
with a cron safety net (no retries or dead-letter queue, contradicts IV); one Queue message per
event ID (impossible for SQL-generated subtree events without an extra read in the request).

## R2. `delivered_at` means "processed by the in-core subscribers"; a claim makes it exactly once

**Decision:** Each drain page is processed in one D1 `batch()` that starts with a **claim**:

```text
update change_event set delivered_at = :now, claim_id = :claim
  where id in (:page ids) and delivered_at is null
```

Every following statement of the batch (notification upserts, follow inserts) is guarded by
`exists (select 1 from change_event where id = :event and claim_id = :claim)` (a fresh ID per
drain, so two drains in the same millisecond can't both pass), the pattern
`comments.ts` already uses for edits. If the batch fails, nothing is claimed and the Queue retries.
If a second consumer claimed the page first, the guards make this batch a no-op. The claim is
all or nothing: it succeeds only if every event of the page is still unclaimed, so a drain whose
view is stale claims nothing and re-reads; two drains never plan merges from the same stale view.

The consumer is configured with `max_concurrency: 1` as well, but the docs describe that as a cap
on autoscaling, not a guarantee of mutual exclusion, so correctness rests on the claim.

**Rationale:** the claim and its effects commit together, so an event is processed exactly once
even with at-least-once delivery, concurrent consumers and the sweep. No separate dedupe table.

**Accepted gap (review 2026-11-28):** followers and settings are read just before the batch, not
inside it, so someone who unfollows or turns a type off in the few milliseconds before a drain
commits can still get that one notification. Guarding every insert on `task_follow` and
`notification_setting` would cost more than the gap is worth.

**Large pages (review 2026-11-28):** each JSON parameter carries at most 500 planned rows
(`ROWS_PER_STATEMENT`), so a page of 100 events × 50 followers stays far under D1's 2 MB bound value;
the chunks share the page's batch, so the claim stays all or nothing.

**Alternatives considered:** a `processed_event` table per subscriber (another write per event;
worth it in 011 when plugins need per-plugin state, not now); relying on `max_concurrency: 1`
alone (not documented as exclusive).

## R3. Existing history doesn't replay

**Decision:** Migration `0005` sets `delivered_at = created_at` on every existing `change_event`
row, so the first drain sees only changes made after the deploy. It also backfills follows:
creators and assignees of open tasks (spec Assumptions).

**Rationale:** every row written by 003–005 has `delivered_at` null. Without this, the first
drain would notify everyone about months of history.

**Alternatives considered:** a "notifications start at" timestamp checked in the consumer (works,
but leaves a permanent condition in a hot path for a one-time problem).

## R4. Who gets what: the fan-out rules

**Decision:** For each claimed event on a task (project events produce nothing):

| Event | Auto-follow (insert-or-ignore) | Direct (always) | Update (followers, setting on) |
|---|---|---|---|
| `task.created` | creator; assignees in `changes.assigneeIds` | assignees: "assigned" | — |
| `task.assignees_changed` | `added` | `added`: "assigned"; `removed`: "unassigned" | — |
| `comment.created` | author; `changes.mentionIds` | mentioned: "mention" | everyone else: "comment" |
| `comment.edited` | `changes.addedMentionIds` | added mentions: "mention" | — |
| `task.moved` | — | — | "status" |
| `task.updated` with `priority` | — | — | "priority" |
| `task.updated` with `dueDate` | — | — | "due_date" |
| `task.archived`, `task.restored` | — | — | "archived" / "restored" |
| anything else | — | — | — |

Then for every candidate: drop the actor (FR-008), anyone who isn't a member of the workspace or
is deactivated (FR-010), and, for updates, people whose setting for that type is off. Someone
who gets a direct reason for an event doesn't also get an update for it (FR-009).
`task.updated` with several fields yields one reason per field. Descendant archive events (with
`archiveRootId`) notify each descendant's own followers.

**Payload changes needed (004 code):** `comment.created` records `mentionIds` and
`comment.edited` records `addedMentionIds` (the edit already knows `current` and the new
`mentions`). `task.created` records `assigneeIds` when the 005 new-task dialog sets them. Without
these the consumer can't tell new mentions from old (FR-004, spec US1 scenario 5).

**Rationale:** the table is FR-001 to FR-010 written once; the consumer implements it as one pure
function (`fanOut(event, context) → { follows, deliveries }`) that unit tests cover row by row.

## R5. Merging bursts

**Decision:** A delivery `(user, task, kind, reason, event)` joins the user's latest notification
for that task and kind when it was never read (`ever_read = 0`), `last_event_at > now − 5 min` and
`first_event_at > now − 1 h`; otherwise it starts a new one. The consumer finds open notifications
for the page's (user, task, kind) triples with one query before the batch, then writes either an
`update notification set last_event_at, event_count …` guarded by the same three conditions, or
an insert. Each covered event is a `notification_event` row.

If a guarded update affects no row (the person read it in between), the event is added to a new
notification in the same batch: the statement pair is `update … where (open)` followed by
`insert … where not exists (open)`.

**Rationale:** correct under the claim (R2) without locks; the open-notification lookup is one
indexed query per page, not per event.

**Alternatives considered:** merging at read time (no stored merge; the unread count would then
depend on a windowed aggregation every page load).

## R6. Access: membership filter, not deletion

**Decision:** Inbox and unread-count queries join `member` on the notification's workspace and
require `notification.created_at >= member.createdAt` (as epoch ms:
`unixepoch(m."createdAt", 'subsec') * 1000`). Leaving or being removed drops the member row, so
the notifications vanish at once (FR-029); rejoining creates a new row with a later `createdAt`,
so the old ones don't come back. The fan-out checks membership too (FR-010). Retention cleanup
(R10) deletes the hidden rows in time.

**Rationale:** no change to 001's removal path or its budgets; correct for every way of leaving.
The fan-out also checks that the person was a member when the change happened, so a drain delayed
past a rejoin doesn't tell them about changes from while they were away (review 2026-11-28).

**Alternatives considered:** deleting notifications in the removal batch (touches 001's member
removal, leave, deactivation and auto-join paths; easy to miss one).

## R7. Deep links into a paged timeline

**Decision:** The timeline endpoint gains `through=<sequence>`: it returns every entry from the
newest down to and including that sequence, capped at 500 (ten pages), with the usual
`nextCursor` for older ones. A notification link carries the target's change-event ID; the inbox
API returns its `sequence`, and the task page requests `through` when the URL has `highlight`. The
entry is scrolled into view and highlighted for 2 seconds (no motion under reduced motion).

For a comment notification the target is the `comment.created` event, which is the comment's
timeline entry.

**Rationale:** the timeline loads newest first in pages of 50 (`TIMELINE_PAGE_SIZE`); an older
target would otherwise not be on screen. `through` keeps the list contiguous, so "load earlier"
still works. With 30-day retention the cap is rarely reached; beyond it the page opens at the
newest entries with a note.

**Alternatives considered:** loading earlier pages until found (up to 40 round trips at the
defined size); a detached "page around" view (gaps in the list).

## R8. Live updates on the per-person channel

**Decision:** The existing `UserChannel` Durable Object (feature 001) carries two new messages:

- `NOTIFICATIONS_CHANGED` `{ unreadCount }`, sent by the consumer to each recipient after its batch
  commits, and by read-state writes to the person's other sessions;
- `MY_TASKS_CHANGED` `{ workspaceId }`, sent by the consumer to current and former assignees of a
  task whose status, assignees, due date, priority or archive state changed, actor included.

The web client invalidates the unread count, inbox and My tasks queries on them, and refetches
after reconnecting (R8 of 001's live channel).

**Rationale:** the channel already authenticates per session and survives hibernation cheaply;
carrying the count saves a request per message.

**Alternatives considered:** polling the count (wasteful and slower than 5 s at sensible rates); a
new Durable Object class (no benefit over `UserChannel`).

## R9. Queue configuration and latency

**Decision:** `wrangler.jsonc` gains:

- producer binding `EVENTS` → `ppm-events`;
- consumer with `max_batch_size: 100`, `max_batch_timeout: 0`, `max_retries: 5`,
  `retry_delay: 5`, `max_concurrency: 1`, `dead_letter_queue: "ppm-events-dlq"`;
- `triggers.crons`: `"* * * * *"` (outbox sweep) and `"17 3 * * *"` (retention).

**Rationale:** the docs list `max_batch_timeout` as 0–60 s with a 5 s default; the default alone
would use most of the 5-second budget (SC-001), so it's 0. Wake-ups are idempotent, so a batch of
any size triggers one drain. The DLQ catches a drain that keeps failing; the sweep re-enqueues the
work once the cause is fixed, so a dead-lettered wake-up loses nothing.

**Deployment change:** both queues must exist before deploying (`wrangler queues create
ppm-events` and `ppm-events-dlq`). `docs/self-hosting.md` and `MANUAL.md` gain the commands.
Queues and cron are included in the Workers Paid plan the constitution already requires.

**Local and tests:** `wrangler dev` runs queues locally (Miniflare) and invokes the consumer on
send, so e2e needs no extra process. Consumer concurrency isn't simulated locally. Server tests
call the drain and the scheduled handler directly for deterministic checks, plus one test that
sends through the real `EVENTS` binding and waits for the notification (constitution XI).

## R10. Retention

**Decision:** The daily cron deletes notifications whose `last_event_at` is older than 30 days,
with their `notification_event` rows, in chunks of 500 per statement until none remain or 50
chunks ran. It also deletes `task_follow` rows of people no longer in the workspace. Migration
`0005` adds an index on `notification (last_event_at)`.

The constitution's `TODO(RETENTION_PERIODS)` becomes "notifications: 30 days; delivery logs: set
by feature 007" through a MINOR amendment (2.0.0 → 2.1.0) with a Sync Impact Report, per the
Governance section.

**Rationale:** the owner chose 30 days (spec Clarifications); chunking keeps each statement well
inside D1 limits.

## R11. Following: state rows, change events only for manual actions

**Decision:** `task_follow (task_id, user_id)` holds `state = 'following' | 'unfollowed'`.
Auto-follows are `insert … on conflict do nothing` in the consumer, so an explicit unfollow
always wins (FR-001, FR-002). Manual follow and unfollow are upserts from the API that record
`task.followed` / `task.unfollowed` change events (FR-031). Those actions are excluded from the
task timeline, the project activity and the fan-out.

The task read gains `following: boolean` as a correlated subquery in `TASK_SELECT`, so opening a
task keeps its 003 budget.

## R12. Notification settings

**Decision:** `notification_setting (user_id, type)` stores one row per update type the person
turned **off**; no row means on. Types: `comment`, `status`, `priority`, `due_date`, `archived`
(covers restored too). The fan-out reads the page's recipients' rows in its context query.

**Rationale:** defaults need no backfill; new types later default to on.

## R13. My tasks

**Decision:** One query over `task_assignee` joined to `task`, `workflow_column` and `project`,
filtered by FR-025, ordered by `due_date is null, due_date, priority rank, project key, number`,
grouped in the client. It returns at most 1,000 rows (the defined size), with ancestor chains
from the same `json_group_array` approach 003 uses on cards. No paging: the list is bounded by
what one person can have open.

## R14. Inbox query shape

**Decision:** `GET /api/me/notifications` pages notifications by `(last_event_at, id)` desc, 50
per page, filtered by membership (R6) and optionally `read_at is null`. One statement returns
the page with each notification's task, project, workspace and up to 20 covered events as JSON
(the rest counted), plus the people and column names the sentences need. Grouping by task is
done in the client over all loaded pages, groups ordered by their newest notification.

Sentences reuse the 004 timeline builder (`apps/web/src/lib/timeline.ts`) for update reasons, and
new catalogue keys for direct reasons and merged summaries.

## R15. Testing

- **Unit:** `fanOut` rule table (R4), merge window edges (R5), sentence builder for every reason.
- **Runtime (workerd, real D1):** drain claim and exactly-once under two concurrent drains; merge
  race (two drains for the same recipient and task); history not replayed after the migration;
  retry on a failing batch leaves events undelivered; DLQ configured; retention chunks;
  membership filter and rejoin; every new endpoint in the isolation matrix and the budget tests;
  `through` paging.
- **End to end through the Queue** (constitution XI): a comment with a mention, sent through the
  real `EVENTS` binding, produces the notification and a `NOTIFICATIONS_CHANGED` push.
- **Browser (Playwright):** mention → bell → inbox → highlighted comment; follow/unfollow; mark
  read/all read in two tabs; My tasks; settings; axe on inbox, My tasks and settings in both
  themes; keyboard-only inbox. During development only the new specs run in Chromium; the full
  three-browser suite runs once before Done.
