# UI contract: feature 003

Builds on 002's [ui-contract.md](../../002-ui-foundation/contracts/ui-contract.md): every screen
uses its tokens and shared components, inside the shell. These names and routes are what tests and
later features rely on.

## Routes

| Route | Page | `h1` |
|---|---|---|
| `/workspace/{id}` | Workspace home: the project list, or the empty state | the workspace name (as in 002) |
| `/workspace/{id}/projects/archived` | Archived projects | "Archived projects" |
| `/workspace/{id}/p/{KEY}` | The project, in the view last used in this browser | the project name |
| `/workspace/{id}/p/{KEY}/board` and `/list` | Board or list, explicitly | the project name |
| `/workspace/{id}/p/{KEY}/archive` | The project's archive | the project name |
| `/workspace/{id}/p/{KEY}/settings` | Project settings | the project name |
| `/workspace/{id}/t/{KEY-n}` | Task detail as a page, opened from cards, list rows and links | the task title |

Every task link survives the sign-in redirect (FR-010) through 001's `next` parameter.

## Landmarks and accessible names

| Element | Role and name |
|---|---|
| Sidebar project list | links named by project name, inside 002's `navigation` "Main", under the workspace's pages |
| Board | `region` "Board"; each column a `list` named by the column name, each card a `listitem` |
| Card | a link named "{KEY-n} {title}" that opens the task; status, assignees, priority, due date and path as text |
| Card actions | button "Task actions" → menu: "Move to…", "Move to parent…", "Archive" |
| Keyboard move | on a focused card, Space picks it up; arrows move it; Space drops; Escape cancels. Each step is announced. |
| List | `region` "Tasks" of nested lists; each parent has an "Expand {KEY-n}" / "Collapse {KEY-n}" button with `aria-expanded` (simpler and honest than a `treegrid`, whose grid keyboard model it wouldn't implement) |
| View switch | links "Board" and "List" in the project header, the current one marked |
| Task detail | `dialog` (side panel) or `main` content named by the task title; the breadcrumb is a `navigation` "Task path" |
| Field editors | each labelled: "Title", "Description", "Status", "Assignees", "Priority", "Due date", "Parent" |
| Progress | text "{done} of {total} done" |
| Overdue | text "Overdue" next to the date |

The task detail's `navigation` "Task path" is the only extra `nav`; it's inside the task detail, not the
page frame, so 002's "one `navigation` Main" rule for the frame still holds.

## Components added to `apps/web/src/components/ui/`

- `InlineText` and `InlineMarkdown`: view mode, click or Enter to edit, saves on blur or Enter,
  Escape cancels, reverts with the error on failure
- `PeoplePicker`: multi-select of workspace members with avatars (Base UI `Combobox`, multiple)
- `DatePicker`: a native `input type="date"` styled with 002's controls
- `PriorityIcon` and `PriorityPicker`
- `Breadcrumb`
- `Progress` (the "{done} of {total} done" text with a small bar)
