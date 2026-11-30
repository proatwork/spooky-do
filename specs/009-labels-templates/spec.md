# Feature Specification: Labels and Workflow Templates

**Feature Branch**: `009-labels-templates`

**Created**: 2026-11-30

**Status**: Draft

**Input**: User description: "Labels and workflow templates (roadmap row 009): task labels, plus workflow templates that set a project's columns (constitution XVI). Labels; company and workspace templates; detaching and locking; removing columns with task re-mapping. Builds on 003 (projects, tasks, the starter template) and 005 (the board)."

## Clarifications

### Decisions made by the owner (2026-11-29)

- **Scope** (roadmap row 009): labels; company and workspace templates; detaching and locking;
  removing columns with task re-mapping.
- **Built autonomously:** Claude decides product questions with sensible defaults and records them
  here; the owner reviews afterwards.
- **Branch:** `009-labels-templates`, stacked on `007-email`. 008 (attachments) is skipped for now.

### Decisions made while specifying (2026-11-30)

- **Labels belong to a workspace.** Every project in the workspace shares one set of labels, so a
  "Bug" label means the same thing everywhere and 010's `label:` search can find it across
  projects. Names are unique in the workspace, ignoring case.
- **Members create labels as they work.** Typing a new name in a task's label picker offers
  "Create label {name}". Members and Admins can also rename and recolour labels. Only workspace
  Admins delete labels, because deleting removes them from every task.
- **Label colours and column colours come from one preset palette:** neutral plus 002's eight
  accent presets (graphite, blue, indigo, violet, rose, orange, green, teal), already checked for
  contrast in both themes. There's no free colour picker (PRODUCT.md), and red stays reserved for
  warnings, as in 002.
- **History keeps the name a label or column had.** Timelines still read "added Bug" after the
  label is renamed or deleted, and "moved from Review to Done" after Review is removed. Removed
  columns are kept out of sight for this, not deleted.
- **Label changes don't notify anyone.** 006's notification types stay as they are. Labels appear
  in the timeline, in the activity feed and live on open boards.
- **The starter template becomes an ordinary company template** and the first company default.
  Deployment admins can rename and edit it; it can't be deleted while it's the company default or
  in use.
- **Workspaces fall back to the company default.** A workspace whose admins haven't picked a
  default uses the company default, which keeps today's workspaces on the starter template.
- **A new template starts as a copy** of an existing one the person can see (the workspace default
  preselected). There's no blank template: a template always has at least one column.
- **Workspace admins see company templates but don't edit them.** They can use one as their
  default, or copy it into a workspace template and change that.
- **Template edits apply at once to every linked project**, as XVI requires. The editor says how
  many projects use the template before anything is saved.
- **Changing a column's category re-counts its tasks.** When a column moves into or out of done or
  cancelled, its tasks and their parents' progress are updated, with a confirmation that names how
  many tasks in how many projects are affected.
- **Removing a column asks where its tasks go**, offering the template's other columns. The
  removed column shows "Moving tasks to {column}…" and takes no new tasks until the move finishes,
  then disappears. Moved tasks go to the end of the target column in their existing order.
- **Changing a project's workflow is a workspace Admin action.** Choosing another template,
  detaching, editing detached columns and re-linking move many tasks at once, so they sit beside
  archiving (003). Members still pick the template when creating a project.
- **Switching templates uses the same column mapping as re-linking.** Each current column maps to
  a column of the new template. The default is the same name, then the same category, then the
  first column.
- **Detaching is allowed unless the workspace locks it.** Detaching is on by default. When a
  workspace admin turns it off, no project can detach. Projects that are already detached stay
  detached and can still be re-linked.
- **Deleting a template** is allowed only when no project uses it and it isn't a default. Otherwise
  the app says which projects use it.
- **Limits:** 200 labels per workspace and 20 per task; 20 columns per template; 50 workspace
  templates per workspace and 50 company templates. Label names are 1–40 characters, template
  names 1–80 and column names 1–40, as in 003.
- **Column icons come from a preset set**, defaulting to the category's icon. XVI gives every
  column an icon; 003 didn't store one.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Label tasks (Priority: P1)

Ana tags tasks as "Bug", "Design" or "Blocked by vendor" so she and her team can tell at a glance
what kind of work each card is. She adds labels from the task, creates new ones as she types, and
sees them on cards and list rows.

