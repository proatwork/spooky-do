# UI contract: feature 005

Replaces parts of 002's, 003's and 004's UI contracts. Names here are what tests and later
features rely on.

## Routes

| Route | Shows |
|---|---|
| `/workspace/{id}/p/{KEY}/board?task={KEY-n}` | The board with the task's drawer open |
| `/workspace/{id}/p/{KEY}/list?task={KEY-n}` | The list with the drawer open |
| `/workspace/{id}/p/{KEY}/activity?task={KEY-n}` | The project's activity with the drawer open |
| `/workspace/{id}/t/{KEY-n}` | The task's full page (research R14); every link made before this feature |

On project views the project's name stays the page's `h1`; on the full page the task's title is
the `h1`, as in 003.

### Links to a task (research R4)

| From | To |
|---|---|
| Board card, list row, Activity entry | `?task={KEY-n}` on the current view (push) |
| Subtask title, ancestor path, "Subtask of {parent}", the drawer's "Open full page" | `/workspace/{id}/t/{KEY-n}` (push; Back returns to the drawer) |
| Anything else (comment references, notifications, typed links) | `/workspace/{id}/t/{KEY-n}` |

A `?task=` that doesn't resolve shows "We couldn't find that…" as a `status` notice on the view in
place of the drawer, and the URL drops `task`; a bad `/t/` ref shows 003's not-found page.

## Sidebar

| Element | Role and name |
|---|---|
| Groups | `button` "Collapse Overview" / "Expand Overview" (with `aria-expanded`) over a `list` of links: "Home", "Members", "Settings", "Audit log" |
| Projects | `button` "Collapse Projects" / "Expand Projects" over a `list` of project links by name; the current one (also on its tasks' full pages) has `aria-current="page"`; "Add project" for Members and Admins |
| Admin, account | As in 002 |

## Project header

| Element | Role and name |
|---|---|
| Breadcrumb | `navigation` "Breadcrumb" with the workspace and the project |
| Views | `navigation` "Views" with links "Board", "List", "Activity", "Archive", "Settings"; the current one has `aria-current="page"` |

## Board

| Element | Role and name |
|---|---|
| Column | `list` named by the column (as in 003), under a header with the status icon, the name and the count, whose accessible text is "{count} tasks" |
| Add | `button` "Add a task to {column}" in the column header (Members and Admins, live project) |
| Card | a link to `?task=` named by its number and title (as in 003), plus chips with accessible names: "{priority} priority", "{done} of {total} done", "{count} comments", the due date (with "Overdue"), and the assignees' names or "Unassigned" |
| Parent line | subtask cards only, above the number: "↗ {parent}" or "{top} › … › {parent}"; its accessible text is the full chain, shown in full on hover and focus (research R16) |

## New-task dialog

| Element | Role and name |
|---|---|
| Dialog | `dialog` named "{KEY} › New task" |
| Title | `textbox` "Task title" (focused on open) |
| Description | `textbox` "Description", placeholder "Add a description…" |
| Chips | `button`s "Status: {column}", "Priority: {priority}", "Assignees: {names or Unassigned}", "Due date: {date or No due date}", each opening a menu or popover |
| Create more | `checkbox` "Create more" |
| Actions | `button` "Cancel", `button` "Create task" (Ctrl/Cmd+Enter) |
| Discard | `alertdialog` "Discard this task? What you've typed will be lost." with "Discard" and "Keep editing" |

## Task drawer

| Element | Role and name |
|---|---|
| Drawer | `dialog` named by the task's title, modal |
| Header | the task number; `button` "Archive" (Members and Admins); `link` "Open full page"; `button` "Task actions" (menu with "Move to parent…"); `button` "Close task" |
| Chips | the same four chip buttons as the dialog, live-saving |
| Parent | for subtasks, "↗ Subtask of {parent}" with the parent as a link to its full page |
| Path | `navigation` "Task path" (003), each ancestor a link to its full page |
| Title | `heading` level 2 with the title, edited in place with "Edit Title" (003) |
| Description | as in 003 |
| Subtasks | see "Subtasks section" below |
| Activity | 004's Activity `region`, with the composer above the timeline; textarea "Add a comment", placeholder "Leave a comment…" |

## Task full page

| Element | Role and name |
|---|---|
| Breadcrumb | `navigation` "Breadcrumb": the project (link to its board) / the task number |
| Header actions | `button` "Archive" and `button` "Task actions", as in the drawer |
| Main column | "↗ Subtask of {parent}", the path, `heading` level 1 with the title (the number is in the breadcrumb only), then description, subtasks and Activity, as in the drawer |
| Properties | `region` "Properties" with labelled `button`s "Status: {column}", "Priority: {priority}", "Assignees: {names or Unassigned}", "Due date: {date or No due date}"; right of the main column on wide screens, between the title and the description on phones (DOM order) |

## Subtasks section (drawer and full page)

| Element | Role and name |
|---|---|
| Header | `heading` "Subtasks" with "{done}/{total}" (all descendants) |
| Add | `button` "Add a subtask" (those who may edit, live task, below the depth limit) |
| Field | `textbox` "Add a subtask" with `button` "Add" and `button` "Cancel"; stays open after adding; Escape closes |
| Row | `checkbox` "Mark {task} done" / "Mark {task} not done" (those who may edit, when the template has a target column); the status icon (decorative, the status as text for screen readers); the title as a `link` to its full page; avatars or "Unassigned" |

## Components added or changed

- **`components/tasks/TaskDrawer.tsx`**, **`TaskProperties.tsx`** (chips and panel),
  **`NewTaskDialog.tsx`**, **`ColumnHeader.tsx`**.
- **`components/shell/Sidebar.tsx`** and **`WorkspaceNav.tsx`** (changed: groups, projects),
  **`components/projects/ProjectHeader.tsx`** (new).
- **`components/icons.tsx`** re-exports lucide icons under the existing names (research R1).
- **`TaskDetail.tsx`** stays the one task body, used by the drawer and the full page;
  **`Subtasks.tsx`** becomes the Kaneo section; the `t/$ref` route becomes the full page.
