# UI Contract: Routes, Menus and Switch Targets

The product's user-facing addresses are its public UI contract. The HTTP API does not change.

## Page addresses (FR-015, FR-017)

| Page | Address | Who | Old address (removed, no redirect) |
|---|---|---|---|
| Settings (bare) | `/settings` → `/settings/account` | signed in | n/a |
| Account | `/settings/account` | signed in | `/profile` |
| Workspace settings (bare) | `/settings/workspace/{id}` → first page for role | members of `{id}` | n/a |
| General | `/settings/workspace/{id}/general` | workspace Admins | `/workspace/{id}/settings` |
| Members | `/settings/workspace/{id}/members` | members | `/workspace/{id}/members` |
| Labels | `/settings/workspace/{id}/labels` | members | `/workspace/{id}/labels` |
| Workflows | `/settings/workspace/{id}/workflows` | members | `/workspace/{id}/workflows` |
| Workflow | `/settings/workspace/{id}/workflows/{templateId}` | members | `/workspace/{id}/workflows/{templateId}` |
| Plugins | `/settings/workspace/{id}/plugins` | members | `/workspace/{id}/plugins` |
| Audit log | `/settings/workspace/{id}/audit` | workspace Admins | `/workspace/{id}/audit` |
| Deployment (bare) | `/settings/deployment` → `/settings/deployment/workspaces` | deployment admins | `/admin` |
| Deployment pages | `/settings/deployment/{workspaces\|workflows\|users\|sign-in\|email\|files\|backups\|domains\|audit}` | deployment admins | `/admin/{same}` |
| Company workflow | `/settings/deployment/workflows/{templateId}` | deployment admins | `/admin/workflows/{templateId}` |

Unchanged: `/`, `/workspace/{id}` (Home), `/workspace/{id}/my-tasks`,
`/workspace/{id}/projects/archived`, `/workspace/{id}/p/{key}/…`, `/workspace/{id}/t/{ref}`,
`/inbox`, `/search`, `/change-password`, `/onboarding`, `/sign-in`, `/setup`, `/invitation/…`,
`/reset-password/…`, `/oauth/…`, `/share/…`, `/unsubscribe/…`.

Access results don't change. A non-deployment-admin on `/settings/deployment/…` is redirected
to `/`, as on `/admin/…` today. Someone who can't see workspace `{id}` gets "not found". A
Member who opens General or Audit log gets the same result those pages give today.

## Links outside the router (`@ppm/shared` `app-paths.ts`)

| Constant / function | Value |
|---|---|
| `ACCOUNT_SETTINGS_PATH` | `/settings/account` |
| `workspaceSettingsPath(id, page)` | `/settings/workspace/{encodeURIComponent(id)}/{page}` |
| `deploymentSettingsPath(page)` | `/settings/deployment/{page}` |

## Menus

| Place | Items, in order | Shown to |
|---|---|---|
| Main sidebar | switcher · bell · avatar / search box / Home / My tasks / Projects group (+ Add project) / Settings / version · theme switch | everyone (Home, My tasks and Projects only with a workspace) |
| Settings menu | ← Back to {workspace} / My account: Account / Workspace · {name}: General, Members, Labels, Workflows, Plugins, Audit log / Deployment: nine pages | headings per FR-009, FR-010 |
| Account menu | {name} + {email} (label) / Account settings / Sign out | everyone |
| Switcher menu | filter / workspaces / Show archived / Workspace settings | everyone with a workspace |

**Settings link and "Workspace settings" target:** `workspaceSettingsPath(current.id,
firstWorkspaceSettingsPage(current.role))`. With no workspace, the target is
`/settings/account`.

## Switch targets (FR-013, research R4)

| Current page | New workspace role | Opens |
|---|---|---|
| Any page outside `/settings/workspace/…` and outside the rows below | any | `/workspace/{new}` (as today) |
| `/settings/workspace/{old}/{page}` | the role may use `page` | `/settings/workspace/{new}/{page}` |
| `/settings/workspace/{old}/general` or `/audit` | member or viewer | `/settings/workspace/{new}/members` |
| `/settings/workspace/{old}/workflows/{templateId}` | any | `/settings/workspace/{new}/workflows` |
| `/settings/account` or `/settings/deployment/…` | any | stays; the Workspace heading follows `{new}` |
