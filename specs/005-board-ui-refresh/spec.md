# Feature Specification: Board and Task UI Refresh

**Feature Branch**: `005-board-ui-refresh`

**Created**: 2026-11-28

**Status**: Ready

**Input**: User description: "Board and task UI refresh, modelled on Kaneo's board (the owner shared screenshots of Kaneo's board, new-task modal, task drawer and sidebar and wants ours to look and work like them). Board columns with a header (status icon, name, task count, "+") and the add-task control at the top; adding a task opens a modal with property chips and "Create more"; clicking a card opens the task in a drawer from the right, with a chip bar for status, priority, assignees and due date; a project header with breadcrumb and view tabs; an airier sidebar with Overview and Projects groups; lucide icons and the Geist font (approved new dependencies); quieter visual system. No start date, labels, task delete, search box, notifications bell, calendar, gantt or backlog in this feature. No API or data-model changes expected."

## Clarifications

### Decisions made by the owner (2026-11-28)

- **Reference:** Kaneo's board, new-task modal, task drawer and sidebar, from screenshots the owner
  shared. Earlier features asked only for Kaneo's "feel"; this one asks for its layout and
  interaction, in our own product's words, colours and accessibility rules.
- **Due date only.** Tasks get no start date; the data model is unchanged.
- **Drawer and full page.** Cards open the drawer; the drawer's expand button, subtask rows and
  task links open the task's full page, laid out like Kaneo's (amended later the same day, see the
  second session below).
- **New dependencies approved:** an open-source icon set (lucide) and the Geist typeface, served
  from the deployment itself.
- **Out of scope:** labels, deleting tasks (archive stays), a search box, a notifications bell,
  calendar, gantt and backlog views. They belong to later features.

### Session 2026-11-28

- Q: When someone opens a task link, which view should appear behind the drawer? → A: Always the
  board, whoever opens it. *(Superseded below: task links open the full page; the drawer's own
  `?task=` link opens the board with the drawer.)*
- Q: While the task drawer is open, should the board behind it stay usable, or be dimmed and
  blocked? → A: Dimmed and blocked: focus stays in the drawer; clicking outside or Escape closes
  it.
- Q: With "Create more" ticked, what should the dialog keep for the next task? → A: Status,
  priority, assignees and due date; only the title and description are cleared.
- Q: Where should a newly created task appear in its column? → A: At the top of the column, next
  to the "+" that made it (feature 003 added new tasks at the bottom).

### Session 2026-11-28 (after more Kaneo screenshots: subtasks and the task page)

- Q: What should clicking a subtask, or the drawer's expand button, do? → A: Open the task's full
  page, like Kaneo's: the task in a main column with "↗ Subtask of {parent}", its properties in a
  panel on the right. Cards still open the drawer. Task links (`/workspace/{id}/t/{KEY-n}`) open
  the full page.
- Q: Should new projects show subtasks as their own cards on the board? → A: Yes, by default, like
  Kaneo. The per-project setting stays, and existing projects keep theirs.
- Q: How do subtask cards show where they sit (constitution XII), since Kaneo's cards show nothing?
  → A: A small muted "↗ {parent}" line above the task number, only on subtask cards; deeper chains
  read "{top} › … › {parent}", with the full chain on hover and for screen readers.