**Why this priority**: labels are the most-asked-for missing piece. 010's label search depends on
them.

**Independent Test**: as a Member, add, create and remove labels on a task. Check that they show on
the card, the list row and the timeline, and live for someone else watching the board.

**Acceptance Scenarios**:

1. **Given** a task, **When** Ana opens its label picker and chooses "Bug", **Then** the task shows
   "Bug" in its colour on the detail, its board card and its list row, for her at once and for
   others on the board within seconds.
2. **Given** the picker, **When** Ana types "Vendor" and no label has that name, **Then** she can
   choose "Create label Vendor". The label is created with a colour she can change and added to the
   task.
3. **Given** a label named "bug" exists, **When** Ana types "Bug", **Then** the picker offers the
   existing label, not a new one.
4. **Given** a task with labels, **When** Ana removes one, **Then** it disappears everywhere and the
   timeline says "Ana removed the label Bug".
5. **Given** labels added or removed, **When** anyone reads the task's timeline or the project
   activity, **Then** each change appears with who made it and the label's name at the time.
6. **Given** a Viewer, **When** they open a task, **Then** they see its labels but no way to change
   them.
7. **Given** a task with 20 labels, **When** Ana tries to add another, **Then** she's told a task
   can have up to 20 labels.
8. **Given** a subtask, **Then** it has its own labels, independent of its parent (XII).

---

### User Story 2 - Manage the workspace's labels (Priority: P2)

Raj, a workspace Admin, tidies the workspace's labels: he renames "bugs" to "Bug", picks colours
and deletes a label nobody uses any more.

**Why this priority**: labels are usable without it; tidying matters once there are many.

**Independent Test**: as an Admin, rename, recolour and delete labels in workspace settings, then
check the tasks that had them.

**Acceptance Scenarios**:

1. **Given** workspace settings → Labels, **When** Raj opens it, **Then** he sees every label with
   its colour and how many tasks use it, sorted by name.
2. **Given** a label, **When** Raj renames or recolours it, **Then** every task shows the new name
   or colour. Old timeline entries keep the name they had.
3. **Given** a label on 37 tasks, **When** Raj deletes it, **Then** he's asked to confirm with
   "Delete the label Bug? It's removed from 37 tasks." Once confirmed, it's gone from every task.
4. **Given** a Member, **Then** they can create, rename and recolour labels but don't see Delete.
5. **Given** a name already used in the workspace (in any letter case), **When** someone renames a
   label to it, **Then** they're told the name is taken.

---

### User Story 3 - Shape the columns of a workflow (Priority: P1)

Raj wants his workspace's projects to use Backlog, To Do, In Progress, Review and Done. He creates
a workspace template, edits its columns, makes it the workspace default, and later edits it. Every
project using it changes with it.

**Why this priority**: XVI's core. Teams can't fit their process into To Do, In Progress and Done.

**Independent Test**: as a workspace Admin, create a template from the starter, add, rename,
recolour, reorder and re-categorise columns, make it the default, create a project and check its
board. Then edit the template and check that every linked project's board follows.

**Acceptance Scenarios**:

1. **Given** workspace settings → Workflows, **When** Raj chooses "New template", **Then** he picks
   one to start from (the workspace default preselected), names it, and gets an editable copy.
2. **Given** the template editor, **When** Raj adds a column, **Then** he sets its name, category,
   colour and icon. The icon defaults to the category's icon.
3. **Given** columns, **When** Raj reorders them by dragging or with the keyboard, **Then** every
   linked project shows the new order.
4. **Given** a template used by 4 projects, **When** Raj renames "Review" to "In review", **Then**
   all 4 boards show the new name within seconds, including for people with the board open.
5. **Given** a column with 120 tasks across 3 projects, **When** Raj changes its category from
   "In progress" to "Done", **Then** he's told "120 tasks in 3 projects will count as done" before
   saving. Afterwards their parents' progress and open-task counts reflect the change.
6. **Given** the template, **When** Raj makes it the workspace default, **Then** new projects
   preselect it.
7. **Given** a template with one column, **Then** that column can't be removed.
8. **Given** a Member, **When** they open Workflows, **Then** they see the templates read-only.

---

