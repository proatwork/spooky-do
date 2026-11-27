# Feature Specification: Projects and Tasks

**Feature Branch**: `003-projects-tasks`

**Created**: 2026-11-27

**Status**: Draft

**Input**: User description: "Projects and tasks inside a workspace. Workspace members create projects, each with a name and a short key (like ENG) used to number its tasks (ENG-42). A project's columns come from a workflow template: the product ships one editable starter template (To Do, In Progress, Done), every column has a status category (backlog, todo, in progress, done, cancelled), new projects are created from the workspace's default template and stay linked to it. Inside a project people see a board (columns, drag and drop between and within columns, ordering by fractional rank) and a list view (a collapsible tree of tasks and subtasks). A task has a title, a description, a status (its column), any number of assignees from the workspace's members, a priority (none, low, medium, high, urgent), an optional due date and a parent. Subtasks are full tasks nested up to 5 levels deep (constitution XII): same project as their parent, no cycles, a clickable breadcrumb of ancestors on the task detail, the short ancestor chain on cards and rows, progress counting all descendants, a per-project setting for whether subtasks show as their own cards on the board, and a confirmation when completing a parent with open subtasks. Tasks open in a detail view where every field can be edited in place and subtasks can be added at any level; a task can be moved to another parent. Tasks and projects can be archived and restored (soft delete; archiving a parent archives its whole subtree after showing how many are affected). Viewers see everything but change nothing; archived workspaces are read-only. The workspace home lists the workspace's projects, replacing today's empty state. Every change is attributed to the person who made it. Out of scope for this feature: labels, comments, search and the mod+K palette, managing workflow templates in the UI, custom fields, task relations, activity feed, notifications, time tracking, calendar and backlog views, and MCP tools."

## Clarifications

### Decisions made while specifying (2026-11-27)

The owner asked for these to be decided rather than asked. `/speckit-clarify` can revisit them.

- **Live updates are in scope.** Changes other people make to a project's tasks appear on open
  boards, lists and task details without a reload (constitution X). They're the lowest-priority
  story, so the rest ships without them if needed.
- **Who can do what with projects:** Members and Admins create projects and edit their name,
  description and board setting. Only workspace Admins (and deployment admins) archive and
  restore projects. Viewers only read.
- **A project's key is fixed once it's created**, so every task number and link stays valid.
  Renaming the project doesn't change its key.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Track work on a board (Priority: P1)

Bo opens the HR workspace and creates a project called "Onboarding" with the key ONB. The project
opens on a board with three columns: To Do, In Progress and Done. He adds "Prepare laptop" and
"Write welcome email" to To Do, drags "Prepare laptop" to In Progress, and reorders To Do so the
email comes first. Each task gets a number, ONB-1 and ONB-2, that never changes.

**Why this priority**: projects and tasks on a board are the core of a project-management tool.
Without them, nothing else in this feature has anything to act on.

**Independent Test**: as a Member, create a project, add tasks to its columns, move and reorder
them, reload, and see the same board in the same order.

**Acceptance Scenarios**:

1. **Given** Bo is a Member of HR, **When** he creates a project with the name "Onboarding" and
   the key ONB, **Then** it opens on a board whose columns come from the workspace's default
   workflow template (To Do, In Progress, Done for a new deployment).
2. **Given** a project's board, **When** Bo adds a task in a column by typing a title and pressing
   Enter, **Then** the task appears at the bottom of that column numbered with the project key and
   the next number (ONB-1, ONB-2, …), and the input stays ready for the next title.
3. **Given** a task on the board, **When** Bo drags it to another column or to another position in
   the same column, **Then** it stays where he dropped it, including after a reload and for
   everyone else who opens the board.
4. **Given** Bo uses only the keyboard, **When** he focuses a card, **Then** he can move it to
   another column or up and down within its column without a mouse.
5. **Given** a project with a key already used in the workspace, **When** someone tries to create
   another project with that key, **Then** it's refused with a message that names the project
   already using it.
6. **Given** Ana is a Viewer of HR, **When** she opens the Onboarding board, **Then** she sees every
   column and task, and no control that would change them.

---

### User Story 2 - Work on a task (Priority: P1)

Bo opens ONB-1 from the board. The task opens in a detail view at its own link. He writes a
description, assigns himself and Ana, sets the priority to High and the due date to next Friday,
and moves it to In Progress from the status field. Every change saves as he makes it. He copies
the link and sends it to Ana, who opens the same task after signing in.

