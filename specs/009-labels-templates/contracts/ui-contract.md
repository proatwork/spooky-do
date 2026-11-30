# UI Contract: feature 009

All wording comes from the spec's Communication table through the catalogue. Components reuse 002's
primitives: Menu, combobox, Dialog, SettingsSection, Switch and SegmentedControl.

## Labels on tasks

- **Task detail → properties:** a "Labels" row after Assignees.
  - It shows chips (name on a soft preset tint, `data-accent`) and an "Add label" button that opens
    the label picker.
  - The label picker is a combobox popover with the placeholder "Find or create a label". It lists
    the workspace's labels by name, with a check on the ones the task has. Choosing a label toggles
    it. When the typed text matches no label (by `labelNameKey`), the last option is
    "Create label {name}".
  - Each chip has a remove button labelled "Remove label {name}".
  - Viewers see the chips only.
- **Board card and list row:** up to 3 chips after the title meta, then "+{n}" with a tooltip that
  lists the rest. The names are visible, not colour only.
- **Timeline:** "{person} added the label {label}" and "{person} removed the label {label}".

## Workspace → Labels (`/workspace/$id/labels`, all members)

- Sidebar entry "Labels", after Members.
- A table with Name (chip), Tasks (count) and Actions.
  - Members and Admins get "Rename" inline (text field, Enter saves, Escape cancels) and a colour
    menu with the preset swatches named "Blue", "Teal" and so on.
  - Admins also get "Delete", which opens a confirmation dialog.
- A "New label" button at the top (Members and Admins), plus the empty state.

## Workspace → Workflows (`/workspace/$id/workflows`, all members)

- Sidebar entry "Workflows", after Labels.
- **Intro line**, then the settings section (Admins only):
  - Default workflow: a select of every visible template, plus
    "Company default ({name})".
  - The switch "Projects can have their own columns", with its hint.
- **The template list** is shown as cards:
  - the name;
  - the badges "Default" and/or "Company";
  - "Used by {count} projects";
  - a strip of the template's columns, each with its icon and name.
- **Actions:**
  - Admins: "New template" (dialog: Name, "Start from" select) and "Make default". A card opens
    its editor.
  - Company templates: "Copy to this workspace" for Admins. Their editor is read-only, with the
    company notice.

## Template editor (`/workspace/$id/workflows/$templateId`, `/admin/workflows/$templateId`)

- **Heading:** the template's name, with "Rename" and the usage line. Admins and deployment admins
  also get "Delete template", which opens a dialog. When deleting is refused, the dialog lists the
  projects.
- **Columns** are an ordered list. Each row has:
  - a drag handle, labelled "Reorder {column}" (dnd-kit sortable, keyboard: Space to lift, the
    arrows to move, Space to drop, with announcements);
  - an icon menu;
  - the name field (saved on blur and on Enter);
  - a category select (Backlog, To do, In progress, Done, Cancelled);
  - a colour menu;
  - a "More" menu with "Move up", "Move down" and "Remove column".
- **Below the list:** "Add column" (disabled at 20, with the limit text).
- **Confirmations:**
  - **Category crossing done:** an alert dialog with the count sentence, then "Change category" or
    "Cancel".
  - **Remove column:** a dialog with the sentence and a "Move its tasks to" select of the other live
    columns (only when the column has tasks), then "Remove column" or "Cancel".
- **A column being removed** shows "Moving tasks to {target}…" in the list, with its controls
  disabled.
- **Conflict:** on `TEMPLATE_CHANGED`, the editor replaces its state with `details.template` and
  shows the reload notice in a polite status region.
- **Read-only** for Members and for company templates seen from a workspace. Inputs are rendered as
  text, without disabled controls.

## Admin → Workflows (`/admin/workflows`, deployment admins)

- Admin nav entry "Workflows", after "Workspaces".
- The company templates as cards, using the same component as the workspace list. "Make company
  default" and "New template" use the same dialog.

## New project form (003)

- A "Workflow" select after Key. It lists the workspace's templates, then the company templates, and
  marks the default "(default)". Below it is a preview strip of the chosen template's columns.

## Project settings → Workflow (003's settings page)

- **Everyone sees** the line "Uses the {template} workflow." (linking to the template) or
  "Has its own columns."
- **Workspace Admins** get the actions:
  - **Linked:**
    - "Switch workflow…" opens the mapping dialog.
    - "Use its own columns" opens a confirmation. When locked, it's disabled and the lock text is
      shown next to it.
  - **Detached:**
    - The template editor for the project's columns, inline.
    - "Link to a workflow…" opens the mapping dialog.
- **Mapping dialog:**
  - Choose a template, then one row per current column: "{column} ({count} tasks) → [select of
    the target's columns]", prefilled with the default mapping.
  - "Switch" / "Link" confirm. The project's board then shows the moving columns until they
    finish.

## Board (005)

- Column headers show the column's icon and its colour tint. Both come from presets, beside the
  name.
- **A moving column** is rendered just before its target:
  - It has a muted header with "Moving tasks to {target}…", and no add-task button.
  - Its cards can be dragged out of it.
  - Drops into it are refused with the toast.
- **On `WORKFLOW_CHANGED`,** the board refetches. A drag in progress into a column that
  disappeared returns to where it started.