### User Story 4 - Remove a column and move its tasks (Priority: P1)

The team stops using "Review". Raj removes the column; the app asks where its tasks should go, says
how many tasks in how many projects that is, and moves them.

**Why this priority**: without it, a column can never go away. XVI requires the question.

**Independent Test**: remove a column that holds tasks in several projects, choose a target, and
check every task ends up in the target column with history intact.

**Acceptance Scenarios**:

1. **Given** a column with tasks, **When** Raj removes it, **Then** he chooses a target among the
   template's other columns. The confirmation says "Move 45 tasks in 3 projects to Done and remove
   Review?"
2. **Given** confirmed, **When** the move runs, **Then** the column shows "Moving tasks to Done…",
   takes no new tasks, and disappears once every task has moved.
3. **Given** the move finishes, **Then** each task sits at the end of the target column in its
   previous order. If the target's category differs, statuses and progress follow it.
4. **Given** a moved task, **When** someone reads its timeline, **Then** earlier entries still say
   "moved from To Do to Review", and a new entry says the column was removed and the task moved to
   Done.
5. **Given** an empty column, **When** Raj removes it, **Then** he's asked to confirm without
   choosing a target.
6. **Given** people dragging tasks while the move runs, **Then** no task is lost or left in the
   removed column.

---

### User Story 5 - Company templates and the company default (Priority: P2)

Mira, a deployment admin, sets a company-wide workflow that every workspace starts from, and keeps
a second one for support teams.

**Why this priority**: useful at company scale. Workspaces can work with their own templates
without it.

**Independent Test**: as a deployment admin, create and edit company templates in Admin, change the
company default, and check which template a new project in a workspace with no default of its own
preselects.

**Acceptance Scenarios**:

1. **Given** Admin → Workflows, **When** Mira opens it, **Then** she sees the company templates
   (Starter first, marked as default) and can create, edit and delete them with the same editor as
   workspaces.
2. **Given** a second company template, **When** Mira makes it the company default, **Then**
   workspaces without their own default preselect it for new projects. Workspaces with their own
   default keep it.
3. **Given** a company template, **When** a workspace Admin opens Workflows, **Then** they see it
   marked "Company" and read-only, with "Copy to this workspace" and "Make default".
4. **Given** a company template used by projects in several workspaces, **When** Mira edits it,
   **Then** every linked project in every workspace follows. The editor says how many projects in
   how many workspaces use it.
5. **Given** a template in use or set as a default, **When** someone tries to delete it, **Then**
   they're told why not and which projects or workspaces use it.

---

### User Story 6 - Choose a template for a new project (Priority: P2)

Bo creates a support project and picks the Support workflow instead of the workspace default.

**Why this priority**: small, but the step that puts templates into use.

**Independent Test**: create projects with the default and with another template, and check their
columns.

**Acceptance Scenarios**:

1. **Given** the new project form, **Then** it shows a Workflow choice with the workspace default
   preselected, listing this workspace's templates and the company templates, each with a preview
   of its columns.
2. **Given** Bo picks "Support", **When** he creates the project, **Then** its board has Support's
   columns and it stays linked to Support.
3. **Given** project settings, **Then** everyone sees which template the project uses.

---

### User Story 7 - Give a project its own columns, or switch templates (Priority: P3)

The design team's project needs a "Client feedback" column the rest of the workspace doesn't use.
Raj detaches the project, edits its own columns, and months later links it back to the workspace
template, mapping each column.

**Why this priority**: an escape hatch. Most projects stay linked.

**Independent Test**: detach a project, edit its columns, check that other projects are
unaffected, then re-link with a mapping and check every task's column. Then lock detaching and
check it's unavailable.

**Acceptance Scenarios**:

1. **Given** project settings → Workflow, **When** Raj chooses "Use its own columns", **Then** the
   project gets its own copy of its current columns, tasks keep their columns, and other projects
   on the template are unchanged.
2. **Given** a detached project, **When** Raj edits its columns, **Then** he uses the same editor as
   templates, including removing a column and moving its tasks.
3. **Given** a detached project, **When** Raj links it to a template, **Then** he maps each of the
   project's columns to one of the template's columns. Defaults are the same name, then the same
   category, then the first column. The confirmation shows how many tasks move to each column.
