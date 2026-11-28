# Research: Board and Task UI Refresh

Decisions for feature 005. Format: Decision, Rationale, Alternatives considered. Package facts
were checked against the npm registry on 2026-11-28; facts about our code against
`apps/web/src` and `apps/server/src` on the same day.

## R1. Icons: lucide-react

**Decision:** `lucide-react` 1.77.0 (ISC licence, typed, tree-shaken per icon; the newest release past the repo's 7-day minimum release age on
2026-11-28). `components/icons.tsx` keeps its exported names (`MenuIcon`, `CalendarIcon`,
`CommentIcon`, `MoreIcon`, `PriorityIcon`, …) and re-exports lucide icons under them, plus the new
ones this feature needs (status circles, plus, close, panel, kanban, list, activity, archive,
settings, user). Icons stay decorative (`aria-hidden`) unless a control names them, as in 002.

**Rationale:** owner-approved dependency (2026-11-28). Keeping our names means call sites don't
change, and a later icon swap touches one file. Kaneo uses the same set, which is most of the
look the owner wants.

**Alternatives considered:** keep drawing icons in-house (the owner chose lucide); `@phosphor-icons`
or Heroicons (not what Kaneo uses, so further from the reference).

## R2. Typeface: Geist, self-hosted through Fontsource

**Decision:** `@fontsource-variable/geist` 5.3.0 (OFL-1.1), imported once in `main.tsx`. Vite bundles the woff2 files into `dist/assets`, so the Worker serves
them from the deployment (FR-019, SC-006). `--font-sans` becomes Geist with the system stack as
fallback. Task numbers and code keep the system monospace font (owner, 2026-11-28).

**Rationale:** owner approved Geist. Fontsource packages ship the font files and `@font-face` CSS
for bundlers, with `font-display: swap`; the variable font covers every weight in one file per
style.

**Alternatives considered:** Vercel's `geist` package (built for Next.js's font loader); Google
Fonts or a CDN (requests to another site, against SC-006); copying the font files by hand (no
updates, no licence file).

## R3. The task drawer reuses Base UI's Drawer, as a modal

**Decision:** the task drawer is a Base UI `Drawer` (already used for the mobile sidebar in
`components/ui/drawer.tsx`) opened from the right: modal, with a backdrop dimming the view, focus
trapped inside, Escape and outside clicks closing it, and focus returned to the opener (FR-006,
clarification 2). Wide screens: `min(48rem, 50vw)` wide; below the sidebar breakpoint, full
screen. The slide and fade stop under `prefers-reduced-motion` (FR-020).

**Rationale:** the owner chose a dimmed, blocking drawer. Base UI already provides the focus
management and dismissal we'd otherwise hand-roll, and it's tested in our e2e and axe runs.

**Alternatives considered:** a non-modal side panel (the owner chose modal); a custom panel
(re-implements focus trapping, constitution XVII).

## R4. The open task lives in the URL; task links open the full page

**Decision:** two addresses for a task, one per surface (spec clarifications, second session):

- **Drawer:** project views (`/p/{KEY}/board`, `/list`, `/activity`) accept `?task={KEY-n}`.
  Opening a card, list row or Activity entry navigates (push) to the same view with `task` set;
  closing navigates back when the drawer was opened in the app (a flag in history state), and
  replaces the URL without `task` when it was opened from a link, so Back never leaves the app.
  A `?task=` link opens the view it names, with the drawer (FR-004).
- **Full page:** `/workspace/{id}/t/{KEY-n}` stays a route and becomes the full page (R14). Every
  link made before this feature keeps working (FR-005, SC-003).

**Link map** (every call site that links to a task today):

| Call site | Goes to |
|---|---|
| `TaskCard.tsx` (board card) | `?task=` on the current view |
| `TaskTree.tsx` (list row) | `?task=` on the current view |
| `p/$key/activity.tsx` (Activity entry) | `?task=` on the current view |
| `Subtasks.tsx` (subtask title) | `/t/{ref}`, pushed |
| `TaskDetail.tsx` (ancestor path, "↗ Subtask of {parent}") | `/t/{ref}`, pushed |
| Drawer's "Open full page" | `/t/{ref}`, pushed |

Pushing means Back from a full page opened inside the drawer returns to the view with the drawer
(spec Edge Cases). Cards stay real links (`href` is the `?task=` address), so Enter, middle-click
and "open in new tab" work, and opening a card doesn't start a drag.

