# HTTP API Contract: Feature 001

This is the human-readable contract. The source of truth will be the `@hono/zod-openapi` route
definitions, from which the OpenAPI spec is generated and checked for drift in CI (constitution
III).

- **Base path:** `/api`
- **Authentication:** the better-auth session cookie, resolved by one middleware (constitution
  VII).
- **CSRF:** Hono's `csrf()` middleware checks every cookie-authenticated POST, PUT, PATCH and
  DELETE outside `/api/auth/*` against the deployment's origin (research R17).
- **Errors:** every error has the shape `{ "code": "SNAKE_CASE", "message": "<plain sentence>",
  "details"?: {} }`. `message` is the English source string from the translation catalog
  (constitution XIII).
- **Query budget:** every endpoint below lists its maximum number of D1 queries (constitution X).
  A `batch()` counts as one query. Tests assert each budget.
- **Measured, 2026-11-27:** budgets were set from the implementation. A signed-in request costs 1
  query for the session (better-auth with joins), and a workspace-scoped one 1 more for the
  access check. Where the original estimate was lower, the row now shows the measured value.

## Common error codes

| Code | HTTP | When |
|---|---|---|
| `UNAUTHENTICATED` | 401 | No session, or the session is invalid |
| `FORBIDDEN` | 403 | The person's role doesn't allow the action |
| `NOT_FOUND` | 404 | The item doesn't exist, **or the person can't see it**. No difference is leaked (FR-016). |
| `VALIDATION_FAILED` | 422 | `details.issues[]` comes from zod |
| `RATE_LIMITED` | 429 | `details.retryAfterSeconds` |
| `WORKSPACE_ARCHIVED` | 409 | A write to an archived workspace |
| `MUST_CHANGE_PASSWORD` | 403 | Every endpoint except `POST /me/password`, `GET /me`, `GET /auth/get-session` and sign-out, until the password is changed |
| `PROJECT_KEY_TAKEN` | 409 | The key is used by another project in the workspace, archived ones included. `details: { key, projectName }` |
| `PROJECT_ARCHIVED` | 409 | A write to a project (or its tasks) while the project is archived |
| `HIERARCHY_TOO_DEEP` | 422 | Creating or moving a task would go past 5 levels. `details: { atRef }`, the task already at the limit |
| `HIERARCHY_CYCLE` | 422 | Moving a task under itself or one of its descendants |
| `PARENT_ARCHIVED` | 409 | Creating under, moving under, or restoring below an archived task. `details: { parentRef }` |
| `NOT_A_MEMBER` | 422 | Assigning or mentioning someone who isn't a member of the workspace. `details: { userIds }` |
| `TASK_ARCHIVED` | 409 | A comment write on an archived task (archived alone or with an ancestor) |
| `COMMENT_DELETED` | 409 | Editing or deleting a comment that was already deleted |

## Setup (User Story 1)