4. **Given** a linked project, **When** Raj switches it to another template, **Then** he maps the
   columns the same way, and the project then follows the new template.
5. **Given** the workspace turned off "Projects can have their own columns", **Then** "Use its own
   columns" is unavailable and says why. Detached projects stay detached and can still be linked.
6. **Given** a Member, **Then** they see the project's workflow but not these actions.

---

### Edge Cases

- **Two people edit one template at once:** each change is saved as made, such as one column
  renamed or one column moved. When the latest save would overwrite a newer one, the editor says
  the template changed and reloads it.
- **A task is dragged into a column while that column is being removed:** the drop is refused with
  "This column is being removed." The task stays where it was.
- **A template change while a column removal is running:** removing another column of the same
  template waits until the first finishes ("Another change to this workflow is still running").
- **Category change crossing done:** parents' progress (003 FR-017) and the open-task counts are
  updated, including ancestors several levels up.
- **A project on an archived workspace** can't change workflow. Templates of an archived workspace
  are read-only.
- **An archived project** stays linked. Template edits apply to it too, so restoring it shows the
  current columns.
- **A removed column in history** keeps its name in timelines, the activity feed, notifications and
  digests.
- **A deleted label in history** shows the name it had.
- **Label names with odd spacing or letter case:** leading and trailing spaces are trimmed. "bug"
  and "Bug" are the same name; the stored name keeps the case it was given.
- **The 20-column and 20-label limits** are reached: the add action explains the limit.
- **A company template used in workspaces a deployment admin isn't a member of:** the usage count
  still includes them, without listing private project names.
- **Re-linking where two columns map to one:** tasks from both go to the target column, appended in
  their previous order.
- **Changing workspace default to a template that's later deleted:** impossible; a default can't be
  deleted.
- **Live boards:** people with a board open see column changes (added, renamed, reordered,
  recoloured, removed) without reloading. A task they were dragging into a removed column returns to
  where it was.

## Requirements *(mandatory)*

### Functional Requirements

**Labels**

- **FR-001**: Each workspace MUST have its own set of labels, each with a name (1–40 characters,
  unique in the workspace ignoring case) and a colour from the preset palette.
- **FR-002**: Members and Admins MUST be able to add and remove labels on any task of an active
  project, and create a label from the task's label picker by typing a new name.
- **FR-003**: Members and Admins MUST be able to rename and recolour labels; only workspace Admins
  (and deployment admins) MUST be able to delete them. Deleting MUST confirm with the number of
  tasks it's removed from.
- **FR-004**: A task's labels MUST show on the task detail, its board card and its list row,
  sorted by name, and update live for others viewing them.
- **FR-005**: Adding and removing a label MUST be recorded in the task's history with who did it
  and the label's name at the time, and appear in the timeline and project activity.
- **FR-006**: A workspace MUST allow up to 200 labels, and a task up to 20.
- **FR-007**: Workspace settings MUST list the workspace's labels with their colour and how many
  live tasks use each.
- **FR-008**: Viewers and people in archived workspaces MUST see labels but not change them.

**Templates and columns**

- **FR-009**: Deployment admins MUST be able to create, edit and delete company templates in
  Admin, and choose the company default. Workspace Admins MUST be able to create, edit and delete
  workspace templates and choose the workspace default from the workspace's and the company's
  templates.
- **FR-010**: A new template MUST start as a copy of a template the person can see.
- **FR-011**: The template editor MUST let people add, rename, recolour, change the icon and
  category of, reorder, and remove columns. A template MUST keep 1 to 20 columns. Reordering MUST
  work by drag and by keyboard.
- **FR-012**: Every change to a template MUST apply to every linked project, including archived
  ones, and reach open boards live. The editor MUST say how many projects (and, for company
  templates, workspaces) use the template.
- **FR-013**: Changing a column's category so that it starts or stops counting as done MUST first
  confirm how many tasks in how many projects are affected. Afterwards each task's status and
  every ancestor's progress MUST match the new category.
- **FR-014**: Removing a column that holds tasks MUST ask for a target column in the same template
  and confirm how many tasks in how many projects will move. The tasks MUST then move in bounded
  batches. Until the move finishes, the column MUST show that it's being removed and refuse new
  tasks.
- **FR-015**: Moved tasks MUST be appended to the target column in their previous order, take its
  category, and get a history entry naming both columns.