**Why this priority**: a board of titles isn't enough to work from. People need a task's details,
who's on it and when it's due.

**Independent Test**: open a task, change every field in place, reload, and see the saved values;
open the task's link in a signed-out browser, sign in, and land on the task.

**Acceptance Scenarios**:

1. **Given** a task, **When** Bo opens it, **Then** its detail view shows the number, title,
   description, status, assignees, priority, due date, parent and subtasks, and the address
   includes the task number.
2. **Given** the detail view, **When** Bo edits any field, **Then** the change saves without a
   Save button, and the board, list and card show it at once.
3. **Given** the assignee field, **When** Bo adds people, **Then** he can pick any number of the
   workspace's members, and each assignee shows by avatar and name.
4. **Given** a task link such as `/…/ONB-1`, **When** someone who can see the workspace opens it,
   signed out or in, **Then** they land on that task after signing in. People who can't see the
   workspace get the same "not found" answer as for a task that doesn't exist.
5. **Given** a save fails, **Then** the field returns to its previous value and says it couldn't
   save. Nothing is retried silently.
6. **Given** a task card or list row, **Then** it shows the number, title, assignees' avatars,
   priority and due date, and an overdue date is marked as overdue in text, not by colour alone.

---

### User Story 3 - Break work into subtasks (Priority: P2)

"Prepare laptop" is bigger than it looks. In its detail view Bo adds subtasks: "Order hardware"
and "Install software". Under "Install software" he adds "Install VPN". Each subtask is a full
task with its own number, status and assignees. The parent shows "1 of 3 done" as subtasks
progress, and opening "Install VPN" shows the path ONB-1 › ONB-4 › ONB-5 at the top.

**Why this priority**: nested work is central to the product (constitution XII), but a board with
plain tasks is useful on its own first.

**Independent Test**: build a five-level chain of subtasks, open the deepest one and follow the
breadcrumb back to the top, move a subtree under another task, and see progress update.

**Acceptance Scenarios**:

1. **Given** a task's detail view, **When** Bo adds a subtask, **Then** it becomes a full task in
   the same project, numbered like any other task, with the parent as its parent.
2. **Given** a chain of tasks 5 levels deep, **When** someone tries to add a subtask to the
   deepest one, **Then** it's refused with a message that says where the limit was reached.
3. **Given** a subtask, **When** Bo opens it, **Then** a breadcrumb shows every ancestor from the
   top-level task down, each one a link.
4. **Given** a subtask on a card or list row, **Then** the short path (`Top › … › Parent`)
   shows, and the full path shows on hover and on keyboard focus.
5. **Given** a parent with subtasks at any depth, **Then** its progress counts every descendant
   (for example "1 of 3 done"), where done means a column in the done or cancelled category.
6. **Given** a task, **When** Bo chooses "Move to parent…" and picks another task in the same
   project, or "No parent", **Then** the task and its whole subtree move. Moving a task under one
   of its own descendants, or so that the subtree would go deeper than 5 levels, is refused with a
   message that says why.
7. **Given** a parent with open subtasks, **When** Bo moves the parent to a done column, **Then**
   he's asked first, with the number of open subtasks. If he confirms, only the parent moves;
   subtasks never change by themselves.
8. **Given** the list view, **Then** tasks show as a tree that can be collapsed and expanded at
   every level, and the expanded state survives moving between the board and the list.
9. **Given** the project's setting "Show subtasks on the board" is off (the default), **Then** the
   board shows only top-level tasks, each with its subtask progress. **When** an Admin or Member
   turns it on, **Then** subtasks also appear as their own cards, with their short path.

---

### User Story 4 - Find projects and tasks (Priority: P2)

Ana opens the Engineering workspace. Instead of "Nothing here yet", the workspace home lists its
projects with how many open tasks each has. She opens one, switches from the board to the list
view to see everything as a tree, and sorts by due date.

**Why this priority**: as soon as a workspace has a few projects, people need to see them and get
to their tasks. It depends on User Story 1 existing.

**Independent Test**: in a workspace with several projects, reach every project from the
workspace home and every task from its board or list.

**Acceptance Scenarios**:

1. **Given** a workspace with projects, **When** someone opens its home, **Then** it lists the
   active projects with their name, key and number of open tasks, and the sidebar lists them too,
   under the workspace's pages.