- Subtasks inside a task follow Kaneo's section: a "Subtasks {done}/{total}" header with "+", an
  inline field with "Add" and "Cancel", and rows with a done checkbox, the status icon, the title
  (opening the subtask's full page) and the assignee's avatar or "?".

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Open a task without leaving the board (Priority: P1)

A Member clicks a card. The task slides in from the right over the board: its number, title,
description, subtasks and activity, with its status, priority, assignees and due date as a row of
chips right at the top, each changed in one or two clicks. The board stays where it was behind
the drawer. The person closes the drawer and carries on, or presses expand to work on the task's
full page. They add a subtask from the "+" in the Subtasks section, tick another one done, and
open a third on its own page, which says "↗ Subtask of" its parent.

**Why this priority**: opening a task is the most frequent action in the product. Doing it in
place, with the board still in view, is the core of how Kaneo feels and what the owner asked for.

**Independent Test**: on a board, open a card, change each property from the chip bar, edit the
title and description, add, tick and open subtasks, add a comment, close it; expand a task to its
full page; open a task link in a new tab; open a task from the list view and the Activity view.

**Acceptance Scenarios**:

1. **Given** a board, **When** someone clicks a card (or presses Enter on its link), **Then** a
   drawer opens from the right with the task, the board stays visible (dimmed) and in place behind
   it on wide screens, and the address bar shows the task's link.
2. **Given** an open drawer, **When** the person changes status, priority, assignees or due date
   from the chip bar, **Then** each change takes effect at once, the card on the board updates
   behind the drawer, and a failed save goes back with the message from feature 003.
3. **Given** an open drawer, **When** the person presses Escape, clicks the close button or uses
   the browser's Back button, **Then** the drawer closes, the address returns to the view's own,
   and focus goes back to the card they opened.
4. **Given** a task link (`/workspace/{id}/t/{KEY-n}`), **When** anyone who can see the task opens
   it (signed in, or after signing in), **Then** they land on the task's full page; a drawer link
   copied from the address bar (`?task=`) opens the board with the drawer.
5. **Given** a subtask, **When** its drawer or full page is open, **Then** it shows "↗ Subtask of
   {parent}" and the full chain of parent tasks, each a link to that task's full page
   (constitution XII).
6. **Given** the list view or the project's Activity view, **When** someone opens a task from it,
   **Then** the same drawer opens over that view.
7. **Given** a Viewer, an archived task or an archived project, **When** its drawer or full page
   is open,
   **Then** everything is shown and nothing can be changed, with the notices from features 003
   and 004.
8. **Given** an open drawer, **When** the person presses expand, **Then** the task's full page
   opens: the task in a main column, its properties in a panel on the right, the breadcrumb
   "{project} / {KEY-n}", and the same sections and editing as the drawer.
9. **Given** the Subtasks section of a drawer or full page, **When** a Member presses "+", types a
   title and presses Add (or Enter), **Then** the subtask appears in the list at once, the header's
   "{done}/{total}" updates, and the field stays open for the next one until Cancel or Escape.
10. **Given** a subtask row, **When** a Member ticks its checkbox, **Then** the subtask moves to the
    project's first done column (unticking moves it to the first to-do column), with feature 003's
    confirmation when it has open subtasks of its own; **When** they click its title, **Then** its
    full page opens.

---

### User Story 2 - Add a task from the top of a column (Priority: P1)

A Member clicks the "+" at the top of the In Progress column. A dialog opens with the project key
and "New task", a large title field, a description, and chips for status (already In Progress),
priority, assignees and due date. They type a title, set a priority, assign a teammate and press
"Create task". With "Create more" ticked the dialog stays open for the next one, with the title cleared and the
chips kept.

**Why this priority**: adding work is the other everyday action, and setting its properties at
once saves opening the task again straight after creating it.

**Independent Test**: from each column's "+", create a task with every property set; create
three tasks in a row with "Create more"; cancel with text typed; try to create one without a
title.

**Acceptance Scenarios**:

1. **Given** a board, **When** a Member presses a column's "+", **Then** the new-task dialog opens
   with the status set to that column and focus in the title field.
2. **Given** the dialog with a title and any of status, priority, assignees, due date and a
   description, **When** they press "Create task" (or Ctrl/Cmd+Enter), **Then** the task is created
   with all of them, appears at the top of its column at once, and the dialog closes.
3. **Given** "Create more" is ticked, **When** a task is created, **Then** the dialog stays open
   with the title and description cleared, keeps the status, priority, assignees and due date, and
   focus returns to the title.
4. **Given** an empty title, **When** they try to create the task, **Then** nothing is created and
   the dialog says a title is needed.
5. **Given** text typed in the dialog, **When** they press Cancel or Escape, **Then** they're asked
   whether to discard it; with nothing typed, the dialog just closes.
6. **Given** a Viewer or an archived project, **When** they look at the board, **Then** there are
   no "+" buttons.

---

### User Story 3 - Read the board at a glance (Priority: P2)

Each column is a tall, softly tinted panel with a header showing its status icon, name and how
many tasks it holds. Cards are quiet white tiles: the task number small on top, the title, then a
row of small chips for priority, subtask progress ("0/3"), comments and due date, and the
assignee's avatar (or a "?" when nobody is assigned) in the corner.

**Why this priority**: it makes busy boards scannable, but every fact on the card is already
there in feature 003; this story changes how it's arranged.

**Independent Test**: look at a board with tasks of every priority, with and without subtasks,
comments, due dates (one overdue) and assignees, in both themes and at phone width.

**Acceptance Scenarios**:

1. **Given** a board, **When** it loads, **Then** each column header shows the column's status
   icon, its name and the number of tasks in it, and the number stays right as tasks are added,
   moved, archived and paged in.
2. **Given** a card, **When** it's shown, **Then** it has, for a subtask, a small muted "↗
   {parent}" line ("{top} › … › {parent}" when deeper, the full chain on hover), then the task
   number, the title, chips for
   priority (when set), subtask progress (when it has subtasks), comment count (when above 0) and
   due date (when set, with "Overdue" as in feature 003), and one avatar for the assignee, a
   stack for several, or a "?" placeholder for none.
3. **Given** a card, **When** someone uses a screen reader, **Then** every chip and avatar has a
   name that says what it means (for example "High priority", "1 of 3 done", "2
   comments", "Unassigned").
4. **Given** a phone-width screen, **When** the board is shown, **Then** columns scroll sideways
   without widening the page, as in feature 003.

---

### User Story 4 - Find my way around (Priority: P2)

The sidebar is calmer and roomier: the workspace switcher on top, an "Overview" group (Home,
Members, Settings, Audit log) and a "Projects" group listing the workspace's projects, the
current one shown as a soft highlighted pill, with "Add project" at the end. Above each project's
views, a slim header shows where you are (workspace / project) and compact tabs for Board, List
and Activity, with Archive and Settings beside them.

**Why this priority**: it moves the project list into the sidebar, one click from anywhere, but
every destination is already reachable today.

**Independent Test**: from a task drawer, reach another project in one click; collapse and expand
both groups and reload; switch views from the tabs; check at phone width that the sidebar becomes
the drawer from feature 002.

**Acceptance Scenarios**:

1. **Given** a workspace, **When** someone looks at the sidebar, **Then** they see the Overview
   and Projects groups; Projects lists the workspace's live projects by name, the current project
   is highlighted, and Members and Admins also see "Add project".
2. **Given** either group, **When** someone collapses or expands it, **Then** it stays that way in
   this browser.
3. **Given** a project, **When** any of its views is open, **Then** the header shows the workspace
   and project as a breadcrumb, and tabs for Board, List and Activity (and Archive and Settings)
   with the current one marked.
4. **Given** a workspace with more projects than fit, **When** the sidebar is shown, **Then** the
   project list scrolls on its own and the account menu stays visible at the bottom.

---

### User Story 5 - One refined look across the app (Priority: P3)

Every screen uses the same icon set and typeface, quieter borders and backgrounds, and softer
corners, so the app reads as one calm product in both themes and with every accent.

**Why this priority**: it polishes what the stories above change, and extends it to the screens
they don't touch.

**Independent Test**: visit every screen in Light and Dark with two accents and check icons,
type, borders and contrast; run the automated accessibility check.

**Acceptance Scenarios**:

1. **Given** any screen, **When** it's shown, **Then** its icons come from the one icon set and
   its text from the one typeface (task numbers and code in the system monospace font), with no
   icon or font fetched from outside the deployment.
2. **Given** both themes and every accent, **When** any screen is checked, **Then** contrast meets
   feature 002's targets (WCAG 2.2 AA, 7:1 for body text and labels on accent buttons, 3:1 for
   control borders and focus rings).
3. **Given** a person who asks their system for reduced motion, **When** a drawer or dialog opens,
   **Then** it appears without sliding or fading.

---

### Edge Cases

- **A link to a task that doesn't exist or can't be seen:** the project view opens (if the project
  can be seen) with the "We couldn't find that…" message in place of the drawer, or the not-found
  page if the project can't be seen either, as today. Nothing hints that the task exists.
- **A link to an archived task, or a subtask not shown on the board:** the drawer opens over the
  view anyway; the task needn't be visible behind it.
- **The open task is archived by someone else:** the drawer shows feature 003's "{person}
  archived this task." and turns read-only; it doesn't close by itself.
- **The open task moves to another column** (by someone else, live): the drawer updates its status
  chip; the board moves the card behind it.
- **Opening another task from inside the drawer** (a parent in the path, a subtask): its full page
  opens; Back returns to the board with the drawer.
- **Ticking a subtask done in a template without a done column:** not possible with the starter
  template; if a project's template has no done-category column, the checkbox isn't offered.
- **Drafts:** a comment being written in the drawer, or text in the new-task dialog, is never
  carried over to another task (as fixed in feature 004).
- **Unsaved edits when the drawer closes:** a title or description being edited is saved on close,
  as today when focus leaves the field.
- **Very long titles** wrap in the card, the drawer and the dialog; nothing overflows the screen.
- **Phone width:** the drawer and the dialog take the whole screen, with the close button always
  in reach.
- **Keyboard:** the drawer and the dialog trap focus while open; the board's keyboard drag from
  feature 003 keeps working, and opening a card doesn't start a drag.

## Requirements *(mandatory)*

### Functional Requirements

**Task drawer and full page**

- **FR-001**: Opening a task from the board, the list or the project's Activity view MUST show it
  in a drawer from the right over that view, without leaving it. On wide screens the drawer
  covers about half the width; on phones, all of it.
- **FR-002**: The drawer MUST show, in order: a header with the task number, an Archive action
  (for those who may archive), an expand button, an actions menu with "Move to parent…", and a
  close button; a chip bar for status, priority, assignees and due date; for a subtask, "↗ Subtask
  of {parent}" and the chain of parent tasks; the title (the number stays in the header only; owner, 2026-11-28); the description;
  subtasks; and the Activity section from feature 004, with the comment box above the timeline.
- **FR-003**: Each chip MUST open its editor in one click (a list for status and priority, the
  people picker for assignees, a date picker with "Clear" for the due date) and save on choice,
  with feature 003's optimistic update and revert on failure.
- **FR-004**: The task open in the drawer MUST be part of the view's address, so the link can be
  copied and shared, the browser's Back button closes the drawer, and reloading reopens it. Such a
  link opens the board with the drawer, for everyone; opened from the list or the Activity view,
  it keeps that view.
- **FR-005**: Task links (`/workspace/{id}/t/{KEY-n}`, including every link made before this
  feature) MUST open the task's full page.
- **FR-006**: While the drawer is open, the view behind it MUST be dimmed and not usable, and
  focus MUST stay inside the drawer. Escape, the close button, a click outside the drawer and Back
  MUST close it and return focus to the element that opened it, when it's still on screen.
- **FR-007**: Everything the task page offers in features 003 and 004 MUST remain available in both
  the drawer and the full page: in-place title and description editing, subtasks, the ancestor
  path, move to parent, archive, completing a parent with open subtasks, read-only states, live
  updates, comments, mentions and the timeline.
- **FR-007a**: The full page MUST lay the task out like Kaneo's: the breadcrumb "{project} /
  {KEY-n}" with Archive in the header; a main column with "↗ Subtask of {parent}" (for subtasks),
  title, description, subtasks and Activity (the task number only in the breadcrumb, not again
  above the title; owner, 2026-11-28); and a "Properties" panel on the
  right with status, priority, assignees and due date, edited as the drawer's chips are. On phones
  the panel moves above the description.
- **FR-007b**: The Subtasks section MUST have a header "Subtasks" with "{done}/{total}" and, for
  Members and Admins on a live task, a "+" that opens an inline title field with "Add" and
  "Cancel". Adding keeps the field open for the next subtask; Escape or Cancel closes it.
- **FR-007c**: Each subtask row MUST show a done checkbox (for those who may edit), its status
  icon, its title as a link to its full page, and its assignees' avatars or "?". A subtask counts
  as ticked when its column's category is done or cancelled. Ticking moves the subtask to the
  project's first done column (the first cancelled column only when there is no done one),
  unticking to its first to-do-category column, with feature 003's confirmation for a parent with open subtasks; a failed change goes
  back with feature 003's message.

**New-task dialog**

- **FR-008**: Each column header MUST have a "+" button, for Members and Admins on a live project,
  that opens the new-task dialog with the status set to that column. The column's inline add
  field from feature 003 is replaced by it.
- **FR-009**: The dialog MUST have: the project key and "New task" as its heading, a title field,
  a description field (Markdown, as task descriptions), chips for status, priority, assignees and
  due date, a "Create more" checkbox, Cancel and "Create task". Ctrl/Cmd+Enter creates.
- **FR-010**: Creating MUST make one task with every value chosen and record it as feature 003
  records changes. The task appears at the top of its column at once.
- **FR-011**: With "Create more" ticked, the dialog MUST stay open after creating, with the title
  and description cleared and the status, priority, assignees and due date kept, and focus in the
  title. The choice of "Create more" is remembered in this
  browser.
- **FR-012**: A title is required (1–300 characters, as in feature 003); the dialog explains when
  it's missing or too long and keeps what was typed.
- **FR-013**: Leaving the dialog with typed text MUST ask before discarding it.

**Board**

- **FR-014**: Each column header MUST show the column's status icon (by status category), its
  name and the number of tasks in the column as the board shows it (top-level only unless the
  project shows subtasks on the board), kept current through adds, moves, archives and live
  updates.
- **FR-015**: Cards MUST show, for a subtask, a small muted "↗ {parent}" line ("{top} › … ›
  {parent}" when deeper, the full chain on hover and as its accessible text; constitution XII);
  then the task number, the title, chips for priority, subtask progress, comment count and due
  date when they have a value, and the assignees' avatars or a "?" placeholder, each with an
  accessible name.
- **FR-016a**: New projects MUST show subtasks on the board by default, as their own cards. The
  per-project setting from feature 003 stays, and existing projects keep their current value.
- **FR-016**: New tasks, from the dialog or a subtask added on a board that shows subtasks, MUST
  appear at the top of their column (replacing feature 003's bottom placement); a task moved to a
  column with "Move to…" or a status change keeps going to the end, as in feature 003. Dragging
  and keyboard moving keep working unchanged.

**Navigation**

- **FR-017**: The sidebar MUST have the workspace switcher at the top, an "Overview" group (Home,
  Members, Settings, Audit log), a "Projects" group listing the workspace's live projects by name
  with the current one highlighted and "Add project" for Members and Admins, the Admin entry for
  deployment admins, and the account menu at the bottom. Both groups collapse, remembered in this
  browser.
- **FR-018**: Every project view MUST have a header with the workspace and project as a breadcrumb
  and tabs for Board, List and Activity, plus Archive and Settings, each with an icon and its
  name, the current one marked.

**Visual system**

- **FR-019**: All icons MUST come from one icon set, and all text MUST use one UI typeface, except
  task numbers and code, which use the system monospace font (owner, 2026-11-28); icons and
  typeface are served by the deployment itself, with no requests to other sites.
- **FR-020**: Both themes and every accent MUST keep feature 002's contrast targets and focus
  rings; every flow MUST work by keyboard alone; motion MUST stop when the system asks for
  reduced motion.
- **FR-021**: No behaviour of features 001–004 changes other than what this list moves or
  replaces.

### Key Entities

No new data. The **open task** (which task the drawer shows) lives in the address; the sidebar
groups' collapsed state and the "Create more" choice live in the browser. New projects start with
"show subtasks on the board" on (FR-016a); the stored setting is unchanged.

## Performance and Query Budget *(constitution Principle X)*

Defined size: as in features 003 and 004.

- Opening a task's drawer from a card MUST show its title and properties within 0.3 seconds when
  the card is on screen (its data is already loaded) and within 1 second otherwise.
- Creating a task from the dialog MUST show it in its column within 0.1 seconds (optimistic) and
  save it within 1 second.
- Existing endpoints keep their budgets. Any count or field the column headers need MUST fit
  within the board's existing budget (3 per column page) or be added to an existing read without
  raising its budget.
- D1 query budgets for the endpoints this feature changes:

  | Request | Budget |
  |---|---|
  | Create a task or subtask (with every property set) | 4, as in feature 003 |
  | Load one page of a column (the first page with its count) | 3, as in feature 003 |
  | Create a project (subtasks shown on the board) | 3, as in feature 003 |

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| Add a task to a column | Members and Admins | The column's "+" button (accessible name) | "Add a task to {column}" |
| Column size | Everyone | Next to the column name (accessible name) | "{count} tasks" |
| New-task dialog | The person adding | Heading | "{key} › New task" |
| New-task title | The person adding | Placeholder and label | "Task title" |
| New-task description | The person adding | Placeholder | "Add a description…" |
| Keep the dialog open | The person adding | Checkbox | "Create more" |
| Create | The person adding | Primary button | "Create task" |
| Missing title | The person adding | Inline, under the title | "Give the task a title." |
| Title too long | The person adding | Inline, under the title | "Titles can be up to 300 characters." |
| Discarding a new task | The person leaving the dialog | Confirmation | "Discard this task? What you've typed will be lost." with "Discard" and "Keep editing" |
| Task created | The person adding, with "Create more" on | Status message | "{ref} created." |
| Nobody assigned | Everyone | Card placeholder and chip | "Unassigned" |
| Close the drawer | Everyone | Button (accessible name) | "Close task" |
| Open the full page | Everyone | Drawer button (accessible name) | "Open full page" |
| A subtask's parent | Everyone | Above the title in the drawer and full page | "Subtask of {task}" |
| Task properties | Everyone | Full page panel heading | "Properties" |
| Subtasks header | Everyone | Subtasks section | "Subtasks" with "{done}/{total}" |
| Add a subtask | Members and Admins | Subtasks "+" (accessible name) and the inline field's label | "Add a subtask" |
| Confirm a subtask | Members and Admins | Inline field buttons | "Add" and "Cancel" |
| Tick a subtask | Members and Admins | Checkbox (accessible name) | "Mark {task} done" / "Mark {task} not done" |
| Task actions | Members and Admins | Menu button in the drawer header | "Task actions" |
| Comment box | Members and Admins | Placeholder in the drawer | "Leave a comment…" |
| Sidebar groups | Everyone | Group headings | Overview (superseded by 016: Home and My tasks have no heading), "Projects" |
| Collapse a group | Everyone | Group toggle (accessible name) | "Collapse {group}" / "Expand {group}" |
| Add a project | Members and Admins | Sidebar entry | "Add project" |

Every other message keeps its feature 001–004 wording, including the not-found, archived, Viewer,
save-failed and Overdue sentences. All wording follows `GLOSSARY.md`; new term: **Task drawer**.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A Member can open a task from the board, change its status, priority, assignee and
  due date, and close it again in under 15 seconds, without the board reloading.
- **SC-002**: A Member can add three tasks to a column, each with a priority and an assignee, in
  under 60 seconds using "Create more".
- **SC-003**: Every task link from before this feature still opens its task, and a copied drawer
  link opens the same task for any teammate who can see it.
- **SC-004**: A task's drawer shows its title and properties within 0.3 seconds when opened from
  a card on screen, and within 1 second from a link.
- **SC-005**: Every flow in this feature can be completed by keyboard alone, and every screen
  passes the automated WCAG 2.2 AA check in both themes, as in feature 002.
- **SC-006**: Loading any screen makes no request to a site other than the deployment itself.
- **SC-007**: Side by side with the owner's Kaneo screenshots, the board, the new-task dialog, the
  drawer and the sidebar have the same layout and controls in the same places (owner's review).

## Assumptions

- **Builds on features 002–004:** the shell, the board, the list, the Activity view, the task
  page's contents and the timeline exist; this feature rearranges and restyles them.
- **No schema changes.** Additive API changes, all within existing budgets (plan research R6, R7
  and R13, amended 2026-11-28): creating a task accepts its properties in the same write, a
  column's first page returns its task count, and new projects start with subtasks shown on the
  board.
- **Kaneo is a reference, not a copy:** the layout and interactions match the screenshots; colours,
  wording and accessibility follow this product's own rules (PRODUCT.md, feature 002).
- **Archive stays the only way to remove a task;** the drawer's header offers Archive where
  Kaneo's offers Delete.
- **Mobile:** below the sidebar breakpoint from feature 002, the drawer and dialog are full-screen.
- **Browsers and accessibility** as in feature 002: current Chromium, Firefox and Safari, 320 px
  and up, WCAG 2.2 AA.
