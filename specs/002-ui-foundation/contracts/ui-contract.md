# UI Contract: feature 002

What tests, later features and plugins can rely on from the shell and the appearance system.
Later features build their screens inside this shell and MUST use these tokens and components
rather than raw colours.

## Document attributes

| Attribute on `<html>` | Values | Set by |
|---|---|---|
| `data-theme` | `light`, `dark` (Auto already resolved) | the inline boot script, then the appearance store |
| `data-accent` | `blue`, `indigo`, `violet`, `rose`, `orange`, `green`, `teal`, `graphite` | the same |
| `data-app-name` | the deployment's `APP_NAME` | the Worker (`HTMLRewriter`) |
| `style.colorScheme` | `light`, `dark` | the same as `data-theme` |

## Colour tokens (CSS custom properties, exposed as Tailwind colours)

| Token | Use |
|---|---|
| `surface` | page background |
| `surface-raised` | sidebar, menus, dialogs, inputs (the second neutral layer) |
| `ink` | body text (7:1 or more on both surfaces) |
| `muted` | secondary text (4.5:1 or more, aiming for 7:1) |
| `line` | dividers and quiet borders |
| `line-strong` | control borders (inputs, secondary buttons, cards), 3:1 or more on both surfaces |
| `accent` | primary actions, current selection, links |
| `accent-ink` | text and icons on `accent` (7:1 or more) |
| `accent-soft` | the tint behind a selected row or the current nav item |
| `focus` | the focus ring (3:1 or more against both surfaces) |
| `danger`, `danger-ink` | destructive actions and error text. Never an accent. |
| `notice` | informational banners |
| `hover`, `pressed` | neutral hover and pressed tints (derived from `surface-raised` and `ink`) |
| `accent-hover`, `danger-hover` | hover fills that move away from their label, so contrast only rises |
| `backdrop` | the scrim behind dialogs and the drawer |

A swatch can show any preset in the current theme with `data-accent="<preset>"` on itself
(for example `<span data-accent="teal" class="bg-accent">`).

Raw Tailwind palette classes (`bg-white`, `text-gray-500`, `bg-blue-600` and so on) are not
allowed in `apps/web/src`; a unit test enforces this.

## Shell landmarks and accessible names (kept stable for tests)

| Element | Role and name |
|---|---|
| Skip link | link "Skip to content", the first focusable element |
| Sidebar | `navigation` "Main", the only `nav` on a page |
| Workspace switcher | button "{shown workspace} Switch workspace" (visible text first, WCAG 2.5.3), which opens a filterable list (combobox) |
| Workspace pages | links "Home", "Members", "Settings", "Audit log". The current one has `aria-current="page"`. |
| Admin entry | link "Admin" (deployment admins only) |
| Admin view | link "Back to {workspace}" or "Back to your workspaces", then links "Workspaces", "Users", "Sign-in methods", "Company domains", "Audit log" |
| Account menu | button "{person's name} Account menu" → menu items "Profile", radio group "Theme" (Light / Dark / Auto (match this device)), "Sign out" |
| Drawer (narrow screens) | button "Open menu" → dialog containing the same `navigation`, and button "Close menu" |
| Main content | `main` with `id="content"` |

## Components later features reuse (`apps/web/src/components/ui/`)

- `Button`, with variants `primary`, `secondary`, `danger` and `ghost` and a `pending` state
- `Field` and `Input`
- `Select`
- `Dialog`, `ConfirmDialog` and `Drawer`
- `Menu`, including radio items
- `RadioCards`, used by the accent swatches
- `SegmentedControl`, used by the theme choice
- `SettingsSection`, with the title and description on the left and the controls on the right
- `PageHeader`, the one `h1` plus an optional primary action
- `Skeleton`
- `EmptyState`
- `ErrorState`, which shows the error sentence and "Try again"
- `FileButton`
- the icons in `components/icons.tsx`