2. **Given** a workspace without projects, **Then** the home says there are no projects yet and,
   for Members and Admins, offers to create the first one.
3. **Given** a project, **Then** the person can switch between the board and the list, and the
   project remembers, in this browser, the last view they used.
4. **Given** the list view, **When** the person sorts by number, title, status, priority or due
   date, **Then** siblings are sorted within their parent and the tree stays intact.
5. **Given** a project the person last viewed, **When** they come back to the workspace, **Then**
   the sidebar marks that project's current page as current, as for the workspace's other pages.

---

### User Story 5 - Archive and restore (Priority: P3)

Bo archived "Write welcome email" by mistake. He opens the project's archive, finds it and
restores it. Later, the workspace admin archives the whole Onboarding project once the hire has
started; it leaves the project list but can be restored with all its tasks.

**Why this priority**: mistakes and finished work have to be cleaned up safely, but it isn't needed
on day one of using a project.

**Independent Test**: archive a parent task, check its subtasks are archived too, restore it and
see the whole subtree return; archive and restore a project.

**Acceptance Scenarios**:

1. **Given** a task with subtasks, **When** a Member archives it, **Then** they're first told how
   many subtasks will be archived with it, and after confirming the whole subtree disappears from
   the board and list.
2. **Given** archived tasks, **When** someone opens the project's archive, **Then** they're listed
   with who archived them and when, and a Member can restore any of them. Restoring a task restores
   the subtree that was archived with it.
3. **Given** a subtask whose parent is archived, **Then** it can't be restored on its own; the
   archive says to restore the parent.
4. **Given** a workspace Admin, **When** they archive a project, **Then** they're told how many
   tasks it holds, and after confirming it leaves the project list. Its tasks stay readable from
   the workspace's archived projects but can't be changed until it's restored.
5. **Given** a Member who isn't an Admin, **Then** they don't see the option to archive or restore
   a project.
6. **Given** an archived workspace (feature 001), **Then** all its projects and tasks are
   read-only.

---

### User Story 6 - See teammates' changes as they happen (Priority: P3)

Bo and Ana both have the Onboarding board open. Ana moves ONB-2 to Done; Bo sees it move within a
few seconds without reloading. Bo has ONB-1 open when Ana archives it; his screen tells him so.

**Why this priority**: it keeps a shared board trustworthy, but every other story works without it
by reloading.

**Independent Test**: in two browsers, change tasks in one and watch the board, list and open
task detail update in the other.

**Acceptance Scenarios**:

1. **Given** two people with the same project open, **When** one creates, edits, moves, archives
   or restores a task, **Then** the other's board, list and any open detail of that task show the
   change within 5 seconds, without a reload.
2. **Given** someone made a change, **Then** their own screen isn't updated a second time by it.
3. **Given** Bo has a task open, **When** someone else archives it, **Then** he's told who archived
   it, and the detail view becomes read-only.
4. **Given** Bo is editing a field, **When** someone else changes the same field, **Then** his
   unsaved typing isn't overwritten; when he saves, his value wins, as the latest change.

---

### Edge Cases

- **Duplicate or malformed keys:** keys are 2 to 6 characters, capital letters and digits, starting
  with a letter, and unique within the workspace (archived projects included, so numbers never
  collide).
- **Numbers are never reused:** archiving or restoring a task never changes its number, and a new
  task never takes the number of an archived one.
- **Long titles and names:** task titles up to 300 characters wrap on cards and rows, and project
  names up to 80 characters are shortened with an ellipsis in the sidebar, with the full text
  available on hover and to screen readers.
- **Assignee leaves the workspace:** a person removed from the workspace (feature 001) stays shown
  on tasks they were assigned to, marked as no longer in the workspace, until someone removes
  them; they can't be newly assigned.
- **Moving a task between columns while someone else moves it:** the latest move wins and both
  boards end up showing the same order.
- **Completing a parent from the board** by dragging it to a done column asks the same question as
  from the detail view.
- **Archiving a column's tasks via template changes** is out of scope; columns can't be removed
  in this feature (template management is out of scope).
- **Empty columns** show their name and a way to add a task, for Members and Admins.
- **A Viewer opens a task link** and sees the task read-only.
- **A deployment admin who isn't a member** of a workspace sees and acts as a workspace Admin, as
  in feature 001.
- **A task's link after its project is archived** still opens the task, read-only, with a notice
  that the project is archived.
