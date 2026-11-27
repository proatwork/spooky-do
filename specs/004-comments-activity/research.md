# Research: Comments and Activity

Decisions for feature 004. Format: Decision, Rationale, Alternatives considered. Facts about the
existing code were checked against `apps/server/migrations/0003_projects_tasks.sql` and
`apps/server/src/repositories/` on 2026-11-27.

## R1. The timeline is read from `change_event`

**Decision:** A task's timeline and a project's activity are pages of `change_event` rows. Posting
a comment records a `comment.created` event; the timeline joins `comment` to show the comment's
current text, "edited" mark or placeholder. `comment.edited` and `comment.deleted` events are
recorded (FR-021) but not shown as entries of their own; the comment's row already shows its
state.

**Rationale:** Every change since 003 is already in `change_event` with its author, time and via
(constitution IV). Reading one ordered table gives one keyset-paged query instead of merging two
sources, and comments sit in the right place in time automatically.

**Alternatives considered:** a `UNION` of `comment` and `change_event` (two sort keys, harder
paging, two indexes per query); a separate `activity` table written alongside (duplicates the
outbox).

## R2. Comment events use the task as their subject

**Decision:** Comment writes record events with `subject_type = 'task'`, `subject_id` = the task,
and `changes.commentId`. The task's per-subject `sequence` then orders its whole timeline, and the
existing `unique (subject_type, subject_id, sequence)` index serves the timeline query, newest
first by `sequence`.

**Rationale:** `change_event.subject_type` has `CHECK (subject_type in ('project', 'task'))`.
Adding `'comment'` means rebuilding the table in SQLite (the reason 003 left `action` without a
`CHECK`). A comment is part of its task's story anyway, and plugins (constitution IV) receive
`comment.*` events on the task they concern.

**Alternatives considered:** rebuilding `change_event` to allow `'comment'` (copies every event,
for no reader benefit); a `task_id` column on `change_event` (another index for the same order the
unique index already gives).

## R3. Recording the "before" values

**Decision:** From 004 on:

- `task.moved` adds `fromColumnId`;
- `task.updated` adds `fromTitle` when the title changes;
- archiving and restoring a task also record an event on **each descendant** archived or restored
  with it (`changes.archiveRootId`), written by one `INSERT … SELECT` over the subtree in the same
  batch.

`task.assignees_changed` already records `added` and `removed` (checked in `tasks.ts`). Older
events are shown with what they have (spec Clarifications): "moved this to In Progress",
"renamed this to "…"".

**Rationale:** FR-013 and FR-016. A subtask's timeline must say it was archived with its parent
even after a restore clears `archive_root_id`, so the fact has to live on the subtask's own
history.

The per-descendant rows get IDs from `lower(hex(randomblob(16)))`: 32 characters from the base62
alphabet, like `newId()`. App-generated IDs aren't possible there because D1 allows 100 bound
parameters per statement and a subtree can be larger.

**Alternatives considered:** deriving a subtask's archive history from its ancestors' events at
read time (lost after a restore, and wrong after a re-parent); reading all descendant IDs first
and inserting with app IDs (parameter limit, extra round trip).

## R4. Comment storage and deletion

**Decision:** A `comment` table with `body` that becomes `null` on delete, plus `deleted_at` and
`deleted_by`. Events never contain comment text. Deletion is a soft delete of the row (the
placeholder needs author and time) but a hard delete of the text.

**Rationale:** Spec Clarifications: nobody can read a deleted comment's text afterwards,
including through the API or the change records.

**Alternatives considered:** keeping the text for admins (contradicts the decision); deleting the
row (the placeholder and the timeline entry would vanish).

## R5. Comment counts live on the task

**Decision:** `task.comment_count`, kept in the same batch as each comment create and delete, and
returned in the existing task shape.

**Rationale:** Board columns and list pages keep their 003 budgets (spec), with no join or
subquery per card. Same pattern as 003's progress counters, with one row to update.

**Alternatives considered:** a `count(*)` subquery per card (cost grows with comments on every
board page).

## R6. Mention syntax and storage

**Decision:** In the stored text a mention is `@[Ana Pop](mention:USER_ID)`. The label is only a
fallback; screens show the person's current name, looked up by ID. A markdown-it inline rule turns
the token into a link to `/workspace/{id}/members#member-{userId}`. Mentions are also stored in
`comment_mention (comment_id, user_id)`, one row per person, replaced on edit (FR-011).

On create and edit, every mentioned ID must be a member of the workspace, or a deployment admin.
On edit, people the comment already mentioned are allowed even if they've left. Anything else is
refused with `NOT_A_MEMBER` (003's code). The composer only offers members, so this only stops
crafted API calls.

**Rationale:** Names follow renames (spec). The syntax is readable while editing, survives
copy-paste, and is unambiguous to parse. The join table is what a notifications feature will
read.

**Alternatives considered:** `@name` text (breaks on renames and duplicate names); storing only
the join table (the position in the text would be lost); an HTML or rich-text editor (a new
dependency, and inconsistent with descriptions).

## R7. The composer's mention suggestions

**Decision:** A plain `textarea` with `aria-autocomplete="list"`, a listbox popup under it and
`aria-activedescendant`, built in-house (about 120 lines). It opens on "@" plus letters before
the caret, filters the workspace's members (002's `membersQuery`), and moves with Up, Down,
Enter, Tab and Escape. The chosen person replaces the typed "@text" with the token.
`mod+Enter` sends the comment.

