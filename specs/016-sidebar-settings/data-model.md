# Data Model: Sidebar and Settings Layout

No database change. No migration. No new API field (`GET /api/me` already has `email`,
`isDeploymentAdmin`, each workspace's `role` and `archived`).

## Browser state

| Key | Value | Change |
|---|---|---|
| `ppm.sidebar.groups` | `{ projects: boolean, account: boolean, workspace: boolean, deployment: boolean }`; `true` = collapsed. Missing or unreadable → all open. | Was `{ overview, projects }`. `overview` is ignored when read and dropped on the next write. |
| `ppm.appearance` | unchanged | The bottom switch writes it through the existing `setAppearance`. |

## Navigation model (`apps/web/src/lib/settings-nav.ts`, research R3)

- **WorkspaceSettingsPage**: `"general" | "members" | "labels" | "workflows" | "plugins" | "audit"`.
  - Order: general, members, labels, workflows, plugins, audit.
  - Admin-only: `general`, `audit`. A deployment admin's workspace role is already `admin` in
    `/me`.
- **DeploymentPage**: `"workspaces" | "workflows" | "users" | "sign-in" | "email" | "files" |
  "backups" | "domains" | "audit"`, in that order.
- **Switch target** (R4): a function of (current pathname, the new workspace's id and role). It
  returns a path. See contracts/ui-routes.md for the table.

## App version

- `version` in the root `package.json`, semver, starts at `0.1.0`. The release owner changes it.
  It is shown as `v{version}`.