- **FR-016**: A template MUST NOT be deletable while any project uses it or it's a default; the
  refusal MUST say which projects or workspaces use it.
- **FR-017**: A workspace with no default of its own MUST use the company default. The starter
  template MUST become a company template and the company default.
- **FR-018**: Template changes MUST be recorded in the audit log with who made them and what
  changed; changes to a project's workflow MUST emit `project.workflow_changed` (XVI).
  `workflow.updated` is reserved in 011's event catalog: it's delivered once template changes
  reach the outbox, not faked from these audit entries (011 research R13).

**Projects and workflows**

- **FR-019**: Creating a project MUST let the creator choose any template visible in the
  workspace, with the workspace default preselected.
- **FR-020**: Workspace Admins MUST be able to switch a project to another template with a
  column-by-column mapping, detach it to its own copy of its columns, edit a detached project's
  columns with the template editor, and link a detached project to a template with a mapping.
- **FR-021**: The mapping MUST default each column to the target column of the same name, then the
  same category, then the first column, and MUST confirm how many tasks move to each column.
- **FR-022**: Workspace Admins MUST be able to turn "Projects can have their own columns" on or off
  (default on). While off, projects MUST NOT detach; detached projects stay detached and can be
  linked.
- **FR-023**: A removed column's name MUST keep showing in history: timelines, the activity feed,
  notifications and digests.

**Access and data**

- **FR-024**: Labels and workspace templates MUST be visible only to the workspace's members (and
  deployment admins), as in 001's workspace isolation. Company templates MUST be visible to every
  signed-in person, without revealing other workspaces' project names.
- **FR-025**: Every write MUST be available through the API with the same rules as the app (III).

### Key Entities

- **Label**: belongs to one workspace. Name, colour, who created it.
- **Task label**: links a task and a label (join table, VIII), with who added it and when.
- **Workflow template** (003): gains company or workspace scope, and an owning project for a
  detached project's own columns.
- **Column** (003): gains an icon, and a removed state that keeps it for history, with where its
  tasks went.
- **Workspace settings** (001): gain the default template and "Projects can have their own
  columns".
- **Deployment settings** (001): gain the company default template.
- **Workflow change**: a background re-mapping (column removed, category changed, project switched
  or re-linked), with its progress.

## Performance and Query Budget *(constitution Principle X)*