**Rationale:** Base UI's Combobox owns its own input and can't attach to a word inside a
`textarea`. The WAI-ARIA combobox pattern on a textarea is small and testable. Constitution XVII:
no library fits without replacing the textarea.

**Alternatives considered:** a mentions library (a new dependency, and the owner's approval for a
small widget); a separate "Mention someone" button only (slower, and not what people expect).

## R8. Timeline entries and sentence rendering

**Decision:** The API returns entries as recorded: `kind` (`comment` or `change`), `action`,
`changes`, actor, `via`, time. Each response also carries a `people` map (actors, mentioned and
assigned people, with `inWorkspace`) and a `tasks` map (parents and archive roots: ref and
title). The web app turns entries into sentences from catalogue keys; column names come from the
project's columns already loaded.

`via: plugin` reads "via a plugin" until plugins record their name. The spec row "via {plugin}" is
amended.

**Rationale:** Wording stays in the catalogue (constitution XIII); the API stays data (constitution
III, MCP can format its own). The maps avoid one lookup per entry.

**Alternatives considered:** server-rendered sentences (wording outside the catalogue, English
only).

## R9. Paging

**Decision:**

- **Task timeline:** newest first by `sequence`, 50 per page. The cursor is the last `sequence`.
  The client shows each page reversed, oldest at the top, with "Show earlier" above.
- **Project activity:** `change_event` by `(project_id, created_at desc, id desc)`, 50 per page,
  with a new index. It leaves out `comment.edited` and `comment.deleted`, comments that are now
  deleted, and per-descendant archive and restore events (`changes.archiveRootId` set; the
  root's own event says it).
- **"Comments only":** `action = 'comment.created'` (and, for the project view, not deleted).

**Rationale:** FR-012, FR-017, FR-018; keyset paging stays fast at 200,000 events per project
(spec size).

**Alternatives considered:** offset paging (slow deep pages, unstable under inserts).

## R10. Live updates

**Decision:** Three new project-hub messages, `COMMENT_CREATED`, `COMMENT_UPDATED` and
`COMMENT_DELETED`, each with `{ ref, commentId }`. As in 003, the client refetches what they name.
Every message that names a task (003's included) also refetches that task's timeline and the
project's activity, if loaded.

The composer is a separate component, so refetching the thread never resets what someone is
typing (FR-024).

**Rationale:** Same channel and same "name it, refetch it" rule as 003 (its live contract).

**Alternatives considered:** pushing comment bodies (patch logic and permission concerns for no
gain at this size).

## R11. Rendering comment Markdown

**Decision:** Comments use 003's `InlineMarkdown` renderer (markdown-it, raw HTML off, links in a
new tab with `rel="noopener noreferrer"`), extended with the mention rule (R6), and a read-only
display mode.

**Rationale:** FR-001: the same rendering and safety as descriptions; one renderer to test against
injection strings.

## R12. New error codes

| Code | HTTP | When |
|---|---|---|
| `TASK_ARCHIVED` | 409 | A comment write on a task that is archived (alone or with an ancestor) |
| `COMMENT_DELETED` | 409 | Editing or deleting a comment that was already deleted |

The rest reuses existing codes:

- `FORBIDDEN` for Viewers, and for editing or deleting someone else's comment without the right;
- `PROJECT_ARCHIVED`, `WORKSPACE_ARCHIVED`, `NOT_A_MEMBER`, `NOT_FOUND`;
- `VALIDATION_FAILED` for empty or too-long text, with `details.reason` (`empty` or `tooLong`)
  and `details.count`, so the field shows the right sentence.

## R13. Budgets

| Request | Queries |
|---|---|
| Timeline or activity page | session, access, page read, maps read (people and tasks for that page) = **4** |
| Comment create or edit | session, access, context read (task and project live, comment author and state, mentioned IDs' membership), one batch (comment, mentions, counter, event, read-back) = **4** |
| Comment delete | same shape = **4** |

Within the spec's budgets.

## R14. Tests

- Budget tests for the five endpoints, with literal paths for `coverage.test.ts`.
- The isolation matrix gains every new endpoint, Viewer writes included.
- Deleted text unreadable by every endpoint and by `change_event`.
- Mention validation; injection strings in comments.
- Sentences for every action, old payloads included.
- Live messages to other sessions only.
- e2e in three browsers: comment, mention, edit, delete, timeline filter, project activity, and two
  browsers live.
- axe on the task page with a timeline and on the Activity view.
- A seeded performance e2e: 2,000 events and 500 comments on one task, 200,000 events in one
  project.