- **Big projects:** a project with 10,000 tasks still opens its board and list quickly (Success
  Criteria); columns load more tasks as the person scrolls instead of all at once.
- **Due dates** are calendar dates without a time; "overdue" means the date is before today in the
  person's time zone.

## Requirements *(mandatory)*

### Functional Requirements

**Projects**

- **FR-001**: Workspace Members and Admins MUST be able to create a project with a name (1 to 80
  characters), an optional description and a key that is unique within the workspace.
- **FR-002**: A project's key MUST be 2 to 6 characters, capital letters and digits, starting with
  a letter, and MUST NOT change after creation. Renaming a project MUST NOT change its key.
- **FR-003**: A new project MUST take its columns from the workspace's default workflow template
  and stay linked to it. Every deployment MUST start with one starter template (To Do, In
  Progress, Done, in the todo, in progress and done categories), which is every workspace's
  default until template management exists.
- **FR-004**: Members and Admins MUST be able to edit a project's name, description and the "Show
  subtasks on the board" setting.
- **FR-005**: Only workspace Admins (and deployment admins) MUST be able to archive and restore a
  project. An archived project leaves the workspace's project list, its tasks become read-only,
  and it is listed under the workspace's archived projects.
- **FR-006**: The workspace home MUST list the active projects with name, key and number of open
  tasks, and the sidebar MUST list them under the workspace's pages, the open one marked as
  current.

**Tasks**

- **FR-007**: Members and Admins MUST be able to create a task in any column of an active project
  with only a title (1 to 300 characters). The task MUST get the project's key and the next
  number, which never changes and is never reused.
- **FR-008**: A task MUST have a title, a description (formatted text, up to 50,000 characters),
  a status (exactly one of the project's columns), any number of assignees chosen from the
  workspace's members, a priority (None, Low, Medium, High or Urgent; None by default), an
  optional due date and an optional parent.
- **FR-009**: Every field of a task MUST be editable in place in its detail view, saved as it's
  changed, without a Save button. A failed save MUST return the field to its previous value and
  say so.
- **FR-010**: Every task MUST have a stable link containing its number that opens its detail view,
  survives the sign-in redirect, and answers "not found" to anyone who can't see the workspace.
- **FR-011**: Moving a task between columns or within a column MUST keep the order everyone sees,
  and changing one task's position MUST NOT require renumbering or rewriting other tasks.
- **FR-012**: Cards and list rows MUST show the task number, title, assignees, priority, due date
  and, for subtasks, the short ancestor path. Overdue dates MUST be marked in text, not by colour
  alone.

**Subtasks (constitution XII)**

- **FR-013**: A subtask MUST be a full task with every field a task has, in the same project as
  its parent.
- **FR-014**: Hierarchy MUST be at most 5 levels (a top-level task plus 4 levels of subtasks).
  Anything that would go deeper MUST be refused with a message that names where the limit was hit.
- **FR-015**: A task MUST NOT be placed under itself or one of its descendants; the attempt MUST be
  refused with a message that says why.
- **FR-016**: The task detail MUST show a breadcrumb of every ancestor, each a link. Cards, list
  rows and the archive MUST show the short path (`Top › … › Parent`), with the full path on hover
  and keyboard focus.
- **FR-017**: A task's progress MUST count all its descendants, where a descendant is done when its
  column is in the done or cancelled category.
- **FR-018**: Subtasks MUST be addable from the parent's detail view at any level, and a task MUST
  be movable to another parent in the same project, or to no parent, with "Move to parent…" in the
  detail view and by dragging in the list view. The whole subtree moves with it.
- **FR-019**: Moving a parent with open descendants to a done-category column MUST ask first,
  stating how many are open. Subtasks MUST never change status automatically.
- **FR-020**: The list view MUST show the tasks as a tree, collapsible at every level.
- **FR-021**: Each project MUST have a "Show subtasks on the board" setting, off by default. When
  off, the board shows top-level tasks only, each with its progress; when on, subtasks also appear
  as their own cards.

**Views**

- **FR-022**: Each project MUST offer a board and a list view, remember in the browser the last
  one each person used, and in the list view allow sorting by number, title, status, priority and due date, with
  siblings sorted within their parent.
- **FR-023**: Columns MUST load their tasks in pages as the person scrolls, so a project with
  10,000 tasks stays responsive.
- **FR-024**: Everything on the board and list MUST be usable by keyboard, including moving a card
  between columns and within a column, and dragging MUST have a non-drag alternative.

**Archive and restore**

- **FR-025**: Members and Admins MUST be able to archive a task. Archiving a task with subtasks
  MUST first state how many subtasks will be archived with it, then archive the whole subtree.
- **FR-026**: Each project MUST have an archive listing archived tasks with who archived them and
  when. Restoring a task MUST restore the subtree archived with it. A task whose parent is archived
  MUST NOT be restorable on its own.
- **FR-027**: Archiving MUST NOT delete anything; archived tasks and projects keep their numbers
  and data.

**Permissions and attribution**

- **FR-028**: Viewers MUST be able to see every project and task in the workspace and MUST NOT see
  or use any control that changes them. The server MUST refuse such changes from Viewers too.
- **FR-029**: Projects and tasks in an archived workspace or an archived project MUST be
  read-only for everyone.
- **FR-030**: Every change to a project or task MUST record who made it, when, and through what
  (the app or the API), and MUST be available to the plugin and live-update mechanisms later
  features build on (constitution IV, VIII).
- **FR-031**: People outside a workspace MUST NOT be able to see or change its projects and tasks,
  through any screen or request, except deployment admins as in feature 001.

**Live updates**

- **FR-032**: Changes to a project's tasks MUST appear on other people's open board, list and task
  detail of that project within 5 seconds, without a reload, and MUST NOT be echoed back to the
  person who made them.
- **FR-033**: When a task someone has open is archived by someone else, their detail view MUST say
  who archived it and become read-only.

### Key Entities

- **Project**: belongs to one workspace. Name, optional description, a key that never changes,
  the next task number, the linked workflow template, the "Show subtasks on the board" setting,
  whether it's archived and by whom.
- **Workflow template**: an ordered list of columns. This feature ships one starter template per
  deployment, used by every workspace.
- **Column**: belongs to one template. Name and status category (backlog, todo, in progress,
  done, cancelled).
- **Task**: belongs to one project. Number, title, description, column, position within the
  column, priority, optional due date, optional parent, who created it, whether it's archived (and
  by whom, when, and which archive action took it).