Defined size: as in feature 003 (10,000 tasks per project, 100 projects per workspace, 200
workspaces), plus 200 labels per workspace, 20 labels per task, and one company template used by
every project in the deployment (20,000 projects; the starter's case).

- Opening a board or list MUST stay within 003's budgets with labels shown, with no query per task.
- Adding or removing a label MUST show at once (0.1 seconds) and be saved within 1 second.
- A template edit that doesn't move tasks (rename, recolour, reorder, add a column) MUST be saved
  within 1 second, whatever the number of linked projects.
- Re-mapping (removing a column, changing a category across done, switching or re-linking) MUST run
  in bounded background batches. At the defined size, moving 10,000 tasks MUST finish within 5
  minutes and MUST NOT slow requests.
- Database queries per request (session lookup included):

| Request | Budget |
|---|---|
| List a workspace's labels (with use counts) | 3 |
| Create, rename, recolour or delete a label | 4 |
| Add or remove a label on a task | 5 |
| List templates visible in a workspace (with columns) | 3 |
| Read one template with usage counts | 3 |
| Change a template or one of its columns | 5 |
| Start a re-mapping (remove column, category change, switch, re-link, detach) | 6 |
| Create a project with a chosen template | 4 (003: 3) |
| Board and list pages | 003's budgets, unchanged |

The session and access checks take 2 of each budget (feature 001).

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| Label picker | Members, Admins | Task detail | Placeholder "Find or create a label"; option "Create label {name}" |
| Label added / removed | Everyone on the task | Timeline, activity | "{person} added the label {label}" / "{person} removed the label {label}" |
| Label limit (task) | The person | Inline | "A task can have up to 20 labels." |
| Label limit (workspace) | The person | Inline | "This workspace has 200 labels, the most it can have. An admin can delete unused ones." |
| Name taken | The person | Inline | "There's already a label called {name}." |
| Delete label | Workspace Admin | Confirmation | "Delete the label {label}? It's removed from {count} tasks. This can't be undone." |
| No labels yet | Everyone | Settings → Labels | "No labels yet. Add them from any task, or create one here." |
| Workflows page | Workspace Admins | Settings → Workflows | "Templates set the columns of the projects that use them. Changes apply to every project linked to a template." |
| Template usage | Admins | Template editor | "Used by {count} projects" (company: "Used by {count} projects in {workspaces} workspaces") |
| Company template | Workspace Admins | Workflows | Badge "Company"; "Only deployment admins can change this template. Copy it to change your own version." |
| Default template | Admins | Workflows | Badge "Default"; action "Make default" |
| Category crossing done | Admins | Confirmation | "{count} tasks in {projects} projects will count as done." / "{count} tasks in {projects} projects will count as not done." |
| Remove column | Admins | Confirmation | "Move {count} tasks in {projects} projects to {target} and remove {column}?" (empty: "Remove {column}?") |
| Column being removed | Everyone on the board | Column header | "Moving tasks to {target}…" |
| Drop refused | The person | Toast | "This column is being removed." |
| Change still running | Admins | Inline | "Another change to this workflow is still running. Try again when it finishes." |
| Last column | Admins | Inline | "A workflow needs at least one column." |
| Column limit | Admins | Inline | "A workflow can have up to 20 columns." |
| Can't delete template | Admins | Inline | "{template} can't be deleted while {count} projects use it or it's a default." with the list |
| Template changed elsewhere | Admins | Inline | "Someone else changed this workflow. It's been reloaded with their changes." |
| Column removed (history) | Everyone on the task | Timeline | "{person} removed the column {column}; this task moved to {target}" |
| Workflow choice | Members, Admins | New project form | "Workflow" with the default marked "(default)" and a preview of its columns |
| Project workflow | Everyone | Project settings | "Uses the {template} workflow." or "Has its own columns." |
| Detach | Workspace Admins | Project settings | "Use its own columns": "This project gets its own copy of the {template} columns. Changes to {template} won't apply to it any more." |
| Detaching locked | Workspace Admins | Project settings | "This workspace doesn't let projects have their own columns. A workspace admin can change that in Settings → Workflows." |
| Link or switch | Workspace Admins | Mapping dialog | "Choose where tasks in each column go." with "{count} tasks" per row |
| Lock setting | Workspace Admins | Settings → Workflows | "Projects can have their own columns" with hint "When off, projects must use one of the workspace's or company's templates." |
| Couldn't save | The person | Toast | "We couldn't save that. Check your connection and try again." |

All other wording follows `GLOSSARY.md`. New terms: Label, Workflow (template), Company template,
Workspace template, Detached project.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A Member labels a task, including creating a new label, in under 5 seconds and 3
  interactions.
- **SC-002**: A workspace Admin goes from opening Workflows to a new default template with 5
  columns in under 3 minutes.
- **SC-003**: After removing a column, switching or re-linking a project, no task is left in a
  removed column or a column outside its project's workflow, and every parent's progress matches
  its subtasks (verified by automated checks at the defined size).
- **SC-004**: Template changes reach every open board of a linked project within 5 seconds.
- **SC-005**: Every history entry made before a rename, removal or deletion still shows the name it
  showed before.
- **SC-006**: No request reveals a workspace's labels, templates or project names to someone
  outside it (automated tests across every new endpoint).
- **SC-007**: Every new screen can be used by keyboard alone, including reordering columns, and
  passes the automated WCAG 2.2 AA check in both themes.

## Assumptions

- **Builds on 003:** projects, tasks, columns, status categories, progress counts and the starter
  template; on 004 for timelines and activity; on 005 for the board and its live updates; on 001
  for roles, settings and the audit log.
- **Filtering and searching by label** is 010's (search). This feature only shows labels.
- **Label descriptions, label groups and exclusive labels** are later improvements.
- **No notifications for labels or workflow changes**, as decided above.
- **Plugins and webhooks** receive `label.attached`, `label.detached`, `workflow.updated` and
  `project.workflow_changed` once 011 and 012 deliver events. This feature records them.
- **Custom fields, task relations and automations on status change** are out of scope.
- **Moving projects between workspaces** is out of scope, so labels never cross workspaces.