**Not found:** a `?task=` that doesn't resolve shows 003's "We couldn't find that…" as a status
notice at the top of the view, in place of the drawer (spec Edge Cases), and replaces the URL
without `task`, so a reload doesn't show it again. A bad `/t/` ref keeps 003's not-found page, as
does a `?task=` on a project that can't be seen. Neither hints that the task exists.

**Rationale:** FR-004 (shareable, Back closes, reload reopens) and FR-005. TanStack Router's typed
search params already back the board and list routes; a parameter keeps the view mounted
underneath, so the board doesn't reload or lose its scroll.

**Alternatives considered:** a nested route `/p/{KEY}/board/t/{ref}` (one route per view, more
moving parts, same result); redirecting `/t/` to the board (the first plan, superseded by the
owner's second session); local state (not shareable, no Back).

## R5. One task body, two shells

**Decision:** `TaskDetail` stays the one body for both surfaces. It renders, in order: "↗ Subtask
of {parent}" (subtasks only), the ancestor path, the task number and title (edited in place), the
description, `Subtasks` and 004's Activity with the composer above the timeline. Around it:

- `TaskProperties`: the status, priority, assignees and due-date editors. Each is a button that
  opens a Base UI `Menu` with radio items (status, priority) or a `Popover` (the existing
  `PeoplePicker`; the existing `DatePicker` with "Clear"). Two layouts from the same editors:
  `chips` (a row, in the drawer and the new-task dialog) and `panel` (labelled rows under
  "Properties", on the full page, R14).
- `TaskDrawer`: the Base UI drawer shell (R3) with the header (task number, Archive, "Open full
  page", "Task actions" with "Move to parent…", "Close task"), `TaskProperties` as chips, then
  `TaskDetail` with the title as `h2`.
- The full page (R14): `TaskDetail` with the title as `h1`, as in 003.
- `lib/task-surface.ts`: the task and project queries, access, live subscription and not-found
  logic now in `t/$ref.tsx`, as a hook both shells call.

The same save, revert and live logic as 003 (`apply`, `cacheTask`, `useArchivedBy`). While the
task loads, the drawer shows the card's cached row from the board or list page (title, chips) so
it appears at once (SC-004), then fills in the description and the rest.

**Rationale:** FR-007: everything the page did must work in both places. One body means one place
to change it and no drift; the 003/004 tests that open `/t/…` keep testing the same component.

**Alternatives considered:** a drawer copy and a page copy (two places for every later change);
native `<select>` inside chips (doesn't look like the reference, and can't show icons); rebuilding
pickers (XVII).

## R6. Creating a task with its properties in one write

**Decision:** `POST /workspaces/{id}/projects/{key}/tasks` gains optional `description`,
`priority`, `dueDate`, `assigneeIds` and `position: "top" | "bottom"` (default `bottom`, so 003
callers keep their behaviour). The context read checks assignee eligibility with the same
`json_each` subquery `setAssignees` uses; the batch inserts the task, its assignees, the counters
and one `task.created` change record whose `changes` gain the chosen fields. `position: "top"`
ranks before the column's first live task (one more subquery in the same context read). Budget
stays 4.

**Rationale:** FR-010 (every value, recorded as 003 records changes) and constitution IV (one
change, one record, one batch). Three calls (create, patch, assignees) would cost three round
trips, three records, and leave half-made tasks when one fails.

**Alternatives considered:** create then patch from the client (not atomic, three records); a
separate endpoint (two ways to create a task, against constitution III); client-computed
neighbours for the top position (the first card may not be loaded or may have moved).

## R7. Column counts come with a column's first page

**Decision:** a column page without a cursor also returns `total`: the number of live tasks in
the column under the board's subtask setting, from a `count(*)` in the page's existing batch, over
`task_board_idx (project_id, column_id, archived_at, depth, rank, id)`. Later pages omit it. The
web app adjusts the cached total on its own creates, moves and archives, and live messages
refetch it with the column.

**Rationale:** FR-014 needs the real total, not the loaded count, and the spec allows a count
only within the board's existing budget of 3: a statement in the same batch costs no round trip.
At the defined size (10,000 tasks, three columns) the count reads about 3,300 index entries.

**Alternatives considered:** counting loaded cards (wrong past 50); a counts endpoint (one more
request per board, more budget); a counter column per workflow column (a write on every move,
for little gain).

## R8. Sidebar: projects from the existing list, groups remembered

**Decision:** the sidebar's "Projects" group reads `projectsQuery(workspaceId)` (003's `GET
/projects`), already cached by the workspace home. Live projects only, by name. "Add project"
opens 003's create-project dialog. Collapsed groups are stored in `localStorage`
`ppm.sidebar.groups` (`{ overview: boolean, projects: boolean }`). The current project is the
`$key` route parameter on project views, and the key parsed from `$ref` (`parseTaskRef`) on the
task's full page, which sits outside `p/$key/`.

**Rationale:** FR-017 without a new request: the list is one cached query per workspace, already
fetched on the home page and refetched by live updates.

**Alternatives considered:** a dedicated sidebar endpoint (duplicates `GET /projects`).

## R9. Quieter visual tokens, same contrast rules

**Decision:** in `styles.css`:

- **Surfaces:** the app background moves one step greyer (`--surface`); columns use a tinted
  panel (`--surface-sunken`, new); cards and drawers stay white (`--surface-raised`).
- **Lines:** `--line` softens; control borders keep `--line-strong` at 3:1 against their
  background (002 FR-028).
- **Corners:** cards, columns, chips and dialogs get larger radii (`rounded-xl` for panels,
  `rounded-lg` for cards and chips).
- **Sidebar:** text uses `--muted`; hover and current use `--ink` with `--hover` and a pill.

`apps/web/test/contrast.test.ts` keeps checking every token pair in both themes and every accent;
the new token joins its pairs.

**Rationale:** FR-020 and 002's measured contrast rules stay the gate for every colour change.

## R10. New tasks at the top

**Decision:** the new-task dialog and the subtask add (on boards that show subtasks) send
`position: "top"`; the optimistic card is inserted first in the cached column. "Move to…" and
status changes keep sending no neighbours, so they go to the end as in 003 (FR-016,
clarification 4).

## R11. Browser state

| Key | Value | Use |
|---|---|---|
| `ppm.sidebar.groups` | `{ "overview": bool, "projects": bool }` (true = collapsed) | FR-017 |
| `ppm.newTask.createMore` | `"1"` or absent | FR-011 |

## R12. Tests

- **Server:**
  - create-with-properties (atomic, eligibility, one record, `position: "top"` ordering, budget
    4);
  - column `total` on first pages, absent on later ones, budget 3;
  - a new project returns and stores `showSubtasksOnBoard: true` and records it in
    `project.created`; existing projects keep their value (R13).
- **Web:**
  - drawer open, close, Back and focus return; the not-found notice in place of the drawer, with
    `task` dropped from the URL;
  - the link map (R4): card, row and Activity links carry `?task=`, subtask and ancestor links
    `/t/`;
  - the full page: breadcrumb, Properties panel, the panel before the description in DOM order;
    drawer and page render the same `TaskDetail` sections;
  - chip and panel editors with save and revert;
  - the Subtasks section: header count, inline add staying open, Cancel and Escape, the checkbox's
    target column (done, not cancelled), the completion confirmation, no checkbox without a done
    or to-do column, revert on failure;
  - the new-task dialog: required title, "Create more" keeping the chips, discard confirmation;
  - column header counts; card chips' accessible names; the "↗" line short and full forms, and the
    full chain on focus;
  - sidebar groups remembered.
- **e2e:**
  - specs that click a card or Activity entry and then read the task (`task-detail.spec.ts`,
    `comments.spec.ts`) read it in the drawer; the specs that `goto('/t/…')` keep the full page;
  - tests that assumed new projects hide subtasks set the setting explicitly (plan Risks);
  - new specs cover the drawer, the full page with expand and Back, the Subtasks section, the
    dialog and the sidebar;
  - axe on the drawer, the full page and the dialog in both themes;
  - keyboard flows through the dialog, the drawer and the Subtasks section;
  - no request leaves the deployment (SC-006, via `page.on("request")`).
- **Performance:** the drawer shows the title within 0.3 s from a card and 1 s from a link
  (SC-004); the 10,000-task board check from 003 still passes with counts.

## R13. New projects show subtasks on the board

**Decision:** `createProject` (`apps/server/src/repositories/projects.ts`) inserts
`show_subtasks_on_board: 1` instead of `0`, and `project.created`'s `changes` gain
`showSubtasksOnBoard: true`. No migration: the column's SQL default stays `0`, which never applies
because the insert always sets the value; existing rows are untouched (FR-016a). `POST /projects`
returns the new value, so it is a contract change (contracts/http-api.md). Settings keeps the
toggle from 003.

**Rationale:** the owner's choice ("like Kaneo"), with existing projects unchanged. Changing the
insert is the whole change; a migration to change the default would rebuild the table in SQLite
for a value nothing reads.

**Alternatives considered:** a migration changing the default (table rebuild, no gain); flipping
existing projects (the owner said they keep theirs).

## R14. The full page, laid out like Kaneo's

**Decision:** `t/$ref.tsx` renders:

- a header with the breadcrumb "{project} / {KEY-n}" (the project links to its board) and, for
  those who may, Archive and the "Task actions" menu;
- a CSS grid with three areas in DOM order: `head` ("↗ Subtask of", path, number, title),
  `props` (`TaskProperties` as the panel, under the heading "Properties") and `body`
  (description, subtasks, Activity). Wide screens: `"head props" "body props"`, the panel a
  sticky right column about 18rem wide. Below the sidebar breakpoint: one column, `head`, `props`,
  `body`, so the panel sits above the description (FR-007a) and the reading order matches what's
  on screen;
- the archived, Viewer and archived-project notices from 003 and 004 above the grid.

`TaskDetail` takes the split as two render slots (`head` and `body`), so the page and the drawer
still share every section (R5).

**Rationale:** FR-007a with one DOM order for both layouts: no section rendered twice, and screen
readers and keyboard users meet the properties where sighted users on phones do.

**Alternatives considered:** rendering the panel twice and hiding one per breakpoint (two copies
of every editor in the accessibility tree); `order` in flexbox (visual order differs from DOM
order, against WCAG 1.3.2 and 2.4.3).

## R15. The Subtasks section

**Decision:** `Subtasks.tsx` becomes Kaneo's section:

- **Header:** "Subtasks" and "{done}/{total}" from the task's `progress`, which counts all
  descendants as the card does (constitution XII); a "+" (`button` "Add a subtask") for those who
  may edit, on a live task below `MAX_DEPTH`.
- **Inline field:** "+" opens a title field (label "Add a subtask") with "Add" and "Cancel".
  Enter or Add creates (with `position: "top"` when the board shows subtasks, R10), clears the
  field and keeps it open with focus; Escape or Cancel closes it and returns focus to "+".
  Errors show under the field, as today.
- **Rows:** a native checkbox ("Mark {task} done" / "Mark {task} not done", for those who may
  edit), the status icon for the subtask's category, the title as a link to its full page (R4),
  and its assignees' avatars or a "?" with "Unassigned".
- **Ticking:** checked means the subtask's category is a done category (`done` or `cancelled`).
  Ticking moves it with `moveTask` (no neighbours, so to the end of the column, FR-016) to the
  first column by position whose category is `done`, falling back to the first `cancelled` one;
  unticking moves it to the first `todo` column, falling back to the first `backlog` or
  `in_progress` one. The move goes through `useCompleteParentGuard`, so a subtask with open
  subtasks of its own asks first (feature 003). The row updates optimistically and reverts with
  003's message on failure. Without a target column for either direction, the checkbox isn't
  shown (spec Edge Cases).
- "Load more" for long lists stays.

**Rationale:** FR-007b and FR-007c on existing calls: `createTask`, `moveTask` and the guard. A
`done` column first, so a ticked subtask never lands in Cancelled when that column happens to come
first.

**Alternatives considered:** a "complete" endpoint (a second way to move a task, constitution
III); counting direct children only in the header (disagrees with the card's progress and XII).

## R16. The "↗ {parent}" line on subtask cards

**Decision:** `TaskPath` in `TaskCard.tsx` becomes the line above the task number: a decorative
"↗" icon (lucide `ArrowUpRight`, exported as `ParentIcon`), then the parent's title, or
"{top} › … › {parent}" when the chain is longer than two. The full chain is the line's accessible
text (as today) and is shown in place of the short form while the card is hovered or has keyboard
focus (`group-hover`, `group-focus-within`), wrapping instead of truncating. Only subtask cards
have the line.

**Rationale:** FR-015 and constitution XII ("the full chain appears on hover or focus"). 003's
`title` attribute appears only on mouse hover; showing the full chain in the card itself works for
both and needs no tooltip component.

**Alternatives considered:** a tooltip (a new component for one line, and tooltips on cards fight
the drag handle); keeping `title` only (fails XII's focus clause).