- **Task assignee**: links a task to a workspace member; a task can have many.
- **Change record**: who changed which project or task, when, through what, and what changed. It's
  the basis for live updates now and for plugins, webhooks and the activity feed later.
- **View preference**: per person and project, in this browser: the last view used (board or
  list) and which tree rows are collapsed.

## Performance and Query Budget *(constitution Principle X)*

Defined size: 10,000 tasks per project, 100 projects per workspace, 200 workspaces, 50 people
looking at the same project.

- Opening a board or list of a 10,000-task project MUST show its first tasks within 1 second.
- Creating, editing or moving a task MUST be visible to the person who did it within 0.1 seconds
  and saved within 1 second.
- Fetching a task's ancestor chain and fetching its subtree MUST each be a single query
  (constitution XII).
- Database queries per request (session lookup included):

| Request | Budget |
|---|---|
| List a workspace's projects (with open-task counts) | 3 |
| Create a project | 3 |
| Open a project (columns and settings) | 3 |
| Edit a project | 4 |
| Archive or restore a project | 4 |
| Load one page of a column, of top-level tasks, or of a task's children | 3 |
| List a project's archive | 3 |
| Open a task (with ancestors, assignees and subtask progress) | 4 |
| Create a task or subtask | 4 |
| Edit a task field or its assignees | 4 |
| Move a task (column or position) | 4 |
| Move a task to another parent | 5 |
| Archive or restore a task with its subtree | 5 |
| Open a project's live connection | 3 |

The session and workspace-access checks take 2 of each budget (feature 001). Writes read once
before their atomic write, for rank neighbours or the values the change record needs (plan
research R2; amended 2026-11-27 from tighter first estimates).