| Method and path | Auth | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /setup/status` | none | — | `{ state: "no_code" \| "unclaimed" \| "claimed" }` | — | 1 |
| `GET /setup/providers` | none | — | `{ providers: ("google" \| "microsoft")[] }`: the enabled providers only, for the sign-in page's buttons | — | 1 |
| `POST /setup/claim` | none | `{ code, name, email, password, avatar?: never }`. The avatar is uploaded afterwards with `PUT /me/avatar`. | 201, sets the session cookie, `{ user }` | `SETUP_CODE_INVALID` 400, `ALREADY_CLAIMED` 409, `NO_SETUP_CODE` 409, `PASSWORD_TOO_SHORT` 422 | 14 (measured: runs once per deployment; better-auth's create-user and sign-in are about 10) |
| `GET /onboarding` | deployment admin | — | `{ steps: [{ id: "workspace"\|"invite", done }] }` | — | 2 |

## Sign-in, provided by better-auth (User Stories 2 and 4)

These are mounted at `/api/auth/*` (R2). Only the endpoints used by this feature are listed.

| Endpoint | Notes | Budget |
|---|---|---|
| `POST /auth/sign-in/email` `{ email, password }` | Lockout hooks (R8). The error is always `INVALID_CREDENTIALS`, or `RATE_LIMITED` with `retryAfterSeconds`, or `ACCOUNT_DEACTIVATED`, or `DOMAIN_NOT_ALLOWED`. | 8 |
| `POST /auth/sign-out` | | 4 (measured: session lookup, find, delete, account check) |
| `GET /auth/get-session` | The cookie cache is off, so this is a real lookup (R2) | 2 |
| `POST /auth/sign-in/social` `{ provider, callbackURL }` | Provider sign-up is disabled. New accounts come only through the gate (R6). | 3 |
| `GET /auth/callback/{provider}` | Runs the account-creation gate. Errors redirect to `/sign-in?error=CODE`: `NO_ACCESS`, `EMAIL_NOT_VERIFIED_FOR_LINK`, `DOMAIN_NOT_ALLOWED`, `ACCOUNT_DEACTIVATED`. | 10 |
| `POST /auth/request-password-reset`, `POST /auth/reset-password` | Only when `EmailSender.isConfigured()` is true. Otherwise `EMAIL_NOT_CONFIGURED` 409. The response is the same whether or not the account exists. | 4 |

## Me and avatars (FR-008b)

| Method and path | Auth | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /me` | session | — | `{ user: { id, name, email, image, position, isDeploymentAdmin, mustChangePassword, appearance: { theme, accent } }, workspaces: [{ id, name, role, archived }] }` (`appearance` added by feature 002) | — | 3 |
| `PATCH /me` | session | `{ name?, position?, theme?, accent? }` (`theme` and `accent` added by feature 002; values in `packages/shared`) | `{ user }`, including `appearance` | `VALIDATION_FAILED` | 2 |
| `PUT /me/avatar` | session | body: an image of 2 MB or less (PNG, JPEG or WebP, checked by magic bytes) | `{ image }` | `AVATAR_TOO_LARGE` 413, `AVATAR_TYPE` 415 | 2 |
| `DELETE /me/avatar` | session | — | 204 | — | 2 |
| `POST /me/password` | session | `{ currentPassword?, newPassword }`. `currentPassword` is skipped when `mustChangePassword` is set. | 204, other sessions end | `PASSWORD_TOO_SHORT`, `INVALID_CREDENTIALS` | 4 |
| `GET /me/accounts`, `POST /me/accounts/{provider}/link` | session | — | the linked providers / redirect to the provider | — | 2 / 4 |
| `GET /avatars/{key}` | session | — | the image, with `ETag` and `Cache-Control: private, max-age=31536000, immutable` (keys are content hashes, research R11) | `NOT_FOUND` | 2 (session check), plus 1 R2 read |

## Workspaces (User Stories 3, 5 and 6)

| Method and path | Who | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces?archived=false` | session | — | Workspaces the person belongs to. Deployment admins get all of them. | — | 2 |
| `POST /workspaces` | deployment admin | `{ name }` | 201 `{ workspace }`. The creator becomes an `admin` member (R7). | `NAME_TAKEN` 409 | 4 |
| `GET /workspaces/{id}` | any member | — | `{ workspace, notice? }`, including the auto-join setting | `NOT_FOUND` for non-members | 3 |
| `PATCH /workspaces/{id}` | workspace admin | `{ name?, autoJoinEnabled?, autoJoinRole? }` | `{ workspace, notice? }`. `notice: "AUTO_JOIN_NEEDS_PROVIDER"` when email isn't configured. | `NAME_TAKEN`, `WORKSPACE_ARCHIVED` | 5 |
| `POST /workspaces/{id}/archive`, `/restore` | deployment admin | — | `{ workspace }` | — | 5 (archive includes the member list for its live push) |
| `GET /workspaces/{id}/members` | any member | — | `[{ userId, name, email, image, position, role }]` | `NOT_FOUND` for non-members | 3 |
| `POST /workspaces/{id}/members` | deployment admin | `{ userId, role }` | 201 `{ member }`. Adds an existing user directly, effective immediately (spec FR-009). Audited as `member.added`. | `ALREADY_MEMBER` 409, `NOT_FOUND`, `WORKSPACE_ARCHIVED` | 5 |
| `PATCH /workspaces/{id}/members/{userId}` | workspace admin | `{ role }` | `{ member }`, and pushes `ROLE_CHANGED`. When a person changes their own role, the acting session gets nothing and their other sessions get `bySelf: true` (constitution X). | `LAST_WORKSPACE_ADMIN` 409 | 5 |
| `DELETE /workspaces/{id}/members/{userId}` | workspace admin, or the member themselves (leaving) | — | 204, and pushes `ACCESS_REVOKED`. When the member leaves, the acting session gets nothing and their other sessions get `bySelf: true` (constitution X). | `LAST_WORKSPACE_ADMIN` 409 | 6 |
| `POST /me/last-workspace` | session | `{ workspaceId }` | 204 | `NOT_FOUND` | 3 |

## Invitations (User Story 3, FR-010–FR-012, FR-019a)

| Method and path | Who | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/invitations` | workspace admin | — | pending invitations | — | 3 |
| `POST /workspaces/{id}/invitations` | workspace admin | `{ email, role }` | 201 `{ invitation, link? }`. `link` is present only when email isn't configured. | `ALREADY_MEMBER` 409, `DOMAIN_NOT_ALLOWED` 422, `WORKSPACE_ARCHIVED` | 6 |
| `POST /invitations/{id}/resend` | workspace admin | — | `{ invitation, link? }`. The old link stops working, and the expiry is fresh. | `NOT_FOUND` | 6 (includes the member and domain checks) |
| `DELETE /invitations/{id}` | workspace admin | — | 204 | — | 4 |
| `GET /invitations/{id}/public` | none | — | `{ status, workspaceName, inviterName, email, role, expiresAt, hasAccount, providers: ["google"?, "microsoft"?] }` | `NOT_FOUND`, the same for an unknown or wrong ID | 3 |
| `POST /invitations/{id}/accept` | none, or a session | For a new account: `{ name, password }`. When signed in as the invitee: `{}`. | 201, sets the session cookie, `{ workspaceId }` | `INVITATION_EXPIRED` 410, `INVITATION_REVOKED` 410, `DOMAIN_NOT_ALLOWED`, `PASSWORD_TOO_SHORT`, `ACCOUNT_EXISTS_SIGN_IN` 409 (an existing account must sign in first) | 14 (new account: better-auth's create-user and sign-in) |
| `POST /invitations/{id}/accept/social` | none | `{ provider }` | `{ redirectUrl }`. The invitation ID rides inside better-auth's signed, single-use OAuth state, via `addOAuthServerContext`, and the callback reads it back (R6). The route calls `signInSocial` with `requestSignUp: true` (R3). | the same as above | 3 |

## Deployment administration (User Stories 4, 5, 7 and 8)

All of these require `deployment_admin`, except `GET /admin/audit`, which a workspace admin may call for their own workspace.

| Method and path | Request | Response | Errors | Budget |
|---|---|---|---|---|
| `GET /admin/users?query&cursor` | — | `[{ id, name, email, status, isDeploymentAdmin, workspaces, sessionCount }]` | — | 3 |
| `POST /admin/users/{id}/deactivate` | — | `{ sessionsEnded }`, and pushes `ACCOUNT_DEACTIVATED` | `LAST_DEPLOYMENT_ADMIN` 409 | 4 |
| `POST /admin/users/{id}/reactivate` | — | 204 | — | 3 |
| `POST /admin/users/{id}/sessions/revoke` | — | `{ sessionsEnded }`, and pushes `SESSIONS_ENDED` | — | 3 |
| `POST /admin/users/{id}/password` | `{ temporaryPassword }` | 204. Sessions end and `mustChangePassword` is set. | `PASSWORD_TOO_SHORT` | 4 |
| `PUT` / `DELETE /admin/deployment-admins/{userId}` | — | 204 | `LAST_DEPLOYMENT_ADMIN` | 3 |
| `GET /admin/settings/domains` | — | `{ companyDomains, requireCompanyDomains }` | — | 2 |
| `POST /admin/settings/domains/preview` | `{ companyDomains, requireCompanyDomains }` | `{ affectedAccounts: [{ id, name, email }], affectedInvitations }` | — | 3 |
| `PUT /admin/settings/domains` | `{ companyDomains, requireCompanyDomains, confirm: true }` | `{ settings }` | `VALIDATION_FAILED` (bad domain) | 4 |
| `GET /admin/providers` | — | `[{ provider, enabled, clientId, hasSecret, microsoftTenantId?, lastTest: { at, ok, message } }]`. **Never returns the secret** (FR-018). | — | 2 |
| `PUT /admin/providers/{provider}` | `{ clientId, clientSecret?, microsoftTenantId? }`. Leaving out `clientSecret` keeps the saved one. | `{ provider, pending: true }` while the provider is enabled: the current credentials keep working until the new ones pass "Test" (R12). If the provider is disabled, the credentials are saved directly. | — | 3 |
| `POST /admin/providers/{provider}/test` | — | `{ authorizeUrl }`, opened in a popup and built with better-auth's provider helper `createAuthorizationURL` (R3). The test uses the pending credentials if there are any, and promotes them on success. | `CREDENTIALS_MISSING` | 5 |
| `GET /auth/callback/{provider}?state=<test-state>` | provider redirect | A Hono route ahead of better-auth catches test-only states on the **real** callback path. It returns an HTML page that posts the result to the opener. Every other state passes through to better-auth (R3). | — | 3 |
| `POST /admin/providers/{provider}/enable` | — | `{ provider }` | `TEST_REQUIRED` 409 | 3 |
| `POST /admin/providers/{provider}/disable` | `{ endSessionsOfProviderOnlyUsers: boolean }` | `{ provider, providerOnlyUsers, sessionsEnded }` | — | 4 |
| `GET /admin/providers/{provider}/provider-only-users` | — | `{ count }`: people who sign in only with this provider, for the disable dialog | — | 4 |
| `GET /admin/audit?workspaceId&cursor` | — | Entries, newest first, 50 per page. A workspace admin may call this with their own `workspaceId`, and only gets that workspace's entries (FR-024). | `FORBIDDEN` | 2 |

## Projects and tasks (feature 003)

Added by feature 003 ([../../003-projects-tasks/contracts/http-api.md](../../003-projects-tasks/contracts/http-api.md)). Viewers get `FORBIDDEN` for every write; people outside the workspace get `NOT_FOUND`.

### Shapes

**Project:** `{ id, key, name, description, templateId, showSubtasksOnBoard, createdBy, createdAt,
updatedAt, archivedAt, archivedBy, openTaskCount? }`. `openTaskCount` only in the list.

**Column:** `{ id, name, category, color, icon }`, in `(rank, id)` order; live columns only (feature 009).

**Task:** `{ id, ref, number, projectId, title, description?, columnId, statusCategory, rank,
priority, dueDate, parentId, depth, ancestors: [{ id, ref, number, title }], progress: { done,
total }, assignees: [{ userId, name, image, inWorkspace }], createdBy, createdAt, updatedBy,
updatedAt, archivedAt, archivedBy }`. `ref` is `KEY-number`. `ancestors` is ordered from the
top-level task down (constitution XII). `description` is left out of page responses and included
when one task is opened.

**Page:** `{ items: [...], nextCursor: string | null }`, 50 items per page. Cursors are opaque.

### Projects

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/projects?archived` | viewer | `archived=true` lists archived projects | `[Project]` with `openTaskCount`, by name | — | 3 |
| `POST /workspaces/{id}/projects` | member | `{ name, key, description?, templateId? }`. New projects start with `showSubtasksOnBoard: true` (feature 005). `templateId` (feature 009) is a company or workspace template the workspace can use; omitted, the workspace's default. | 201 `{ project, columns }` | `PROJECT_KEY_TAKEN`, `VALIDATION_FAILED` (also an unusable `templateId`), `WORKSPACE_ARCHIVED` | 4 (feature 009; was 3) |
| `GET /workspaces/{id}/projects/{key}` | viewer | — | `{ project, columns, movingColumns, template, taskCount }` (`taskCount`: live tasks, for the archive confirmation; `movingColumns` and `template` from feature 009) | — | 3 |
| `PATCH /workspaces/{id}/projects/{key}` | member | `{ name?, description?, showSubtasksOnBoard? }` | `{ project }` | `PROJECT_ARCHIVED` | 4 |
| `POST /workspaces/{id}/projects/{key}/archive` | admin | — | `{ project, taskCount }` | — | 4 |
| `POST /workspaces/{id}/projects/{key}/restore` | admin | — | `{ project }` | — | 4 |

### Tasks

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/projects/{key}/columns/{columnId}/tasks?cursor` | viewer | — | `Page<Task>` ordered by `(rank, id)`. Top-level only unless `showSubtasksOnBoard`. A page without `cursor` also carries `total`, the number of live tasks in the column as the board shows it (feature 005). | — | 3 |
| `GET /workspaces/{id}/projects/{key}/tasks?parent&sort&order&cursor` | viewer | `parent=root` or a task `ref`; `sort` = `number`, `title`, `status`, `priority` or `dueDate` | `Page<Task>`: the children of `parent`, sorted among themselves | — | 3 |
| `GET /workspaces/{id}/projects/{key}/archive?cursor` | viewer | — | `Page<{ task, archivedByName, archivedSubtaskCount }>` of archive roots, newest first | — | 3 |
| `POST /workspaces/{id}/projects/{key}/tasks` | member | `{ title, columnId?, parent?, before?, after?, description?, priority?, dueDate?, assigneeIds?, position? }`. `columnId` defaults to the first column; `parent` is a ref; `before`/`after` are refs of neighbours in the column and win over `position`; `position` is `"top"` or `"bottom"` (default). `description` (Markdown, up to 50,000 characters), `priority`, `dueDate` (`YYYY-MM-DD`, or `null` for none) and `assigneeIds` (up to 50, de-duplicated) are applied in the same write and recorded in `task.created` (feature 005); the response's `task.assignees` lists them. | 201 `{ task }` | `HIERARCHY_TOO_DEEP`, `NOT_A_MEMBER` (`details.userIds`), `PARENT_ARCHIVED`, `PROJECT_ARCHIVED`, `VALIDATION_FAILED` | 4 |
| `GET /workspaces/{id}/tasks/{ref}` | viewer | — | `{ task, projectArchived }`: the task with `description` and `ancestors`, and whether its project is archived (for the read-only banner) | — | 4 |
| `PATCH /workspaces/{id}/tasks/{ref}` | member | `{ title?, description?, priority?, dueDate? }` (`dueDate: null` clears it) | `{ task }` | `PROJECT_ARCHIVED` | 4 |
| `PUT /workspaces/{id}/tasks/{ref}/assignees` | member | `{ userIds: [...] }`, the whole set | `{ task }` | `NOT_A_MEMBER` | 4 |
| `POST /workspaces/{id}/tasks/{ref}/move` | member | `{ columnId, before?, after? }` (refs of the new neighbours) | `{ task }` | `PROJECT_ARCHIVED` | 4 |
| `POST /workspaces/{id}/tasks/{ref}/reparent` | member | `{ parent: ref \| null }` | `{ task }`; emits `task.reparented` | `HIERARCHY_CYCLE`, `HIERARCHY_TOO_DEEP`, `PARENT_ARCHIVED` | 5 |
| `POST /workspaces/{id}/tasks/{ref}/archive` | member | — | `{ archivedCount }`, the task and its non-archived descendants | `PROJECT_ARCHIVED` | 5 |
| `POST /workspaces/{id}/tasks/{ref}/restore` | member | — | `{ restoredCount }` | `PARENT_ARCHIVED` | 5 |

Notes:

- **Done with open subtasks:** `move` into a done-category column never needs a flag; the
  confirmation is the UI's job (FR-019), and descendants are never changed.
- **Change records:** every write also inserts its `change_event` rows in the same atomic batch
  (data-model.md). Responses don't include them.
- **Tasks in an archived project** can be read; every write answers `PROJECT_ARCHIVED`.
- **Refs are case-insensitive on input** (`eng-42` finds `ENG-42`) and always returned upper-case.

## Comments and activity (feature 004)

Added by feature 004 ([../../004-comments-activity/contracts/http-api.md](../../004-comments-activity/contracts/http-api.md)). Viewers get `FORBIDDEN` for every write; people outside the workspace get `NOT_FOUND`.

### Shapes

**Comment:** `{ id, taskId, authorId, body, createdAt, editedAt, deletedAt, deletedBy, mentions:
[userId] }`. `body` is `null` and `mentions` is `[]` once deleted.

**Person:** `{ id, name, image, inWorkspace }`.

**TimelineEntry:** `{ id, sequence, at, kind: "comment" | "change", action, actorId, via, changes,
comment? }`. `comment` is set on `comment.created` entries. `changes` is the recorded payload; it
never holds comment text.

**ActivityEntry:** `{ ...TimelineEntry, task: { id, ref, title } | null, excerpt? }`. `task` is
`null` for project-level changes; `excerpt` holds the first 280 characters of a comment.

**TimelinePage:** `{ items, nextCursor, people: { [userId]: Person }, tasks: { [taskId]: { ref,
title } } }`. The two maps cover every person and task the page's entries refer to.

**Task:** gains `commentCount`, live comments only.

### Endpoints

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/tasks/{ref}/timeline?cursor&filter` | viewer | `filter` = `all` (default) or `comments` | `TimelinePage` of `TimelineEntry`, **newest first**, 50 per page | — | 4 |
| `GET /workspaces/{id}/projects/{key}/activity?cursor&filter` | viewer | as above | `TimelinePage` of `ActivityEntry`, newest first, 50 per page | — | 4 |
| `POST /workspaces/{id}/tasks/{ref}/comments` | member | `{ body }` | 201 `{ comment, task: { commentCount } }` | `TASK_ARCHIVED`, `PROJECT_ARCHIVED`, `NOT_A_MEMBER`, `VALIDATION_FAILED` | 4 |
| `PATCH /workspaces/{id}/comments/{commentId}` | the author (member or admin) | `{ body }` | `{ comment }` | `FORBIDDEN`, `COMMENT_DELETED`, `TASK_ARCHIVED`, `PROJECT_ARCHIVED`, `NOT_A_MEMBER`, `VALIDATION_FAILED` | 4 |
| `DELETE /workspaces/{id}/comments/{commentId}` | the author, or a workspace admin | — | `{ comment, task: { commentCount } }` | `FORBIDDEN`, `COMMENT_DELETED`, `TASK_ARCHIVED`, `PROJECT_ARCHIVED` | 4 |

Notes:

- **Validation:** `VALIDATION_FAILED` for a comment carries `details: { reason: "empty" | "tooLong",
  count }`.
- **Timeline contents:** entries for `comment.edited` and `comment.deleted` aren't listed; the
  `comment.created` entry carries the comment's current state.
- **Project activity** also leaves out deleted comments, and descendants' own archive and restore
  entries.
- **Comment writes** insert their `change_event` in the same batch (constitution IV).
- **The author** of a comment can edit it while they can still comment in the workspace (Member or
  Admin). A deployment admin counts as an admin for deleting.

## Notifications and My tasks (feature 006)

Added by feature 006 ([../../006-notifications/contracts/http-api.md](../../006-notifications/contracts/http-api.md)). `/me/*` endpoints act only on the caller's own data; another person's notification ID is `NOT_FOUND`.

### Shapes

**NotificationReason:** `"mention" | "assigned" | "unassigned" | "comment" | "status" | "priority"
| "due_date" | "archived" | "restored"`.

**NotificationEvent:** `{ changeEventId, sequence, reason, at, action, actorId, via, changes,
commentDeleted? }`. `changes` is the recorded payload ([../data-model.md](../data-model.md));
`commentDeleted` is `true` when the event's comment has since been deleted. Comment text is never
included; the excerpt is separate.

**Notification:** `{ id, kind: "direct" | "update", readAt, firstEventAt, lastEventAt, eventCount,
actorIds, events: NotificationEvent[], moreEvents, excerpt, task: { id, ref, number, title,
archived }, project: { key, name }, workspace: { id, name } }`.

- `events` holds up to 20 covered events, oldest first; `moreEvents` counts the rest.
- `actorIds` lists everyone who acted, first actor first, without duplicates.
- `excerpt` is the first 280 characters of the newest covered comment that still exists, or `null`.

**NotificationPage:** `{ items, nextCursor, unreadCount, people: { [userId]: Person }, columns: {
[columnId]: { name } }, multipleWorkspaces }`. `Person` is 004's shape.

**NotificationSettings:** `{ comment, status, priority, due_date, archived }`, each a boolean.

**MyTask:** 003's card shape (`ref`, `number`, `title`, `columnId`, `priority`, `dueDate`,
`ancestors`) plus `project: { key, name }` and `column: { name, category }`.

**Task read:** `GET /workspaces/{id}/tasks/{ref}` returns `following: boolean` (the caller follows
the task) next to `task` and `projectArchived`. Lists and cards don't carry it.

### Endpoints

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /me/notifications?cursor&unread` | signed in | `unread` = `1` for unread only | `NotificationPage`, newest first, 50 per page | — | 4 |
| `GET /me/notifications/unread-count` | signed in | — | `{ unreadCount }` | — | 3 |
| `POST /me/notifications/{id}/read` | the recipient | — | `{ notification: { id, readAt }, unreadCount }` | `NOT_FOUND` | 3 |
| `POST /me/notifications/{id}/unread` | the recipient | — | as above | `NOT_FOUND` | 3 |
| `POST /me/notifications/read-all` | signed in | — | `{ unreadCount: 0 }` | — | 3 |
| `GET /me/notification-settings` | signed in | — | `NotificationSettings` | — | 3 |
| `PUT /me/notification-settings` | signed in | `Partial<NotificationSettings>` | `NotificationSettings` | `VALIDATION_FAILED` | 3 |
| `PUT /workspaces/{id}/tasks/{ref}/follow` | viewer | — | `{ following: true }` | `NOT_FOUND` | 3 |
| `DELETE /workspaces/{id}/tasks/{ref}/follow` | viewer | — | `{ following: false }` | `NOT_FOUND` | 3 |
| `GET /workspaces/{id}/my-tasks` | viewer | — | `{ items: MyTask[] }`, ordered per FR-026 | — | 4 |

Changed:

| Method and path | Change | Budget |
|---|---|---|
| `GET /workspaces/{id}/tasks/{ref}/timeline` | New `through=<sequence>`: every entry from the newest down to that sequence, at most 500, then the usual `nextCursor` (research R7). `task.followed` and `task.unfollowed` aren't listed. | 4 (unchanged) |
| `GET /workspaces/{id}/projects/{key}/activity` | Leaves out `task.followed` and `task.unfollowed`. | 4 (unchanged) |
| `GET /workspaces/{id}/tasks/{ref}` | `following` next to `task` | unchanged |

Notes:

- **"The recipient":** a notification ID that belongs to someone else, or to a workspace the caller
  is no longer in (research R6), returns `NOT_FOUND`, never `FORBIDDEN`, so IDs can't be probed.
- **Follow** is allowed for every role that can see the task, Viewers included, and in archived
  tasks and projects (it's personal, not a change to the work). It records `task.followed` or
  `task.unfollowed` in the same batch (FR-031), only when the state actually changes.
- **Read states and settings** record no change events (FR-031).
- **Read-state writes** push `NOTIFICATIONS_CHANGED` to all the caller's open screens
  ([live-channel.md](./live-channel.md)).
- **Settings** accept only the five update types; `mention` or `assigned` in the body is
  `VALIDATION_FAILED` with `details: { reason: "alwaysOn" }`.

## Email digests (feature 007)

From [../../007-email/contracts/http-api.md](../../007-email/contracts/http-api.md).

### Shapes

**EmailSetup:** `{ configured, provider: "resend" | "postmark" | null, hasKey, fromName,
fromAddress, messageStream, appUrl, enabled, lastTest: { at, ok, message } | null, testNeeded, lastRunAt,
recentFailures }`. The key is never returned (FR-002). `testNeeded` is `true` when no test has
passed since the last change to provider, key or From address. `recentFailures` counts the
failed deliveries newer than the newest sent one, among the latest 20 (FR-033).

**DigestSettings:** `{ frequency: "off" | "daily" | "weekly", timeZone: string | null,
nextDigestAt: number | null, emailAvailable: boolean }`. `nextDigestAt` is null when digests are
off or email isn't on (FR-012, FR-013).

**NotificationSettings** (006, extended): `{ comment, status, priority, due_date, archived, email:
{ mention, assignment, comment, status, priority, due_date, archived } }`. The in-app fields are
unchanged; `email` is new.

**Delivery:** `{ id, recipient, kind: "digest" | "test", status: "pending" | "sent" | "failed",
attempts, provider, providerMessageId, error, entryCount, createdAt, updatedAt }`.

### Email setup (deployment admins)

| Method and path | Body | Answer | Budget |
|---|---|---|---|
| `GET /admin/email` | | `EmailSetup` | 3 |
| `PUT /admin/email` | `{ provider, apiKey?, fromName, fromAddress, appUrl, messageStream? }` | `EmailSetup` | 4 |
| `POST /admin/email/test` | | `{ ok, message, recipient, setup: EmailSetup }`; `EMAIL_NOT_SET_UP` (409) before the first save | 4 + provider call |
| `POST /admin/email/enable` | | `EmailSetup` | 4 |
| `POST /admin/email/disable` | | `EmailSetup` | 4 |
| `GET /admin/email/deliveries?status=&cursor=` | | `{ items: Delivery[], nextCursor }` | 3 |

- `apiKey` is required on the first save and optional after; when given, it replaces the stored
  key. Changing `provider`, `apiKey` or `fromAddress` makes `testNeeded` true and, if email was
  on, turns it off in the same write (FR-004), with an audit entry.
- `appUrl` must be an origin (`https://host[:port]`, or `http://localhost…`); anything else is
  `VALIDATION_FAILED` on `appUrl`.
- `enable` without a passing test is `EMAIL_TEST_NEEDED` (409).
- `test` sends to the acting admin's own address and logs a `test` delivery. A provider refusal
  is a 200 with `ok: false` and the provider's reason, not an error. A failed test of a setup that
  is on leaves it on and its test record unchanged (as 001's sign-in providers do); a test whose
  credentials changed while it was sending counts for nothing.
- Every write records an audit entry (FR-006). Non-deployment-admins get `FORBIDDEN` (FR-007).

### Digest settings (each person)

| Method and path | Body | Answer | Budget |
|---|---|---|---|
| `GET /me/digest` | | `DigestSettings` | 3 |
| `PUT /me/digest` | `{ frequency?, timeZone? }` | `DigestSettings` | 3 |
| `GET /me/notification-settings` | | `NotificationSettings` (extended) | 3 |
| `PUT /me/notification-settings` | `{ [type]: boolean, email?: { [type]: boolean } }` | `NotificationSettings` | 3 |

- `timeZone` must be a name `Intl` accepts; otherwise `VALIDATION_FAILED` on `timeZone`.
- Saving recomputes the next due time (research R3).

### Unsubscribe (no session)

| Method and path | Body | Answer | Budget |
|---|---|---|---|
| `GET /unsubscribe/{token}` | | `{ valid, appName }` | 1 |
| `POST /unsubscribe/{token}` | form `List-Unsubscribe=One-Click`, or empty | `204`; `404 NOT_FOUND` when the token isn't valid | 2 |

- Exempt from the session and the CSRF origin check: mail providers post from their own servers
  (RFC 8058). Rate-limited like sign-in.
- `GET` only checks the token, for the page; it changes nothing (FR-025).
- The answer never names the person (FR-026).

## Labels and workflows (feature 009)

Added by feature 009 ([../../009-labels-templates/contracts/http-api.md](../../009-labels-templates/contracts/http-api.md)). Viewers get `FORBIDDEN` for every write; people outside the workspace get `NOT_FOUND`; writes in an archived workspace get `WORKSPACE_ARCHIVED`. The endpoint tables are added story by story as each is built.

### Shapes

- **Label:** `{ id, name, color, taskCount? }`. `taskCount` (live tasks) appears only in the list.
- **Column** (003, extended): `{ id, name, category, color, icon }`, in `(rank, id)` order.
- **MovingColumn:** `{ id, name, category, color, icon, movingTo }`. `movingTo` is a live column's
  id.
- **Template:**
  - `{ id, name, scope: "company" | "workspace" | "project", version, columns: [Column], movingColumns: [MovingColumn],
    isCompanyDefault, isWorkspaceDefault?, usage: { projects, workspaces? } }`.
  - `usage.workspaces` appears only for company templates.
  - `isWorkspaceDefault` appears when read through a workspace route.
- **WorkflowSettings:** `{ defaultTemplateId, inheritsCompanyDefault, allowDetach }`.
- **Task** (003, extended): gains `labelIds: string[]`, sorted by label name on the client.
- **Project** (003, extended): gains `template: { id, name, scope }`. `scope` is `project` when the
  project has its own columns.
- **TimelinePage** (004, extended): gains `columns: { [columnId]: { name } }` for every column its
  entries reference (research R6).

### Labels

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/labels` | viewer | — | `{ labels: [Label] }` with `taskCount`, by name | — | 3 |
| `POST /workspaces/{id}/labels` | member | `{ name, color? }` (`color` defaults to `neutral`) | 201 `{ label }` | `LABEL_NAME_TAKEN`, `LABEL_LIMIT`, `VALIDATION_FAILED` | 4 |
| `PATCH /workspaces/{id}/labels/{labelId}` | member | `{ name?, color? }` | `{ label }` | `LABEL_NAME_TAKEN`, `VALIDATION_FAILED` | 4 |
| `DELETE /workspaces/{id}/labels/{labelId}` | admin | — | `{ removedFrom }` (tasks it was on) | — | 4 |
| `PUT /workspaces/{id}/tasks/{ref}/labels/{labelId}` | member | — | `{ task }`; adding a label it has already is a no-op | `TASK_LABEL_LIMIT`, `PROJECT_ARCHIVED` | 5 |
| `DELETE /workspaces/{id}/tasks/{ref}/labels/{labelId}` | member | — | `{ task }`; removing one it lacks is a no-op | `PROJECT_ARCHIVED` | 5 |

Labels and tasks of another workspace answer `NOT_FOUND`. Add and remove publish `TASK_UPDATED`
and write `label.attached` / `label.detached`. Delete writes the `label.deleted` audit entry.

### Workspace templates and settings

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/templates` | viewer | — | `{ templates: [Template], settings: WorkflowSettings }`: the workspace's templates, then the company's, each by name | — | 3 |
| `POST /workspaces/{id}/templates` | admin | `{ name, fromTemplateId }` (a template visible here) | 201 `{ template }` | `TEMPLATE_NAME_TAKEN`, `TEMPLATE_LIMIT`, `VALIDATION_FAILED` | 5 |
| `GET /workspaces/{id}/templates/{tid}` | viewer | — | `{ template }` (workspace, company, or this workspace's detached project's) | — | 3 |
| `PATCH /workspaces/{id}/templates/{tid}` | admin | `{ name, version }` | `{ template }` | `TEMPLATE_CHANGED` (`details.template`), `TEMPLATE_NAME_TAKEN`, `FORBIDDEN` for company templates | 5 |
| `DELETE /workspaces/{id}/templates/{tid}` | admin | — | 204 | `TEMPLATE_IN_USE` (`details: { projects: [{ key, name }], isDefault }`) | 5 |
| `POST /workspaces/{id}/templates/{tid}/columns` | admin | `{ name, category, color?, icon?, after?: columnId \| null, version }` (`after: null` = first; omitted = last) | 201 `{ template }` | `COLUMN_LIMIT`, `TEMPLATE_CHANGED`, `VALIDATION_FAILED` | 5 |
| `PATCH /workspaces/{id}/templates/{tid}/columns/{cid}` | admin | `{ name?, category?, color?, icon?, after?: columnId \| null, version }` | `{ template }`; a category change crossing done starts a `category` re-map | `TEMPLATE_CHANGED`, `WORKFLOW_CHANGE_RUNNING`, `VALIDATION_FAILED` | 6 |
| `DELETE /workspaces/{id}/templates/{tid}/columns/{cid}` | admin | `{ targetColumnId?, version }` (required when the column has tasks) | `{ template }`; starts a `removed` re-map when it has tasks | `LAST_COLUMN`, `COLUMN_TARGET_REQUIRED`, `TEMPLATE_CHANGED`, `WORKFLOW_CHANGE_RUNNING` | 6 |
| `GET /workspaces/{id}/templates/{tid}/columns/{cid}/usage?category` | viewer | `category`: the planned new category | `{ tasks, projects, crossesDone }` | — | 3 |
| `PUT /workspaces/{id}/workflow-settings` | admin | `{ defaultTemplateId?: string \| null, allowDetach? }` (`null` = use the company default) | `{ settings }` | `VALIDATION_FAILED` (template not visible here) | 4 |

- **Re-map triggers:** any category change also updates the tasks' status category through a
  `category` re-map. Only one that crosses done needs the confirmation (FR-013).
- **Company templates:** column writes on a company template through these routes answer
  `FORBIDDEN`.
- **Detached templates:** a detached project's template (`scope: "project"`) is edited through
  these routes, but not renamed or deleted (`FORBIDDEN`). It goes away when the project is linked.

### Company templates (deployment admins)

The same shapes and rules under `/admin`. All are `requireDeploymentAdmin`.

| Method and path | Request | Response | Errors | Budget |
|---|---|---|---|---|
| `GET /admin/templates` | — | `{ templates: [Template], settings: WorkflowSettings }` (the company default is the template with `isCompanyDefault`) | — | 3 |
| `POST /admin/templates` | `{ name, fromTemplateId }` (a company template) | 201 `{ template }` | as workspace | 5 |
| `GET /admin/templates/{tid}` | — | `{ template }` | — | 3 |
| `PATCH /admin/templates/{tid}` | `{ name, version }` | `{ template }` | as workspace | 5 |
| `DELETE /admin/templates/{tid}` | — | 204 | `TEMPLATE_IN_USE` (`details: { projects, workspaces, isDefault }`; counts only) | 5 |
| `POST /admin/templates/{tid}/columns` | as workspace | 201 `{ template }` | as workspace | 5 |
| `PATCH /admin/templates/{tid}/columns/{cid}` | as workspace | `{ template }` | as workspace | 6 |
| `DELETE /admin/templates/{tid}/columns/{cid}` | as workspace | `{ template }` | as workspace | 6 |
| `GET /admin/templates/{tid}/columns/{cid}/usage?category` | — | `{ tasks, projects, workspaces, crossesDone }` | — | 3 |
| `PUT /admin/workflow-settings` | `{ defaultTemplateId }` (a company template) | `{ defaultTemplateId }` | `VALIDATION_FAILED` | 4 |

### Projects (003, extended)

| Method and path | Role | Change | Budget |
|---|---|---|---|
| `POST /workspaces/{id}/projects` | member | Gains `templateId?`, a template visible in the workspace. It defaults to the workspace default. | 4 (was 3; the default is resolved in the same batch, and the template's visibility is checked) |
| `GET /workspaces/{id}/projects/{key}` | viewer | Adds `project.template` and `movingColumns: [MovingColumn]`. Columns gain `icon`, and only live columns are listed. | 3 (unchanged) |
| `GET /workspaces/{id}/projects/{key}/columns/{columnId}/tasks` | viewer | Also accepts a moving column of this project. Tasks gain `labelIds`. | 3 (unchanged) |
| `POST /workspaces/{id}/tasks/{ref}/move` | member | A removed or moving column answers `COLUMN_REMOVING`. | 4 (unchanged) |
| `POST /workspaces/{id}/projects/{key}/tasks` | member | A removed column answers `COLUMN_REMOVING`. | 4 (unchanged) |
| `GET /workspaces/{id}/projects/{key}/workflow/preview?templateId` | admin | `{ columns: [{ id, name, category, tasks }], target: Template, mapping: { [fromColumnId]: toColumnId } }` with the default mapping (FR-021). Without `templateId`, it previews detaching: an identity mapping onto copies. | 4 (the project's columns, then the target template) |
| `POST /workspaces/{id}/projects/{key}/workflow` | admin | `{ action: "detach" }` or `{ action: "link", templateId, mapping }`. `mapping` must cover every live and moving column of the project and point at the target's live columns. Answers `{ project, columns, movingColumns }`, writes `project.workflow_changed`, and starts the re-map. Errors: `DETACH_LOCKED`, `WORKFLOW_CHANGE_RUNNING`, `VALIDATION_FAILED` (incomplete mapping), `PROJECT_ARCHIVED`, `TEMPLATE_CHANGED` (the project's or the target's template changed since the preview). | 6 |

Task pages elsewhere (list tree, My tasks, the task detail) gain `labelIds` with the budget
unchanged.

### Error codes

| Code | Status |
|---|---|
| `LABEL_NAME_TAKEN` | 409 |
| `LABEL_LIMIT` | 409 |
| `TASK_LABEL_LIMIT` | 409 |
| `TEMPLATE_NAME_TAKEN` | 409 |
| `TEMPLATE_LIMIT` | 409 |
| `TEMPLATE_IN_USE` | 409 |
| `TEMPLATE_CHANGED` | 409 |
| `COLUMN_LIMIT` | 409 |
| `LAST_COLUMN` | 409 |
| `COLUMN_TARGET_REQUIRED` | 422 |
| `COLUMN_REMOVING` | 409 |
| `WORKFLOW_CHANGE_RUNNING` | 409 |
| `DETACH_LOCKED` | 409 |

## Search (feature 010)

Added by feature 010 ([../../010-search/contracts/http-api.md](../../010-search/contracts/http-api.md)).

### Shapes

- **Segment:** `{ text, match }`. A piece of a title or excerpt; `match` marks matched words.
- **SearchResult:**
  - `{ task: { id, ref, title, columnId, statusCategory, priority, dueDate, archivedAt },
    workspace: { id, name }, project: { key, name }, column: { name }, ancestors: [{ ref, title
    }], title: [Segment], excerpt: [Segment] | null, comment: { id, excerpt: [Segment] } | null }`
  - `ancestors` runs from the top-level task down.
- **Problem:** `{ code, raw, value? }`.
  - `code` is one of `unknown_filter`, `unknown_label`, `unknown_person`, `unknown_column`,
    `bad_priority`, `bad_date`, `bad_state`, `unknown_task`, or `too_many_words`.
  - `raw` is the part of the query concerned.
  - The web words each code with the spec's Communication table.
- **SearchPage:**
  - `{ items: [SearchResult], nextCursor, total, problems: [Problem], jump: { ref, workspaceId }
    | null }`
  - `total` counts at most 1,000.
  - With `project`, the list view builds its dimmed tree from each item's `ancestors` (FR-016).

### Endpoints

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /search?q&workspace&project&comments&cursor&tz` | signed in | `q` (up to 500 characters); `workspace` (one workspace; required with `project`); `project` (a key); `comments` (`1` to include comments); `tz` (an IANA zone, used when the profile has none) | `SearchPage` | `VALIDATION_FAILED` (query too long), `NOT_FOUND` (workspace or project not visible) | 4 |
| `GET /workspaces/{id}/projects/{key}/columns/{columnId}/tasks?q&tz` (003, extended) | viewer | New `q`: the column page shows only matching tasks, in board order; the first page's `total` counts matches | `Page<Task>` + `problems` when `q` is given | as 003 | 4 (3 without `q`) |

- Without `workspace`, the search covers the workspaces the person is a member of.
- `jump` is set when the query is only a task reference that resolves within the scope.
- Results respect access exactly as task reads do. Archived tasks appear only with `is:archived`.

## Plugins (features 011, 012)

Added by features 011 ([../../011-plugins/contracts/http-api.md](../../011-plugins/contracts/http-api.md))
and 012 ([../../012-webhooks/contracts/http-api.md](../../012-webhooks/contracts/http-api.md)): webhooks
are installations of the `webhooks` plugin. The plugin protocol, event catalog, scopes and webhook
payload are in the generated [docs/plugins/REFERENCE.md](../../../docs/plugins/REFERENCE.md).

### Shapes

- **Plugin:** `{ id, name, version, description, events: [{ name, version }], scopes: [scope],
  settings: [Field], schedules: [cron], outboundHosts: [host], instances: { max, itemName } |
  null, retries: "standard" | "extended", available }`. `available` is false when the deployment
  no longer binds it; `instances` is set for plugins added more than once per workspace.
- **Field:** `{ key, label, type: "text" | "url" | "secret" | "select" | "boolean", required,
  options?, generated }`. A generated field's value is made by the core and shown once.
- **Installation:** `{ id, pluginId, name, robot: { userId, name }, scopes, pendingScopes,
  settings, events: [name] | null, projectIds: [id] | null, status: "active" | "disabled",
  disabledReason: "failures" | "creator_left" | "admin" | null, disabledAt,
  consecutiveFailures, installedAt, installedBy, counts: { failed } }`. Secret settings read
  `{ set: boolean }`; for Members and Viewers, `url` settings do too. `events` null means all the
  manifest's; `projectIds` null means the whole workspace.
- **PluginDelivery:** `{ id, event, eventVersion, subjectId, idempotencyKey, status: "pending" |
  "delivered" | "failed", attempts, maxAttempts, test, nextAttemptAt, lastStatus, lastAnswer,
  createdAt, updatedAt }`.
- **Member** (001, extended): gains `robot`, true for a plugin's own member.

### Workspace admins

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/plugins` | viewer | — | `{ plugins: [Plugin], installations: [Installation] }` | — | 3 |
| `POST /workspaces/{id}/plugins/{pluginId}` | admin | `{ settings, name?, events?, projectIds? }`; `name` is required exactly for multi-instance plugins | 201 `{ installation, secrets: { key: value } }` (generated values, shown once) | `ALREADY_INSTALLED`, `INSTALLATION_LIMIT`, `PLUGIN_UNAVAILABLE`, `UNSAFE_URL`, `VALIDATION_FAILED` | 5 |
| `PATCH /workspaces/{id}/installations/{installationId}` | admin | `{ settings?, name?, events?, projectIds?, approveScopes? }`; a setting left out keeps its value, `null` clears it | `{ installation }` | `VALIDATION_FAILED`, `UNSAFE_URL`, `PLUGIN_UNAVAILABLE` | 5 |
| `DELETE /workspaces/{id}/installations/{installationId}` | admin | — | 204 | — | 5 |
| `POST /workspaces/{id}/installations/{installationId}/disable` | admin | — | `{ installation }` | — | 5 |
| `POST /workspaces/{id}/installations/{installationId}/enable` | admin | — | `{ installation }` | `PLUGIN_UNAVAILABLE` | 5 |
| `POST /workspaces/{id}/installations/{installationId}/settings/{key}/regenerate` | admin | — | `{ installation, secrets: { key: value } }` | `NOT_FOUND` (not a generated field) | 5 |
| `POST /workspaces/{id}/installations/{installationId}/test` | admin | `{ event }` | `{ delivery }`, after the one attempt | `PLUGIN_UNAVAILABLE`, `VALIDATION_FAILED` | 4 |
| `GET /workspaces/{id}/installations/{installationId}/deliveries?status&cursor` | admin | — | `{ items: [PluginDelivery], nextCursor }` | — | 3 |
| `POST /workspaces/{id}/installations/{installationId}/deliveries/{deliveryId}/redeliver` | admin | — | `{ delivery }` | `NOT_FINISHED`, `PLUGIN_DISABLED` | 4 |
| `POST /workspaces/{id}/installations/{installationId}/deliveries/redeliver-failed` | admin | — | `{ queued }` (at most 500) | `PLUGIN_DISABLED` | 4 |

Members routes refuse a plugin's member with `FORBIDDEN` ("This member is a plugin. Manage it in
Workspace → Plugins.").

### Plugin API (bearer token)

`Authorization: Bearer ppm_pl.…`, minted per delivery and scheduled run, valid 15 minutes. Any
route above is open to a plugin token only if its scope allows it (`apps/server/src/plugins/scopes.ts`;
the reference lists the operations per scope). Refusals: `FORBIDDEN` ("This plugin isn't allowed
to do that."), `RATE_LIMITED` (60 calls a minute per installation), `QUERY_BUDGET_EXCEEDED`.

| Method and path | Scope | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /plugin/events/{eventId}` | `events:read` | — | `{ event, actor, project, task, comment, summary, url }` (012 research R8) | `NOT_FOUND` (not an event this installation was sent) | 2 |
| `GET /plugin/storage?prefix&cursor` | `storage` | — | `{ items: [{ key, updatedAt }], nextCursor }` | — | 3 |
| `GET /plugin/storage/{key}` | `storage` | — | `{ key, value }` | `NOT_FOUND` | 3 |
| `PUT /plugin/storage/{key}` | `storage` | `{ value }` (string, at most 64 KB) | `{ key }` | `STORAGE_FULL`, `VALIDATION_FAILED`, `WORKSPACE_ARCHIVED` | 3 |
| `DELETE /plugin/storage/{key}` | `storage` | — | 204 | `WORKSPACE_ARCHIVED` | 3 |

### Error codes

| Code | Status |
|---|---|
| `ALREADY_INSTALLED` | 409 |
| `INSTALLATION_LIMIT` | 409 |
| `PLUGIN_UNAVAILABLE` | 409 |
| `PLUGIN_DISABLED` | 409 |
| `NOT_FINISHED` | 409 |
| `STORAGE_FULL` | 409 |
| `UNSAFE_URL` | 422 |
| `QUERY_BUDGET_EXCEEDED` | 429 |

## Sharing (feature 014)

Added by feature 014 ([../../014-sharing/contracts/http-api.md](../../014-sharing/contracts/http-api.md)).

### Shapes

- **Project** (003, extended): gains `publicLink: boolean`, true while the project's public link
  is on.
- **PublicLink:** `{ enabled, url: string | null, enabledAt: number | null }`. `url` is the full
  `/share/{token}` address while it's on.
- **PublicProject:** `{ key, name, description }`.
- **PublicColumn:** `{ id, name, category, color, icon, taskCount }`, counting live top-level
  tasks.
- **PublicTask:** `{ ref, number, title, columnId, statusCategory, priority, dueDate, progress: {
  done, total }, labels: [{ name, color }] }`.
- **PublicTaskDetail:** `PublicTask` plus `{ description, parent: { ref, title } | null,
  subtasks: [PublicTask], moreSubtasks }`. Mentions in `description` read `@…`.

No public shape carries a user ID, name, email, picture, comment or activity.

### Project public link (members and admins)

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/projects/{key}/public-link` | viewer | — | `PublicLink` | `NOT_FOUND` | 3 |
| `PUT /workspaces/{id}/projects/{key}/public-link` | admin | — | `PublicLink` (the same link when it's already on) | `PROJECT_ARCHIVED` | 4 |
| `DELETE /workspaces/{id}/projects/{key}/public-link` | admin | — | `PublicLink` (`enabled: false`) | — | 4 |
| `POST /workspaces/{id}/projects/{key}/public-link/replace` | admin | — | `PublicLink` with a new `url` | `NOT_FOUND` (link is off), `PROJECT_ARCHIVED` | 4 |

### Public (no session)

Every answer carries `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow` and
`Referrer-Policy: no-referrer`, and is rate limited per IP (`SHARE_RATE_LIMITER`, 120 a minute).
A token that is unknown, off, replaced, or whose project or workspace is archived gets `NOT_FOUND`.

| Method and path | Request | Response | Errors | Budget |
|---|---|---|---|---|
| `GET /share/{token}` | — | `{ appName, project: PublicProject, columns: [PublicColumn] }` | `NOT_FOUND` | 1 |
| `GET /share/{token}/columns/{columnId}/tasks?cursor` | — | `{ items: [PublicTask], nextCursor, total? }` (`total` on the first page) | `NOT_FOUND` | 1 |
| `GET /share/{token}/tasks/{ref}` | — | `{ task: PublicTaskDetail }` | `NOT_FOUND` (`details.reason`: `task` when only the task is missing) | 1 |

## Backups (feature 015)

Added by feature 015 ([../../015-ops-backups/contracts/http-api.md](../../015-ops-backups/contracts/http-api.md)).

### Shapes

- **Backup:** `{ id, status: "running" | "complete" | "failed", trigger: "schedule" | "manual",
  startedAt, finishedAt, pieces, bytes, rows, error }`.

### Deployment admins

| Method and path | Request | Response | Errors | Budget |
|---|---|---|---|---|
| `GET /admin/backups` | — | `{ backups: [Backup] (newest 50), databaseBytes, databaseLimitBytes, lastCompleteAt }` | `FORBIDDEN` | 3 |
| `POST /admin/backups` | — | 202 `{ backup }` | `BACKUP_RUNNING` (409) | 3 |
| `GET /admin/backups/{backupId}/download` | — | `application/gzip` stream, `Content-Disposition: attachment` | `NOT_FOUND` (missing or not complete) | 2 |

## Attachments and rich comments (feature 008)

Built so far: files on tasks and comments in built-in storage (User Story 1). Each later phase
adds its rows from [the feature's contract](../../008-attachments-comments/contracts/http-api.md)
when it ships.

### Shapes

- **Attachment:**
  - Fields: `{ id, kind: "file" | "dropbox", name, type, previewType, size, commentId, createdBy,
    createdAt, url }`.
  - `url` is the Dropbox address for `dropbox`, and null for `file`.
  - The content is at `/api/workspaces/{id}/attachments/{attachmentId}/content`.
- **TaskFiles:** `{ files: Attachment[], maxFileBytes, usage: { used, quota } | null }`.
  - Every live, ready attachment of the task, its comments included, newest first.
  - `maxFileBytes` is the largest file the current location takes, so the app refuses a larger
    one before sending it.
  - `usage` is the workspace's built-in usage. It is shown to Admins only, and is null otherwise.

### Files (Members and Admins write; Viewers read)

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/tasks/{ref}/attachments` | viewer | — | `TaskFiles` | `NOT_FOUND` | 3 |
| `POST /workspaces/{id}/tasks/{ref}/attachments?name=&commentId=&type=&draft=` | member | raw file body (`application/octet-stream`, with `Content-Length`) | `Attachment` (201) | `FILE_TOO_LARGE` (413), `STORAGE_QUOTA_EXCEEDED`, `UPLOAD_MISMATCH`, `TASK_ARCHIVED`, `PROJECT_ARCHIVED`, `WORKSPACE_ARCHIVED`, `FORBIDDEN` (someone else's comment), `VALIDATION_FAILED` (`draft=true` with `commentId`) | 5 |
| `POST /workspaces/{id}/tasks/{ref}/attachments/links` | member | `{ url, name?, commentId? }` (a Dropbox link) | `Attachment` (201, `kind: "dropbox"`, `size` null) | `NOT_A_DROPBOX_LINK`, archive errors, `FORBIDDEN` (someone else's comment) | 4 |
| `POST /workspaces/{id}/tasks/{ref}/attachments/uploads` | member | `{ name, size, type?, commentId? }` (connected bucket) | `{ attachment, uploadUrl, headers, expiresAt }` (201) | as above, `FILE_TOO_LARGE` above 5 GB, `VALIDATION_FAILED` (`builtinUpload` on built-in storage) | 4 |
| `POST /workspaces/{id}/attachments/{attachmentId}/complete?draft=` | member (the uploader) | — | `Attachment` | `UPLOAD_MISMATCH` (object deleted), `UPLOAD_MISSING`, `NOT_FOUND`, `STORAGE_UNAVAILABLE` | 5 |
| `GET /workspaces/{id}/attachments/{attachmentId}/content` | viewer | — | the file, with the R4 headers, or 304 | `NOT_FOUND`, `ATTACHMENT_CONTENT_GONE` (410), `STORAGE_UNAVAILABLE` (503) | 3 |
| `DELETE /workspaces/{id}/attachments/{attachmentId}` | uploader or admin | — | 204 | `FORBIDDEN`, archive errors | 5 |

Adding and removing a file each write a change (`attachment.added`, `attachment.removed`) in the
same batch, shown in the task's timeline.

`draft=true` stores a comment-box upload before its comment exists (research R5): unlisted, with no
change, counted against the quota, and purged after 24 hours unless a comment claims it.

A Dropbox link is accepted only as `https` on `www.dropbox.com` or `dropbox.com` under `/s/`,
`/scl/fi/`, `/scl/fo/` or `/sh/`; its name is the one typed or the link's decoded last part. It
uses no quota, has no content route, and is recorded and removed like a file. Its `url` is
returned to people only: a plugin reading the list gets `url: null` (FR-030), and changes,
events and public pages never carry it.

**TaskFiles** also carries `direct`: true while a connected bucket takes new uploads. Then the raw
upload answers `VALIDATION_FAILED` (`directUpload`), and the app uses `…/uploads` (a `pending`
row and a 15-minute presigned PUT with `content-type` signed), PUTs the file to the bucket, then
`…/complete`, which checks the stored size and sniffs the first bytes. A `pending` row shows
nowhere and is purged after 24 hours. Downloads always read from the file's own location.

### Admin -> Files (feature 008, deployment admins)

| Method and path | Request | Response | Errors | Budget |
|---|---|---|---|---|
| `GET /admin/storage` | — | `StorageSettings` | `FORBIDDEN` | 3 |
| `POST /admin/storage/test` | `{ endpoint, region, bucket, accessKeyId, secretAccessKey }` | `{ ok, step: "write" \| "read" \| "delete" \| "cors" \| "auth" \| null, message }` | `UNSAFE_URL` (not https, or a private address) | 1 |
| `PUT /admin/storage` | `{ location?: { kind: "builtin" } \| { kind: "s3", …bucket fields }, maxFileBytes, workspaceQuotaBytes }` | `StorageSettings` | `STORAGE_TEST_FAILED` (`details.step`), `VALIDATION_FAILED` (limit above 100 MB) | 3 |

**StorageSettings:** `{ location: { kind: "builtin" } | { kind: "s3", id, endpoint, region, bucket,
accessKeyId, testedAt, lastError: { refused, message, at } | null }, holds: { files, bytes },
previous: [{ id, endpoint, bucket, files }], maxFileBytes, workspaceQuotaBytes }`. It never carries
the secret key. Saving a bucket runs the test again on the server, encrypts the secret, makes the
bucket current and retires the one it replaces; a retired bucket is deleted by retention once it
holds no file. Audit: `storage.location_changed`, `storage.limits_changed`.

### Comments (feature 008 additions)

- **Comment** gains `attachmentIds` (the comment's live files, oldest first), `parentId` (the
  thread a reply sits under, null for a top-level comment), `resolved: { by, at } | null` and
  `reactions: [{ emoji, userIds }]` (in the order the emoji were first chosen; empty on a deleted
  comment).
- **TimelineEntry**: a top-level comment's entry gains `replies` (oldest first); replies are never
  top-level entries, and paging counts top-level entries only. The timeline page costs 5.
- `POST …/comments` takes `parentId?`: a reply to a reply joins the same top-level comment. The
  parent must be a live comment of the task (`NOT_FOUND` otherwise, also for a deleted thread).
  A reply reopens a resolved thread, and its `comment.created` change carries `parentId` and
  `parentAuthorId`. The thread's author is notified with the reason `reply`, unless they wrote
  it or are mentioned in it. A reply's notification link loads the timeline down to its thread.
- `POST /workspaces/{id}/tasks/{ref}/comments` takes `attachmentIds?` (at most 20): the caller's
  drafts on this task, younger than 24 hours. The comment, the claim and one `attachment.added`
  per file are one batch; any draft that can't be claimed refuses the whole comment with
  `VALIDATION_FAILED` (`reason: "attachmentsUnavailable"`). Budget 4.
- `DELETE /workspaces/{id}/comments/{commentId}` also removes the comment's files, with one
  `attachment.removed` each and their bytes released, and its reactions. Replies stay under the
  deleted comment's placeholder. Budget 4.
- Public pages (014) show an attached image in a description as "Image", and any other image as
  its alt text.

### Reactions and resolved threads (feature 008)

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `PUT /workspaces/{id}/comments/{commentId}/reactions/{emoji}` | member | the emoji percent-encoded in the path, one of 👍 👎 😄 🎉 ❤️ 👀 | `{ reactions }` | `VALIDATION_FAILED` (not one of the six), `COMMENT_DELETED`, archive errors, `NOT_FOUND` | 3 |
| `DELETE /workspaces/{id}/comments/{commentId}/reactions/{emoji}` | member | — | `{ reactions }` | as above | 3 |
| `PUT /workspaces/{id}/comments/{commentId}/resolved` | member | — | `{ comment }` | `VALIDATION_FAILED` (`reply`), `COMMENT_DELETED`, archive errors | 3 |
| `DELETE /workspaces/{id}/comments/{commentId}/resolved` | member | — | `{ comment }` | as above | 3 |

Repeating either write changes nothing. Reactions write no change and notify nobody; live viewers
get `COMMENT_REACTED`. Resolving and reopening write the hidden changes `comment.resolved` and
`comment.reopened` (not listed in timelines) and send `THREAD_RESOLVED`. Plugin tokens can't call
these four.

### Task references (feature 008)

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/task-refs?refs=ONB-7,ONB-9` | viewer (plugins: `tasks:read`) | at most 50 distinct references | `{ refs: TaskRef[] }` | `VALIDATION_FAILED` (not a reference, more than 50) | 3 |

**TaskRef:** `{ ref, title, status: { name, category } }`. Only live tasks of this workspace come
back (not archived, not in an archived project); any other reference is left out and stays plain
text.

## MCP (feature 013)

Added by feature 013 ([../../013-mcp-server/contracts/http-api.md](../../013-mcp-server/contracts/http-api.md)); the MCP endpoint itself is in [../../013-mcp-server/contracts/mcp.md](../../013-mcp-server/contracts/mcp.md).

These routes are closed to plugin tokens and to MCP
(`PLUGIN_ROUTE_SCOPES` and `MCP_ROUTES`).

**MCP tokens and `/api/*`:** an MCP access token is valid only at `/mcp` (its audience). A
bearer on `/api/*` that isn't a plugin token answers 401 `UNAUTHENTICATED`.

#### Shapes

- **McpClient:** `{ clientId, name, redirectHost, connectedAt }`. `name` is cleaned and cut to
  40 characters (research R10).

#### Connected apps (the person's own)

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /me/mcp-clients` | Signed in | – | `{ clients: McpClient[] }` | – | 2 |
| `DELETE /me/mcp-clients/{clientId}` | Signed in, own consent | – | 204 | 404 | 2 (one batch: consent, access and refresh tokens) |

#### Consent page support

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /me/oauth/consent?client_id=` | Signed in | – | `{ name, redirectHost }` | 404 unknown client, 403 `NO_WORKSPACE` | 2 |

The consent page then calls the provider's consent endpoint (`/api/auth/oauth2/consent`) with
`accept`. A `before` hook on that endpoint refuses a person with no workspace (`NO_WORKSPACE`).

#### Activity (unchanged)

Changes made through MCP carry `via: "mcp"`, which every activity, notification, plugin-event
and webhook shape already has.

#### New error codes

| Code | HTTP | Sentence (English source) |
|---|---|---|
| `MCP_NOT_AVAILABLE` | 403 | "AI clients can't do this. Use the app." |
| `NO_WORKSPACE` | 403 | "You aren't a member of any workspace yet, so an AI client would have nothing to work with." |

## Live channel

`GET /ws/user` upgrades to a WebSocket. Feature 003 adds `GET /ws/project/{workspaceId}/{projectId}` (budget 3). See [live-channel.md](./live-channel.md).

### Plugin events (feature 008)

- `attachment.added` and `attachment.removed` fire, with data `{ taskId, attachmentId, commentId }`
  (IDs only). A comment's drafts fire when the comment is posted; a comment's files fire
  `attachment.removed` when it's deleted.
- `comment.created` data gains `parentId` (null for a top-level comment).
- Event details gain `attachment: { id, kind, name, size, type }` with `tasks:read`.
- The webhooks plugin subscribes to both and adds the same `attachment` block to its payload.