Every write MUST include its change record in the same atomic write (constitution IV).

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| No projects yet | Members and Admins | Workspace home empty state | "No projects yet." and "Create the first project to start tracking work." with a "Create project" button |
| No projects yet | Viewers | Workspace home empty state | "No projects yet." |
| Invalid key | The person creating a project | Inline, under the key field | "Use 2 to 6 capital letters or digits, starting with a letter." |
| Key already used | The person creating a project | Inline, under the key field | "{key} is already used by {project} in this workspace." |
| Key can't change | The person editing a project | Hint under the key | "The key can't change, so task numbers and links keep working." |
| Empty column | Members and Admins | In the column | "No tasks here." with an "Add task" button |
| Too deep | The person adding or moving a subtask | Inline message | "Subtasks can go 5 levels deep. {task} is already at level 5." |
| Cycle | The person moving a task | Inline message | "A task can't go under one of its own subtasks." |
| Completing a parent with open subtasks | The person moving it | Confirmation | "{task} still has {count} open subtasks. Move it to {column} anyway? The subtasks stay as they are." |
| Archiving a task with subtasks | The person archiving | Confirmation | "Archive {task} and its {count} subtasks? You can restore them from the project's archive." |
| Archiving a task | The person archiving | Confirmation | "Archive {task}? You can restore it from the project's archive." |
| Restoring a subtask whose parent is archived | The person restoring | Inline, in the archive | "Restore {parent} first; this task was archived with it." |
| Archiving a project | Workspace Admin | Confirmation | "Archive {project}? Its {count} tasks become read-only and it leaves the project list. You can restore it later." |
| Archived project | Anyone opening it or its tasks | Banner | "This project is archived, so it's read-only. A workspace admin can restore it." |
| Task archived while open | The person viewing it | Live notice in the detail view | "{person} archived this task." |
| A change couldn't be saved | The person who made it | Inline, next to the field | "We couldn't save that change, so it's back to how it was. Try again." |
| Viewer | Viewers | Note on the board and task detail | "You're a Viewer here, so you can see tasks but not change them." |
| Overdue | Everyone | On the card, row and detail | "Overdue" next to the date |
| Assignee no longer in the workspace | Everyone | Next to the person's name | "No longer in this workspace" |
| Subtask progress | Everyone | On the parent's card, row and detail | "{done} of {total} done" |

All other wording follows `GLOSSARY.md`. New terms: Project, Project key, Task, Task number,
Subtask, Column, Status category, Workflow template, Priority, Assignee, Archive (of a project or
task).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new Member can create a project and their first three tasks in under 2 minutes
  without help.
- **SC-002**: In a project with 10,000 tasks, the board and the list show their first tasks within
  1 second, and scrolling a column to its end never freezes the page.
- **SC-003**: A task's own changes (edit, move, create) appear on the person's screen within 0.1
  seconds of the action, and on everyone else's open view within 5 seconds.
- **SC-004**: 100% of attempts to break the hierarchy rules (deeper than 5 levels, cycles,
  another project) are refused with a message saying why, through the screens and the API alike.
- **SC-005**: Every task is reachable from its link, and every project from the workspace home in
  at most 2 clicks or taps.
- **SC-006**: No request lets anyone see or change a project or task in a workspace they can't
  see, and no Viewer change succeeds (verified by automated tests across every endpoint).
- **SC-007**: Every flow in this feature can be completed by keyboard alone, and every screen
  passes the automated WCAG 2.2 AA check in both themes, as in feature 002.
- **SC-008**: After any sequence of moves by several people, everyone's board shows the same order
  after their live update arrives.

## Assumptions

- **Workflow templates:** this feature ships the starter template only. Creating, editing and
  choosing templates, detaching projects and removing columns belong to a later feature
  (constitution XVI). Because columns can't be removed yet, no task ever needs re-mapping here.
- **Template per workspace:** until template management exists, every workspace uses the
  deployment's starter template as its default.
- **Description format:** formatted text with headings, lists, links and code, as most tools
  offer. Pasted images arrive with comments in a later feature.
- **Due dates** are dates, not times. Start dates, estimates and recurring tasks are out of scope.
- **Priority** has a fixed set of five values; it isn't configurable.
- **The API comes first:** every action is available through the API (constitution III), so the
  MCP tools in a later feature can cover it.
- **Activity feed and notifications** come later, but every change is already recorded with its
  author (FR-030), so they can be built without a gap in history.
- **Deletion:** nothing is permanently deleted in this feature. Purging archived items is a later,
  admin-only decision.
- **Out of scope:** labels, comments, search and the `mod+K` palette, "My tasks", managing
  workflow templates, custom fields, task relations (blocks, related), the activity feed,
  notifications, time tracking, calendar and backlog views, public sharing, "Copy as Markdown",
  "Copy branch name", and MCP tools.
- **Builds on 002:** screens use the 002 shell, tokens and shared components, and the sidebar
  gains the project list.
