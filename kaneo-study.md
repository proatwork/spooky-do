# Kaneo: a study for building a competing PM tool

- **Researched:** 2026-11-27
- **Repo:** https://github.com/usekaneo/kaneo
- **Commit read:** `e46680d28a00be1173922ad065ca69243e30ab31` (2026-11-23, "docs: update sponsors"), root `package.json` version `2.50.0`
- **Method:** shallow clone, read the source directly. Nothing from the clone was installed or run. Repo stats came from the public GitHub REST API. Every source link points at `https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/<path>#L<line>`. Claims marked "inference" or "unverified" were not confirmed in code. Three parallel read-only sub-agents covered parts of the clone, and I spot-checked their key claims against the files.

## TL;DR

- **What Kaneo is.** An MIT-licensed, self-hostable kanban/list/calendar/Gantt project tool. It has a paid cloud ($4/mo single-user, $5/user/mo team, from $299/mo for a managed instance) built from the **same codebase with no feature tiers**. About 9.9k stars, about 4.2k commits since 2024-12-31, v2.50.0. Two maintainers wrote about 55% of the commits.
- **Stack.** pnpm + **Vite+** (Oxlint/oxfmt) monorepo. **Hono + zod-openapi + Drizzle + PostgreSQL + better-auth** API on Node 24. **React 19 SPA** with TanStack Router/Query, a typed Hono RPC client, zustand, Base UI/shadcn, Tailwind v4, dnd-kit, and Tiptap storing **Markdown**. WebSockets with optional Redis fan-out. In-process cron with Postgres leases. S3 for files, SMTP for email. Also ships an Expo iOS app, an Effect-based CLI, and an MCP server.
- **Features.** Workspaces, projects, and tasks. Custom columns, priorities, a single assignee, labels, start/due dates, recurrence, custom fields, subtasks/blocks/related relations, time entries, and comments with mentions. Notifications go out by email, ntfy, Gotify, or webhook. Also: ILIKE search, public projects, iCal feeds, two-way GitHub/Gitea/GitLab issue sync with "git event → column" rules, outbound Slack/Discord/Mattermost/Telegram/webhooks, and importers for Linear, Jira, Trello, Plane, PLANKA, and Kaneo. There's a full instance-admin panel, 21 locales, a REST/OpenAPI API, and **42 MCP tools served over its own OAuth 2.1**. It has **no built-in AI**.
- **Engineering highlights.**
  - One zod route definition drives validation, the OpenAPI spec, and end-to-end client types.
  - A single auth model covers cookies, bearer tokens, API keys, device flow, and MCP OAuth.
  - Self-hosting is one container plus Postgres.
  - Authorization and tenant isolation get serious integration testing.
- **Gaps and openings.**
  - **Data model:** one assignee, no sprints/estimates/saved views/reporting, labels copied per task instead of joined, integer positions, project-scoped custom fields.
  - **Platform:** no CRDT co-editing, no full-text search, no general automation engine, no mobile push, no SAML/SCIM/2FA, auth rate-limiting off when self-hosted.
  - **AI:** none in the product itself.
- **Verdict.** Borrow the API-contract and auth plumbing. Don't copy the data-model shortcuts. Compete on depth (planning, reporting, automation) and built-in AI, not on simplicity. Simplicity is Kaneo's home turf. Section 6 has the details.

## 1. What it is

**Positioning.** The tagline is "Project management that doesn't become the project." Kaneo is a deliberately small, MIT-licensed kanban/list tool for teams, with Git-provider sync and an AI-assistant (MCP) surface ([README.md#L29-L44](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/README.md#L29-L44)). Its own comparison pages pitch three things against Linear, Plane, ClickUp and others:
- MIT license, compared with proprietary or AGPL competitors.
- One edition with no commercial tier, and SSO free on every build.
- One container plus Postgres.

Those same pages openly concede what it lacks: cycles, triage, modules ([apps/site/lib/comparisons/plane.ts#L14-L57](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/site/lib/comparisons/plane.ts#L14-L57), [linear.ts#L15-L51](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/site/lib/comparisons/linear.ts#L15-L51)). The site keeps 24 such comparisons: 13 SaaS and 11 OSS ([apps/site/lib/comparisons/index.ts#L30-L55](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/site/lib/comparisons/index.ts#L30-L55)).

**License.** MIT ([LICENSE](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/LICENSE); GitHub API `license.spdx_id = MIT`). No CLA or open-core split was found. Billing code ships in the same MIT repo and turns itself off unless `KANEO_CLOUD=true` ([apps/api/src/billing/config.ts#L18-L20](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/billing/config.ts#L18-L20)).

**Hosted vs self-hosted.**

| Offering | Price / terms | Source |
|---|---|---|
| Self-hosted | Free. Same build, no feature gating. | [billing/config.ts#L18-L20](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/billing/config.ts#L18-L20) |
| Cloud Personal (cloud.kaneo.app) | $4/mo or $40/yr | [apps/site/components/landing/pricing-plans.tsx#L13-L92](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/site/components/landing/pricing-plans.tsx#L13-L92) |
| Cloud Team | $5/user/mo or $50/user/yr | same |
| Managed dedicated instance | From $299/mo flat | same |

More on the commercial side:
- **Trial.** 14 days, no card required. When it lapses the workspace goes read-only: task, project and import writes return HTTP 402 ([billing/controllers/require-entitlement.ts#L11-L25](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/billing/controllers/require-entitlement.ts#L11-L25)).
- **Merchant of record.** Creem.
- **EU hosting** is claimed on the site ([linear.ts#L18-L21](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/site/lib/comparisons/linear.ts#L18-L21)). I did not verify it.
- **Mobile.** The iOS app is free on Cloud. Connecting it to a self-hosted server costs a one-time $9.99 RevenueCat unlock (`self_hosted` entitlement) ([apps/mobile/src/lib/purchases.ts#L9-L32](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/mobile/src/lib/purchases.ts#L9-L32), [apps/docs/core/functional/mobile-app.mdx#L16-L28](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/docs/core/functional/mobile-app.mdx#L16-L28)).

**Maturity and activity.** Figures are from the GitHub REST API on 2026-11-27 unless a file is cited.

| Metric | Value |
|---|---|
| Repo created | 2024-12-31 |
| Stars / forks | 9,910 / 975 |
| Open issues | 62, plus about 43 open PRs (the API's `open_issues_count` of 105 counts both) |
| Commits | about 4,200 on `main` |
| Commits in the last 52 weeks | 2,736 |
| Contributors | 132, bots included |
| Top committers | `andrejsshell` 1,371 (the founder; GitHub Sponsors goes to this account), `tinsever` 930, dependabot 644, `randoneering` 323, github-actions 294. Next human: 108. |
| Current version | 2.50.0 ([package.json](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/package.json)) |

How to read those numbers:
- **Bus factor.** Two people wrote about 55% of all commits. That is my inference from the contributor counts, but it is a real bus-factor signal.
- **Version numbers.** Releases are triggered by hand (`workflow_dispatch`, [.github/workflows/release.yml#L6-L23](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/.github/workflows/release.yml#L6-L23)). semantic-release then derives the bump from conventional commits, so almost every release is a minor ([release.config.js](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/release.config.js)). A maintainer cut eight releases on 2026-10-12 alone. "v2.50" therefore means frequent small drops, not 50 big ones.
- **Release history.** The last 100 GitHub releases span 2026-07-16 (v2.9.2) to 2026-11-19 (v2.50.0).
- **Weekly commit pace.** Peaks of 199 and 203 commits in late September and early October 2026. Then 28, 21 and 6 in November. The week of 2026-11-22 shows 1 commit, but that week is partial.
- **Is it slowing?** November is quieter, but four weeks of data is too little to call a trend.

**History** ([CHANGELOG.md](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/CHANGELOG.md)). Version headers stop at v2.22.0 (2026-08-21). After that, the custom notes generator emits sections without version numbers, so later items aren't pinned to a version ([scripts/release/notes.mjs#L155-L161](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/scripts/release/notes.mjs#L155-L161)).

| Version | Date | Milestone |
|---|---|---|
| v0.1.0 | 2025-02-22 | First changelog entry ([CHANGELOG.md#L2792](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/CHANGELOG.md#L2792)) |
| 0.4.0 | 2025 | Time tracking |
| **v1.0.0** | 2025-06-20 | **Migrated from SQLite to PostgreSQL** ([#L2636-L2656](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/CHANGELOG.md#L2636-L2656)). 1.0.1 added the GitHub integration. |
| **v2.0.0** | 2025-10-23 | Moved to **better-auth**, added onboarding ([#L2428-L2439](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/CHANGELOG.md#L2428-L2439)) |
| 2.0.8 to 2.7.x | late 2025 to 2026 | Custom OIDC; column management; image uploads; subtasks and relations; Gantt; Slack, Discord and webhooks; Gitea and Telegram; **MCP and device flow** (2.6); **all-in-one image** (2.7.0); **WebSockets and Redis** (2.7.1); Helm chart (2.7.8) |
| 2.9.9 to 2.21 | 2026 | Sentry; **Creem billing** (2.10.0); stateless MCP (2.17); PLANKA import CLI; month calendar (2.21) |
| after 2.22, version unpinned | 2026-08 to 11 | Custom fields, Mattermost, instance user admin, GitLab, **CLI**, in-app importers (Jira and others), **Expo mobile app**, admin audit log, time tracking from task details |

Read off the history, the product went from a SQLite hobby kanban to a multi-surface product (web, iOS, CLI, MCP) with a paid cloud in about 21 months. Most of the integration surface landed in the last year.


## 2. Features

The official docs nav ([apps/docs/docs.json#L49-L216](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/docs/docs.json#L49-L216), Mintlify) works as a feature inventory. Everything below is **shipped** unless marked otherwise.

| Area | What exists | Source |
|---|---|---|
| Hierarchy | Instance, then workspace, then project, then task. Labels are workspace-wide. Projects can be archived, reordered, and given an icon and a background image. | [apps/docs/index.mdx#L28-L30](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/docs/index.mdx#L28-L30), [schema.ts#L500-L538](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L500-L538) |
| Task fields | Title; Markdown description; status (column); priority (`no-priority`, low, medium, high, urgent); **single** assignee; labels; start and due dates; recurrence; custom fields; attachments; per-project sequential number, so `PROJ-42` style ticket IDs work (`/$workspaceSlug/task/$ticketId` route). | [components/task/properties/properties-rail.tsx#L55-L172](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/components/task/properties/properties-rail.tsx#L55-L172), [task/validate-task-fields.ts#L224-L230](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/task/validate-task-fields.ts#L224-L230) |
| Statuses / columns | Per-project custom columns with name, icon, color, order and a "final" (done) flag. A column that still has tasks can't be deleted. `planned` (backlog) and `archived` are virtual statuses outside the board. | [apps/docs/.../configure-workflows.mdx#L8-L19](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/docs/core/functional/configure-workflows.mdx#L8-L19) |
| Views | Board, List, Calendar (month) and Gantt (drag and resize bars), plus a separate Backlog. Workspace-level views: Home (week strip, up next, activity), My tasks, Inbox. **No table/spreadsheet view.** I didn't find one and it isn't in the layout type, so treat that as unverified. | [apps/web/src/store/user-preferences.ts#L11](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/store/user-preferences.ts#L11), [components/gantt/gantt-task-bar.tsx#L12-L67](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/components/gantt/gantt-task-bar.tsx#L12-L67) |
| Filter / sort | Filter on status, assignee, priority, labels, due date and custom fields, each with is / is not. Filters persist per project. Sort by position, created, priority, due, title or number. **No user-selectable group-by** (unverified); the list groups by column. **No saved views.** | [apps/web/src/lib/sort-tasks.ts#L3-L9](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/lib/sort-tasks.ts#L3-L9) |
| Bulk actions | Assign, label, set due date, move to backlog or board, archive, delete, with range-select and keyboard | [components/bulk-selection/use-bulk-actions.ts#L95-L160](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/components/bulk-selection/use-bulk-actions.ts#L95-L160) |
| Subtasks / relations | Subtasks are `task_relation` rows of type `subtask`. Other relation types: `blocks` and `related`. A subtask has its own status and assignee. Nested subtasks on the board are an open request (#1170). | [task-relation/schema.ts#L12](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/task-relation/schema.ts#L12) |
| Recurrence | Daily, weekly, monthly or yearly, every 1 to 99 units, optional weekdays, time zone aware. The next instance is spawned when the current one reaches a final column. | [task/recurrence/schema.ts](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/task/recurrence/schema.ts) |
| Custom fields | Per project: text, number, date, dropdown, multiselect, boolean. Optional required flag plus a default. Retired options can be hidden. | [custom-field/schema.ts#L15-L22](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/custom-field/schema.ts#L15-L22) |
| Comments | Flat, Markdown, @mentions (which notify). **No threads or reactions** found. | [components/activity/comment-editor.tsx#L35-L37](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/components/activity/comment-editor.tsx#L35-L37) |
| Activity log | Per-task timeline. Entries are written synchronously inside task mutations and also by event subscribers. GitHub/GitLab events appear with an external author. | [task/controllers/task-mutation-effects.ts#L35-L182](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/task/controllers/task-mutation-effects.ts#L35-L182), [activity/index.ts#L237-L340](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/activity/index.ts#L237-L340) |
| Time tracking | Start/stop timer and manual entries per task. Exposed in the CLI (`kaneo time start/stop/log`) and MCP. **No timesheet or report view** found (unverified). Issue #642 "Time tracking support" is still open. | [components/task/task-time-tracking.tsx#L111-L192](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/components/task/task-time-tracking.tsx#L111-L192) |
| Notifications | In-app inbox, pushed live over WebSocket. Personal delivery channels: **email, ntfy, Gotify, signed personal webhook**, with per-workspace and per-project rules. Events: assignment, status change, comment, mention, task created, time entry, due-date reminder (default 24h lead), overdue. Channel secrets are encrypted at rest. **No mobile push.** The iOS app polls in the background roughly every 15 minutes. | [notification-preferences/delivery.ts#L101-L188](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/notification-preferences/delivery.ts#L101-L188), [notification-preferences/secrets.ts#L16-L30](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/notification-preferences/secrets.ts#L16-L30), [apps/mobile/src/lib/background.ts#L13-L16](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/mobile/src/lib/background.ts#L13-L16) |
| Search | Global search over tasks, projects, workspaces, comments and activity, opened with `mod+k` / `/`. Implemented as escaped `ILIKE`. **No full-text index.** | [search/controllers/global-search.ts#L207-L385](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/search/controllers/global-search.ts#L207-L385) |
| Calendar feed | Per-project tokenized iCal URL, filterable by label | [calendar-feed/ical.ts#L62-L138](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/calendar-feed/ical.ts#L62-L138) |
| Members, roles, invites | Workspace roles Owner, Admin, Member and Viewer. Custom roles via better-auth dynamic access control (up to 25 per workspace). **Per-member project restriction**: all projects, or a selected list; invitations can carry that scope. Ownership transfer. Teams exist in the schema (better-auth teams, max 10), but I found no team UI (unverified). | [packages/permissions/src/index.ts#L9-L84](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/packages/permissions/src/index.ts#L9-L84), [apps/api/src/auth.ts#L471-L545](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/auth.ts#L471-L545) |
| Instance admin | Users (create, ban/deactivate, sessions, API keys, verification), workspaces (archive, restore, transfer), custom instance roles from 16 permissions, audit log, system status, test email, signed audit webhooks, toggles for registration, email verification and per-integration enablement. The first non-anonymous user becomes instance admin. | [packages/permissions/src/instance.ts#L4-L38](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/packages/permissions/src/instance.ts#L4-L38), [auth.ts#L844-L856](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/auth.ts#L844-L856) |
| Auth methods | Email+password; magic link; email OTP (needs SMTP); **GitHub, Google, Discord** OAuth; **one generic OIDC/OAuth2 provider** (`CUSTOM_OAUTH_*`, with PKCE, auto-login and OIDC back-channel logout); anonymous **guest** access: on by default whenever registration is enabled and the login form isn't disabled; turned off with `DISABLE_GUEST_ACCESS=true` ([utils/get-settings.ts#L56-L60](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/utils/get-settings.ts#L56-L60)); API keys (`x-api-key` or Bearer); device-code flow for CLI and MCP; Cloudflare Turnstile captcha. **No 2FA/TOTP, no passkeys, no SAML, no SCIM.** A grep for `twoFactor|passkey|saml|scim` across `apps/api/src`, `apps/web/src` and `packages/*/src` returns nothing. | [apps/api/src/auth.ts#L360-L758](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/auth.ts#L360-L758) |
| Git integrations | **GitHub** (as a GitHub App), **Gitea**, **GitLab** (self-hosted URL plus token). Two-way issue ↔ task sync, label-based sync-scope rules, PR/branch links, issue import. **Workflow rules** map a git event (`branch_push`, `pr_opened`, `pr_merged`, `issue_opened/closed/reopened`) to a target column. That's all the automation there is; there's no general rule engine. One integration of each type per project (multi-repo is open request #791). | [workflow-rule/schema.ts#L7-L20](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/workflow-rule/schema.ts#L7-L20), [plugins/github/utils/github-app.ts#L20-L46](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/plugins/github/utils/github-app.ts#L20-L46) |
| Chat / webhooks | Outbound only: Slack, Discord, Mattermost (incoming webhooks), Telegram (bot), and a generic HMAC-signed project webhook for 11 task events. Private-network destinations are blocked by default (SSRF guard). | [plugins/generic-webhook/index.ts#L1-L20](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/plugins/generic-webhook/index.ts#L1-L20), [utils/assert-public-destination.ts#L133](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/utils/assert-public-destination.ts#L133) |
| Import / export | Server-side importers for **Linear, Jira, Trello, Plane, PLANKA, and another Kaneo instance**. Credentials are not stored. There's also a standalone `@kaneo/planka-import` CLI. Export is **per-project JSON only**, round-trippable via the JSON import. No CSV and no workspace-wide export (unverified). | [apps/api/src/import/schema.ts#L21-L114](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/import/schema.ts#L21-L114), [task/index.ts#L453-L476](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/task/index.ts#L453-L476) |
| Public projects | A read-only public link to a project, as board or list, plus public task pages | [apps/api/src/index.ts#L339-L441](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/index.ts#L339-L441) |
| API / CLI / MCP | REST API with a generated OpenAPI 3.1 spec (201 paths, 262 operations). **`@kaneo/cli`** (v0.1.1, Effect-based, about 41k LOC) covers nearly the whole API, plus `kaneo api` passthrough. **MCP** has 42 tools, shipped two ways: a hosted Streamable-HTTP endpoint `/api/mcp`, where Kaneo acts as its **own OAuth 2.1 authorization server** with dynamic client registration and PKCE, and the npm stdio server `@kaneo/mcp` v0.1.14. | [apps/docs/openapi.json](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/docs/openapi.json), [packages/mcp/src/tools/register.ts#L67-L965](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/packages/mcp/src/tools/register.ts#L67-L965), [apps/api/src/mcp/index.ts#L103-L345](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/mcp/index.ts#L103-L345) |
| AI features | **None built in.** No LLM calls, embeddings or summarisation. The AI story is entirely "bring your own assistant via MCP". | grep for openai/anthropic/embedding across `apps/` and `packages/`: no product hits |
| i18n | 21 locales, loaded lazily. A CI check (`pnpm i18n:check`) keeps keys in sync. Email templates are localised in only 5 languages. | [i18n/resources.ts#L1-L78](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/i18n/resources.ts#L1-L78), [package.json](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/package.json) |
| Theming | Light, dark or system (default dark), compact mode, card-field toggles, per-project background image. No custom theme builder. | [apps/web/src/store/user-preferences.ts](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/store/user-preferences.ts) |
| Keyboard | Large shortcut catalog: g-sequences, `c` create, j/k, `x` select, relation chords, copy branch name, `?` help | [apps/web/src/lib/shortcuts/catalog.ts#L31-L189](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/lib/shortcuts/catalog.ts#L31-L189) |
| Mobile | iOS app (Expo SDK 58 / React Native 0.88) with boards, task detail, my tasks, inbox, search and settings. Android is "coming soon". | [apps/docs/core/functional/mobile-app.mdx#L6](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/docs/core/functional/mobile-app.mdx#L6) |

**Roadmap.**
- The only explicit "coming soon" in the docs is the Android app.
- The public roadmap lives in a Kaneo public project linked from the site nav ([apps/site/components/landing/navbar.tsx#L53-L56](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/site/components/landing/navbar.tsx#L53-L56)), plus feedback.kaneo.app. I did not fetch either.
- Open feature requests with traction:

| Issue | Request | Comments | Reactions |
|---|---|---|---|
| #642 | Time tracking | 9 | 11 |
| #314 | User management / admin menu, likely largely shipped by the admin panel (inference) | 7 | 15 |
| #1170 | Nested subtasks on the board | 5 | 12 |
| #1334 | Multiple assignees | 5 | 8 |
| #1637 | Local (non-S3) storage | 4 | 6 |
| #548 | Shared board configurations across projects | 5 | 3 |
| #1959 | Workspace-wide board | 4 | 2 |

## 3. Architecture

### 3.1 Monorepo

The monorepo uses **pnpm 12 workspaces** (`packages/**`, `apps/**`) with a pnpm `catalog`, and **Vite+ (`vp`, VoidZero's unified toolchain)** as the task runner, linter and formatter. It does not use Turborepo or Nx. Root scripts are `vp run -r build|test|typecheck`, `vp check` (lint) and `vp fmt` ([package.json](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/package.json), [pnpm-workspace.yaml](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/pnpm-workspace.yaml)). The toolchain is unusually bleeding-edge: Node ≥24.15, TypeScript 7.0, Vitest 5, React 19.3 with the React Compiler, and a security-motivated `minimumReleaseAgeExclude` list in pnpm.

| Path | Role | Size (TS/TSX lines, test files) |
|---|---|---|
| `apps/api` | Hono REST + WebSocket API, auth, jobs, integrations, MCP endpoint. Also exports `AppType` for the typed client. | 83k lines, 66 unit tests |
| `apps/web` | React SPA (Vite), served by nginx in production | 142k lines, 380 tests |
| `apps/mobile` | Expo / React Native iOS app | 20k lines, 13 tests |
| `apps/site` | Next.js 16 marketing site (pricing, comparisons, guides) | n/a |
| `apps/docs` | Mintlify docs + exported `openapi.json` | n/a |
| `packages/cli` | `@kaneo/cli` (npm), built on Effect 4 | 41k lines, 179 tests |
| `packages/mcp` | `@kaneo/mcp` stdio MCP server; tool registry reused by the API | 3.7k lines |
| `packages/editor` | Shared Tiptap extension set for web and mobile (Markdown in/out) | 1k lines |
| `packages/email` | react-email templates + nodemailer SMTP sender | 4.3k lines |
| `packages/importers` | Linear/Jira/Trello/Plane/PLANKA/Kaneo source adapters | 14k lines |
| `packages/permissions` | better-auth access-control statements, default roles, instance permissions, UI capability bundles | 0.4k lines |
| `packages/planka-import` | Standalone PLANKA → Kaneo migration CLI (npm) | n/a |
| `packages/libs` | The typed Hono RPC client (`hc<AppType>`) shared by clients | n/a |
| `packages/typescript-config` | Shared tsconfig | n/a |
| `tests/` | API integration (`tests/api-integration`), API tests, Playwright e2e, BrowserStack | 78k lines, 343 test files |
| `charts/kaneo`, `compose*.yml`, `Dockerfile.kaneo`, `deploy/` | Deployment | see §4 |

Line counts are from `find … | wc -l` on the clone and exclude `routeTree.gen.ts`.

### 3.2 Tech stack

| Layer | Choice | Source |
|---|---|---|
| Runtime | Node 24 (Alpine image) | [apps/api/Dockerfile#L2](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/Dockerfile#L2) |
| HTTP | **Hono 4** on `@hono/node-server`; `@hono/node-ws` for WebSockets | [apps/api/src/index.ts#L9-L11](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/index.ts#L9-L11) |
| API contract | `@hono/zod-openapi` (`OpenAPIHono`). Every route is declared with a zod schema, and the OpenAPI 3.1 spec is generated at `GET /api/openapi` and exported to the docs. | [apps/api/src/openapi.ts#L26-L28](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/openapi.ts#L26-L28), [index.ts#L652-L723](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/index.ts#L652-L723) |
| Validation | **zod 4** for routes, MCP and sync rules; **valibot** for integration-plugin configs and Redis payloads. Two validators in one codebase. | [plugins/slack/config.ts#L1-L30](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/plugins/slack/config.ts#L1-L30) |
| ORM / DB | **Drizzle 0.45** on `pg`, PostgreSQL only (docs target PG 18) | [database/index.ts#L1-L3](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/index.ts#L1-L3) |
| Auth | **better-auth 1.7** with plugins anonymous, magicLink, emailOTP, organization (renamed to workspace), genericOAuth, bearer, apiKey, deviceAuthorization, admin, openAPI, lastLoginMethod; bcryptjs for passwords | [apps/api/src/auth.ts#L407-L758](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/auth.ts#L407-L758) |
| Jobs | **croner** in-process cron + DB lease; a 1s interval worker for audit webhooks | [scheduler/index.ts#L51-L99](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/scheduler/index.ts#L51-L99) |
| Realtime | Native WebSockets; in-memory event bus; **optional Redis** pub/sub for multi-replica fan-out (ioredis; Sentinel/Cluster supported) | [redis/index.ts#L8-L121](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/redis/index.ts#L8-L121) |
| Storage | S3-compatible (AWS SDK v3), presigned uploads, downloads proxied through the API with access checks; avatars in Postgres `bytea` | [storage/s3.ts#L24-L190](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/storage/s3.ts#L24-L190) |
| Email | nodemailer SMTP + react-email | [packages/email/src/smtp-config.ts#L41-L72](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/packages/email/src/smtp-config.ts#L41-L72) |
| Billing | Creem (cloud only) | [billing/config.ts](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/billing/config.ts) |
| Observability | Sentry (API + web), with PII collection off; cron check-ins | [apps/api/src/instrument.ts#L11-L40](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/instrument.ts#L11-L40) |
| Web framework | **React 19.3** SPA, Vite (via Vite+), **React Compiler** on | [apps/web/vite.config.ts#L2-L56](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/vite.config.ts#L2-L56) |
| Router | **TanStack Router**, file-based, auto code-splitting, intent preload | [apps/web/src/main.tsx#L48-L57](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/main.tsx#L48-L57) |
| Server state | **TanStack Query 5** + typed **Hono RPC client** (`hc<AppType>`): end-to-end types with no codegen | [packages/libs/src/hono.ts#L3-L31](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/packages/libs/src/hono.ts#L3-L31) |
| Client state | **zustand** (persisted prefs, bulk selection, current project); immer only for optimistic reorder | [apps/web/src/store/](https://github.com/usekaneo/kaneo/tree/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/store) |
| UI kit | shadcn-style (new-york/zinc) built on **Base UI** (`@base-ui/react`, ~44 components) with a few Radix leftovers; sonner toasts; lucide icons; Geist font | [apps/web/components.json#L1-L24](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/components.json#L1-L24) |
| Styling | **Tailwind CSS v4** (`@tailwindcss/vite`, `@theme inline`) | [apps/web/src/index.css#L1-L339](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/index.css#L1-L339) |
| Drag and drop | **dnd-kit** (core/sortable) for board, list, backlog, column/field ordering and sidebar projects | [components/kanban-board/index.tsx#L328](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/components/kanban-board/index.tsx#L328) |
| Virtualization | `@tanstack/react-virtual`, kanban column card lists only | [kanban-board/column/virtual-card-list.tsx#L33](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/components/kanban-board/column/virtual-card-list.tsx#L33) |
| Editor | **Tiptap 3** + shared `@kaneo/editor`; content is **stored as Markdown** (`getMarkdown()`), with mentions, tables, task lists, images, mermaid and shiki/lowlight code | [components/task/task-description.tsx#L124-L627](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/components/task/task-description.tsx#L124-L627) |
| Forms | react-hook-form + `standardSchemaResolver` over zod 4 | [settings/api-keys/create-api-key-dialog.tsx#L72](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/components/settings/api-keys/create-api-key-dialog.tsx#L72) |
| Command palette | Custom, on Base UI Dialog + Autocomplete (`cmdk` is a declared dependency but is never imported) | [components/ui/command.tsx#L3-L16](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/components/ui/command.tsx#L3-L16) |
| Mobile | Expo 58, expo-router, RN 0.88, TanStack Query; the Tiptap editor runs in an Expo `"use dom"` component | [apps/mobile/src/features/task/rich-editor/rich-editor-dom.tsx#L1-L3](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/mobile/src/features/task/rich-editor/rich-editor-dom.tsx#L1-L3) |
| Marketing / docs | Next.js 16 / Mintlify | [apps/site/package.json](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/site/package.json), [apps/docs/docs.json](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/docs/docs.json) |

### 3.3 API design

- **Style.** Resource-oriented REST over JSON, mounted under `/api`. The `/auth/*` catch-all goes to better-auth. Routers are mounted in this order ([apps/api/src/index.ts#L313-L977](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/index.ts#L313-L977)):
  1. **Public routes:** health, instance status, public project, calendar feed `.ics`, inbound GitHub/Gitea/GitLab webhooks, OIDC back-channel logout, asset/avatar streaming, `/config`, `/openapi`.
  2. **MCP and OAuth well-known routes.**
  3. **A global `authenticateApiRequest` middleware.** It resolves an API key, then a bearer session token, then the session cookie ([utils/authenticate-api-request.ts#L90-L138](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/utils/authenticate-api-request.ts#L90-L138)).
  4. **Authenticated resource routers:** `/project`, `/task`, `/column`, `/label`, `/comment`, `/activity`, `/time-entry`, `/task-relation`, `/custom-field`, `/workflow-rule`, `/external-link`, `/notification[-preferences]`, `/search`, `/import`, `/invitation`, `/workspace`, `/user`, `/admin`, `/billing`, `/oauth`, `/integration-sync`, and the eight `/*-integration` routers.
  5. **WebSocket routes:** `/ws/user` and `/ws/:projectId`.
- **Route URLs.** Routes are flat, not nested. Examples: `/task/{id}`, `/task/export/{projectId}`, `/column/{projectId}`.
- **Authorization.** Each route declares how to resolve its workspace (`workspaceAccess.fromParam/fromTask/fromProject…`). It then checks `requireWorkspacePermission({...})`: instance admin first, then the API key's scopes, then the stored role permissions. On billed Cloud, `requireEntitlement` runs as well ([utils/workspace-access-middleware.ts#L350-L439](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/utils/workspace-access-middleware.ts#L350-L439), [utils/require-workspace-permission.ts#L44-L91](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/utils/require-workspace-permission.ts#L44-L91)). Per-project restriction is enforced in SQL by `projectAccessCondition` ([project-access/project-access-condition.ts#L7-L33](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/project-access/project-access-condition.ts#L7-L33)).
- **Types and spec.** `AppType` is exported from the API ([index.ts#L1166-L1200](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/index.ts#L1166-L1200)). The web app, mobile app and CLI consume it through `hc<AppType>`. The OpenAPI document is generated at runtime, injects 401 and 429 responses on secured routes, and hides the cloud billing routes. `pnpm openapi:check` in CI catches drift between the code and `apps/docs/openapi.json`.
- **Errors and rate limits.**
  - Errors come back as `{message, code, issues?, missingPermissions?}`, and only 5xx errors go to Sentry ([errors/api-error-schema.ts#L3-L30](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/errors/api-error-schema.ts#L3-L30)).
  - API keys are rate-limited to 100 requests per minute.
  - better-auth's own rate limiter is **enabled only on Cloud** (`KANEO_CLOUD=true`). Self-hosters get no auth rate limiting unless they add it at the proxy ([auth.ts#L739-L786](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/auth.ts#L739-L786)).

### 3.4 Realtime, jobs, storage, auth flow

- **Realtime: WebSockets, invalidation-first.**
  - Mutations emit on an in-process `EventEmitter`. `AsyncLocalStorage` carries the initiator so the originating browser window, identified by `X-Kaneo-Window-Id`, is excluded from the echo ([events/index.ts#L1-L48](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/events/index.ts#L1-L48)).
  - The WS layer broadcasts typed messages such as `TASK_CREATED`, `TASK_MOVED`, `TASKS_REORDERED`, `COMMENT_UPDATED` and `NOTIFICATION_CREATED`, plus revocation messages (`USER_ACCESS_REVOKED`, `SESSIONS_ENDED`…) that kick clients off immediately ([ws/index.ts#L408-L642](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/ws/index.ts#L408-L642)).
  - The client mostly calls `invalidateQueries`, with a few direct `setQueryData` patches. It sends keepalive pings to survive Cloudflare's 100 s idle timeout ([apps/web/src/hooks/use-project-websocket.ts#L26-L622](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/src/hooks/use-project-websocket.ts#L26-L622)).
  - There is no CRDT and no collaborative editing. Descriptions save through a debounced queue, so the last write wins. Open bug #2194 reports that a title edit triggers a change for every keystroke.
- **Background jobs.** Croner jobs run in the API process. Each is wrapped in a Sentry cron monitor and guarded by a Postgres lease (`job_lease`), so only one replica runs it ([scheduler/leader-lock.ts#L11-L40](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/scheduler/leader-lock.ts#L11-L40)). There is no external queue such as BullMQ or pg-boss.

  | Job | Schedule |
  |---|---|
  | Deferred issue edits | every 1 min |
  | Deferred label fields | every 1 min |
  | Storage cleanup | every 5 min |
  | Due-date reminders | every 5 min |
  | Project webhook reminders | every 5 min |
  | Draft-upload cleanup | hourly |
  | Seat reconciliation (Cloud) | hourly |
  | Trial reminders (Cloud) | hourly |

  Outbound audit webhooks use a DB outbox polled every 1 s. Imports run as `import_run` rows with heartbeats.
- **Storage.** S3 is the only attachment backend; local disk is open request #1637. Uploads go straight to S3 via presigned URLs. Reads go through `/api/asset/{id}`, which checks access, so buckets stay private. Deletion is queued and retried (`storage_cleanup`).
- **Auth and session flow.**
  - better-auth issues DB-backed session cookies. The cookie cache is **off**, so every request does a session lookup ([auth.ts#L768-L772](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/auth.ts#L768-L772)).
  - Bearer tokens accept either an API key or a session token. That is how mobile, CLI and MCP authenticate.
  - The CLI and the stdio MCP server use the OAuth device-code grant.
  - The hosted MCP endpoint runs its own OAuth 2.1 flow: dynamic client registration, consent page, PKCE S256. It mints a 30-day better-auth session as the access token ([apps/api/src/mcp/oauth.ts#L110-L161](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/mcp/oauth.ts#L110-L161)). Open bug #2251 reports registered clients expiring together with the token.
- **Multi-tenancy.** The tenancy model is a **shared database with a `workspace_id` discriminator**. Projects, labels, assets, roles and the like hang off a workspace, and tasks and related rows hang off a project. There is no Postgres row-level security and no schema-per-tenant. Isolation depends entirely on the per-route `workspaceAccess` and `requireWorkspacePermission` middleware plus SQL conditions. That is a reasonable design, but a single missed check is a cross-tenant leak (my inference). The managed $299/mo tier gives large customers a dedicated instance instead.

### 3.5 Data model

Postgres only. `drizzle.config.ts` sets `dialect: "postgresql"` ([apps/api/drizzle.config.ts#L8-L10](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/drizzle.config.ts#L8-L10)), the schema imports only `drizzle-orm/pg-core` ([schema.ts#L3-L15](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L3-L15)), and the driver is `pg`'s `Pool` ([database/index.ts#L3](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/index.ts#L3)). `mysql2` and `better-sqlite3` show up in `pnpm-workspace.yaml` only as transitive overrides and build allowances, not as supported databases. The single schema file declares **51 tables** ([apps/api/src/database/schema.ts](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts)). It is managed by **74 drizzle-kit SQL migrations**, from `0000_confused_pixie.sql` to `0073_thick_talisman.sql` ([apps/api/drizzle/](https://github.com/usekaneo/kaneo/tree/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/drizzle)).

Conventions that hold across the schema:
- IDs are `text` CUID2s generated in the app (`createId()`), not UUIDs or serials ([schema.ts#L1](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1)).
- Timestamps are `timestamp without time zone`, with a UTC default written as `(now() AT TIME ZONE 'utc')`, so non-UTC DB servers can't shift them ([schema.ts#L22-L25](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L22-L25)). `notification` is the one table that uses `withTimezone` instead ([schema.ts#L999](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L999)).
- Enum-like fields are plain `text` columns validated in app code. There are no `pgEnum`s.
- The auth tables follow better-auth's organization-plugin shape, renamed: `workspace` is better-auth's `organization`, `workspace_member` is its `member`, and `workspace_role` is its `organizationRole` ([schema.ts#L1480-L1492](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1480-L1492)).

#### Core domain

| Table | Key columns / relations | Source |
|---|---|---|
| `workspace` | `name`, unique `slug`, `logo`, `description`, `archived_at/by` (set by an instance admin; freezes access) | [L309-L325](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L309-L325) |
| `workspace_member` | `workspace_id`, `user_id`, `role` (text, default `member`), `joined_at` | [L327-L350](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L327-L350) |
| `workspace_role` | custom roles stored as (`workspace_id`, `role`, `permission`) rows, i.e. better-auth dynamic access control | [L472-L498](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L472-L498) |
| `workspace_member_access` + `workspace_member_project` | per-member `project_access` (`all` or a restricted set), plus an explicit project allow-list with a composite FK to `(project.workspace_id, project.id)` | [L540-L599](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L540-L599) |
| `team`, `team_member` | better-auth teams inside a workspace (`session.active_team_id` exists too) | [L403-L437](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L403-L437) |
| `invitation` | `email`, `role`, `status`, `expires_at`, `inviter_id`, plus `project_access` / `project_ids[]`, so an invite can be scoped to particular projects | [L439-L470](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L439-L470) |
| `project` | `workspace_id`, `slug` (used as the task key prefix), `icon`, `is_public`, `include_subtasks`, `archived_at`, `last_task_number` (per-project counter), `position`, background image fields | [L500-L538](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L500-L538) |
| `column` | per-project board columns: `name`, `slug`, `position`, `icon`, `color`, `is_final` (marks done) | [L601-L628](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L601-L628) |
| `task` | `project_id`, `number` (unique per project), `position` (integer), `assignee_id` (**one assignee**), `title`, `description` (text), `status` (text, default `to-do`), `column_id`, `priority`, `start_date`, `due_date`, `recurrence` (jsonb) | [L686-L735](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L686-L735) |
| `task_relation` | `source_task_id`, `target_task_id`, `relation_type` ∈ `subtask` / `blocks` / `related`. Subtasks are relations, not a `parent_id` column. | [schema.ts#L1353-L1380](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1353-L1380), [task-relation/schema.ts#L12](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/task-relation/schema.ts#L12) |
| `label` | `name`, `color`, `workspace_id`, nullable `task_id`, `deletion_started_at`. See the label note below. | [L942-L978](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L942-L978) |
| `comment` | `task_id`, `user_id`, `content` (text) | [L1320-L1351](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1320-L1351) |
| `activity` | per-task event log: `type`, `user_id`, `content`, `event_data` (jsonb), plus `external_user_name/avatar/source/url` so GitHub/GitLab events show up as activity; unique on (task, external_source, external_url) | [L845-L886](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L845-L886) |
| `time_entry` | `task_id`, `user_id`, `description`, `start_time`, `end_time` (null while a timer is running), `duration` | [L811-L843](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L811-L843) |
| `asset` | attachments in object storage: `workspace_id`, `project_id`, `task_id?`, `activity_id?`, unique `object_key`, `filename`, `mime_type`, `size`, `kind`, `surface` (`description` / `draft` / ...); a partial index sweeps expired drafts | [L888-L940](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L888-L940) |
| `custom_field_definition` / `custom_field_value` | project-scoped fields. The API accepts `text`, `number`, `date`, `dropdown`, `boolean`, and `multiselect` ([custom-field/schema.ts#L15-L22](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/custom-field/schema.ts#L15-L22)); the comment in the schema file is stale and lists only the first five. Each field also carries `required`, `default_value`, `options`/`hidden_options` jsonb, and `position`. Values are stored as `text`, one per (task, field). | [L1577-L1646](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1577-L1646) |
| `workflow_rule` | (`project_id`, `integration_type`, `event_type`) maps to `column_id`, for example "PR merged, move to Done" | [L630-L662](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L630-L662) |
| `calendar_feed` | per-project tokenized feed with a `label_ids` filter and `time_zone` served as `text/calendar` iCal ([calendar-feed/index.ts#L55-L64](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/calendar-feed/index.ts#L55-L64), [calendar-feed/ical.ts#L62](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/calendar-feed/ical.ts#L62)) | [L664-L684](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L664-L684) |

**Task semantics, from validation code.** Priorities are `no-priority`, `low`, `medium`, `high`, and `urgent`. There are two virtual statuses, `planned` (the backlog) and `archived`. Every other status must match a column slug in the project, and an unknown status maps to `planned` with a warning ([task/validate-task-fields.ts#L224-L280](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/task/validate-task-fields.ts#L224-L280)). Recurrence can be daily, weekly, monthly, or yearly, with an interval of 1 to 99, optional weekdays, and an IANA time zone. When a recurring task moves into a final column, the next instance is created ([task/recurrence/schema.ts](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/task/recurrence/schema.ts)).

**Label quirk (read in code).** No `task_label` join table exists. A workspace label is a row with `task_id IS NULL`. Attaching it to a task inserts a copy of the row with the same `name` and `color` and `task_id` set ([label/controllers/assign-label-to-task.ts#L111-L127](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/label/controllers/assign-label-to-task.ts#L111-L127)). Renaming or deleting a label therefore cascades by name across copies, which is why the schema carries `label_workspace_cascade_idx` and a `deletion_started_at` lock column ([schema.ts#L957-L976](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L957-L976)). This looks like a leftover from an earlier per-task label design, though that is an inference.

#### Identity, auth and instance administration

| Table | Purpose | Source |
|---|---|---|
| `user` | better-auth user plus `locale`, `is_anonymous`, `role` (comma-separated instance roles), `banned`/`ban_reason`/`ban_expires` (admin plugin), `email_verification_required` | [L33-L60](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L33-L60) |
| `session` | token sessions with `active_organization_id`, `active_team_id`, `impersonated_by`, and `oidc_sid` (for OIDC back-channel logout) | [L62-L88](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L62-L88) |
| `account`, `verification` | standard better-auth tables for OAuth/password accounts and verification tokens | [L90-L120](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L90-L120), [L289-L307](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L289-L307) |
| `user_avatar` | avatar bytes stored **in Postgres** as `bytea` | [L122-L147](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L122-L147) |
| `apikey` | better-auth API-key plugin: hashed `key`, `prefix`/`start`, refill and rate-limit columns (default 10 requests per 24h window), `permissions` | [L1382-L1421](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1382-L1421) |
| `device_code` | OAuth device-authorization grant, used for CLI login (inferred from the table shape and the existence of the CLI) | [L1423-L1454](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1423-L1454) |
| `mcp_oauth_state` | `kind`/`key`/`payload` store for the hosted MCP server's OAuth flow | [L1456-L1478](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1456-L1478) |
| `instance_settings` | single row: `instance_name`, `registration_enabled`, `password_registration_enabled`, `require_email_verification`, `default_role_id`, `workspace_creation_restricted`, `disabled_integrations[]` | [L259-L287](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L259-L287) |
| `instance_role` | custom instance-level roles with a `permissions[]` array | [L239-L257](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L239-L257) |
| `admin_audit_log` | admin actions, with actor and target snapshots so entries outlive deleted rows | [L149-L182](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L149-L182) |
| `instance_webhook` + `instance_webhook_delivery` | signed audit webhooks with an outbox-style delivery queue (`state`, `attempts`, `next_attempt_at`) | [L184-L237](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L184-L237) |

#### Notifications, integrations, imports, billing, plumbing

| Table | Purpose | Source |
|---|---|---|
| `notification` | in-app notifications: `title`, `content`, `type`, `event_data`, `is_read`, `resource_id/type` | [L980-L1008](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L980-L1008) |
| `user_notification_preference` | per-user channels (email, **ntfy**, **Gotify**, personal **webhook** with secret), event toggles (assignment, comment, status change, due-date reminder), reminder lead time (default 1440 min) | [L1010-L1057](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1010-L1057) |
| `user_notification_workspace_rule` / `_project` | per-workspace overrides of those channels, with `project_mode` (all or selected projects) | [L1059-L1164](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1059-L1164) |
| `integration` | generic per-project integration: `type`, `config` (**JSON as `text`**), `is_active`; unique on (project, type), so one integration of each type per project | [L1190-L1218](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1190-L1218) |
| `github_integration` | legacy; dropped at startup by a plugin migration | [L1166-L1188](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1166-L1188) |
| `external_link` | task ↔ external resource (issue, PR, ...) with `resource_type`, `external_id`, `url`, `metadata` (text) | [L1275-L1318](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1275-L1318) |
| `github_import`, `import_run` | resumable import state (jsonb) and import jobs with `heartbeat_at`, `status`, `projects` jsonb | [L1220-L1273](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1220-L1273) |
| `workspace_billing`, `trial_grant`, `billing_event`, `billing_reminder_sent` | Creem subscription per workspace (`plan`, `billing_interval`, `status`, `seats`, `trial_ends_at`, `founding_free`), trials deduplicated by email hash, idempotent webhook events | [L352-L401](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L352-L401), [L737-L773](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L737-L773) |
| `job_lease` | `name`, `owner`, `expires_at`: a lease table, so that one replica runs each cron job. It is taken via raw SQL `INSERT … ON CONFLICT … WHERE expires_at < now` in [scheduler/leader-lock.ts#L11-L40](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/scheduler/leader-lock.ts#L11-L40) and is also used by the storage cleanup queue. Other cross-replica coordination uses Postgres advisory locks ([label/deletion-lock.ts#L42](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/label/deletion-lock.ts#L42)) | [L775-L779](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L775-L779) |
| `task_reminder_sent` | dedupes due-date reminders per (task, type) | [L781-L809](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L781-L809) |
| `storage_cleanup` | retry queue for failed object-storage deletes | [L1648-L1655](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1648-L1655) |
| `data_migration` | records completed one-off data migrations that run in code, separate from the SQL migrations | [L1657-L1662](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/schema.ts#L1657-L1662) |

**What's missing from the model, by design or not yet built:** multiple assignees, watchers/followers, comment threads or reactions (`comment` is flat), saved views or filters, sprints/cycles, milestones/epics (apart from subtask relations), estimates or story points, a docs/wiki entity, per-project permissions beyond the access allow-list, and soft delete on tasks (only `archived` exists as a virtual status). Each of these is absent from the schema. Whether some are emulated in the UI is covered in the features section.

## 4. Deployment and ops

### 4.1 Images

| Image (GHCR, amd64 and arm64) | What it is | Source |
|---|---|---|
| `ghcr.io/usekaneo/kaneo` | **All-in-one**, the default: Node 24 Alpine running the API, with nginx serving the SPA and proxying `/api` and the OAuth `.well-known` paths to `127.0.0.1:1337`. `deploy/kaneo-entrypoint.sh` derives `KANEO_API_URL` and `DATABASE_URL`, starts the API, waits for `/api/health`, then starts nginx and supervises both. Exposes 5173. | [Dockerfile.kaneo#L102-L140](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/Dockerfile.kaneo#L102-L140), [deploy/kaneo-entrypoint.sh#L41-L141](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/deploy/kaneo-entrypoint.sh#L41-L141), [apps/web/nginx.kaneo.conf#L26-L78](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/nginx.kaneo.conf#L26-L78) |
| `ghcr.io/usekaneo/api` | API only. Runs as uid 1001, port 1337, with a healthcheck on `/api/health`. The SQL migrations are baked into the image. | [apps/api/Dockerfile#L75-L110](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/Dockerfile#L75-L110) |
| `ghcr.io/usekaneo/web` | nginx 1.30 serving the SPA. **It does not proxy `/api`**, so a split deployment needs external routing. | [apps/web/Dockerfile#L57-L88](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/Dockerfile#L57-L88), [apps/web/nginx.conf#L23-L47](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/nginx.conf#L23-L47) |

**Runtime config for a static SPA.** `env.sh` and `env.awk` rewrite placeholders such as `KANEO_API_URL` inside the built JS bundles when the container starts, so a single image works for any domain ([apps/web/env.sh#L6-L50](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/web/env.sh#L6-L50)). The browser Sentry DSN is *not* runtime-configurable.

**Footgun.** If `AUTH_SECRET` is unset, the all-in-one entrypoint **generates a random one on every start**. Every restart then logs out all users. It does print a warning ([deploy/kaneo-entrypoint.sh#L69-L76](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/deploy/kaneo-entrypoint.sh#L69-L76)).

### 4.2 Compose and Kubernetes

- **`compose.yml`** runs `postgres:16-alpine` plus `ghcr.io/usekaneo/kaneo:latest` on port 5173. Redis/Valkey sits there as a commented-out HA block. There is no S3/MinIO service ([compose.yml#L1-L42](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/compose.yml#L1-L42)). The docs quick-start pins `2.28.3` instead ([apps/docs/core/installation/docker-compose.mdx#L39](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/docs/core/installation/docker-compose.mdx#L39)), which is drift between the docs and the repo.
- **`compose.local.yml`** builds the API and web from source and adds a Mintlify docs service. **`compose.coolify.yml`** targets Coolify, using its magic variables for secrets. The docs also cover drim and Railway.
- **Helm chart `charts/kaneo`.**
  - Version and appVersion are both 2.50.0, `kubeVersion >=1.23`.
  - Templates cover Deployment, Services, Ingress, Gateway-API HTTPRoute, HPA, PVC, ServiceAccount, auth secret, an optional **bundled Postgres Deployment** (on by default, postgres 16, 8Gi PVC), and a `validations.yaml`. The validations enforce a ≥32-character auth secret, reject the default DB password once ingress is enabled, and require a bare-origin `clientUrl` ([charts/kaneo/values.yaml#L27-L183](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/charts/kaneo/values.yaml#L27-L183), [templates/validations.yaml#L2-L22](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/charts/kaneo/templates/validations.yaml#L2-L22)).
  - Gaps: no Redis, so **HPA above one replica breaks WebSocket fan-out unless you add `REDIS_URL` via `extraEnv`** (my inference), and only a handful of env vars are first-class values ([templates/deployment.yaml#L52-L97](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/charts/kaneo/templates/deployment.yaml#L52-L97)).
  - The chart ships to `oci://ghcr.io/usekaneo/charts/kaneo`.

### 4.3 Configuration (env vars)

Several sources were cross-checked:
- [.env.sample](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/.env.sample)
- [ENVIRONMENT_SETUP.md](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/ENVIRONMENT_SETUP.md)
- [apps/docs/core/installation/environment-variables.mdx](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/docs/core/installation/environment-variables.mdx), cited below as "docs"
- the chart
- the code that reads each variable

Any secret read through `resolveFileSecret` also accepts an `X_FILE` variant ([apps/api/src/utils/file-secret.ts#L5-L30](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/utils/file-secret.ts#L5-L30)).

| Variable(s) | Purpose | Required | Default / notes |
|---|---|---|---|
| `KANEO_CLIENT_URL` | Public web origin | **Yes** | The all-in-one image derives `KANEO_API_URL` = client URL + `/api` |
| `AUTH_SECRET` (`_FILE`) | better-auth secret, ≥32 chars ([utils/auth-secret.ts#L5-L19](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/utils/auth-secret.ts#L5-L19)) | **Yes** | Auto-generated per start in the all-in-one image (see the footgun above) |
| `DATABASE_URL` or `POSTGRES_USER/PASSWORD/HOST/PORT/DB` | Postgres | **Yes** | Falls back to `postgresql://localhost:5432/kaneo` ([database/resolve-database-url.ts#L57-L83](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/database/resolve-database-url.ts#L57-L83)) |
| `DATABASE_POOL_MAX` | pg pool size | No | 10 (min 2) |
| `KANEO_API_URL`, `KANEO_INTERNAL_API_URL`, `CORS_ORIGINS`, `COOKIE_DOMAIN`, `TRUSTED_PROXIES` | URLs, CORS, cookies, client-IP trust | No | Internal URL `http://127.0.0.1:1337`; trusted proxies loopback only. `COOKIE_DOMAIN` and `TRUSTED_PROXIES` are documented only in the docs. |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION`, `S3_FORCE_PATH_STYLE`, `S3_PUBLIC_BASE_URL`, `S3_KEY_PREFIX`, `S3_MAX_IMAGE_UPLOAD_BYTES`, `S3_PRESIGN_TTL_SECONDS` | Attachments | No, but **uploads are off without them** | us-east-1, path-style on, 10 MiB, 300 s ([storage/s3.ts#L24-L190](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/storage/s3.ts#L24-L190)) |
| `SMTP_HOST`, `SMTP_FROM`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE`, `SMTP_REQUIRE_TLS`, `KANEO_EMAIL_ASSETS_URL` | Email: invites, OTP, magic link, reset, notifications | No | Email turns on when host and from are both set. TLS required by default; `SMTP_IGNORE_TLS=true` is rejected. |
| `REDIS_URL` / `REDIS_SENTINELS` (+ master name, passwords, TLS) / `REDIS_CLUSTER_NODES` | Multi-replica WebSocket fan-out | No | In-memory adapter when unset ([redis/index.ts#L8-L121](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/redis/index.ts#L8-L121)) |
| `DISABLE_REGISTRATION`, `DISABLE_PASSWORD_REGISTRATION`, `DISABLE_WORKSPACE_CREATION`, `DISABLE_LOGIN_FORM`, `DISABLE_EMAIL_OTP_SIGN_IN`, `DISABLE_GUEST_ACCESS` | Access policy. Env set to `true` locks the matching DB instance setting. | No | false. **Guest access is on by default.** |
| `GITHUB_OAUTH_CLIENT_ID/SECRET`, `GOOGLE_CLIENT_ID/SECRET`, `DISCORD_CLIENT_ID/SECRET` | Social sign-in | No | Google and Discord are documented only in the docs |
| `CUSTOM_OAUTH_CLIENT_ID/SECRET/AUTHORIZATION_URL/TOKEN_URL/USER_INFO_URL/DISCOVERY_URL/SCOPES/RESPONSE_TYPE/NAME/AUTO_LOGIN/LOGOUT_URL/ACCOUNT_URL/MANAGED_PROFILE_FIELDS/BACKCHANNEL_LOGOUT`, `CUSTOM_AUTH_PKCE` | A single generic OIDC provider | No | Scopes `profile,email`, PKCE on |
| `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY` (or `_BASE64`), `GITHUB_WEBHOOK_SECRET`, `GITHUB_APP_NAME` | GitHub App for issue sync | No | Self-hosters must create their own GitHub App |
| `NOTIFICATION_SECRET_ENCRYPTION_KEY` | Encrypts ntfy/Gotify/webhook secrets | Needed for those channels | Unset |
| `KANEO_ALLOW_PRIVATE_WEBHOOK_DESTINATIONS` | SSRF-guard opt-out | No | false |
| `DEVICE_AUTH_CLIENT_IDS`, `TRELLO_API_KEY`, `TURNSTILE_SECRET_KEY` / `KANEO_TURNSTILE_SITE_KEY` | Device-flow clients, Trello import, captcha | No | `kaneo-cli,kaneo-mcp` |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE`, `SENTRY_TRACES_SAMPLE_RATE`, `SENTRY_PROFILES_SAMPLE_RATE` | Error reporting | No | Off |
| `KANEO_CLOUD`, `CREEM_*`, `BILLING_TRIAL_DAYS`, `BILLING_FOUNDING_CUTOFF`, `BILLING_REMINDER_MAX_PER_RUN`, `DEMO_MODE` | Hosted-service mode and billing | No | Off. `DEMO_MODE` and `BILLING_REMINDER_MAX_PER_RUN` appear in code only, undocumented. |

### 4.4 Migrations and minimum infra

- **Migrations run automatically at API startup**, in this order:
  1. Wait for the DB.
  2. Apply two pre-migration fixups.
  3. Run drizzle `migrate()`.
  4. Run code-level data migrations, recorded in `data_migration`.
  5. Seed the default roles.

  If any step fails, the process exits ([apps/api/src/index.ts#L1022-L1068](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/index.ts#L1022-L1068)). There is no separate migration job or init container. I found **no app-level lock around `migrate()`** (`prepare-database-startup.ts` takes none). Several replicas starting together could race. I haven't checked whether drizzle's migrator locks internally. CI does test an **upgrade from the latest stable release** ([ci.yml#L289-L356](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/.github/workflows/ci.yml#L289-L356)).
- **Minimum infra** (my inference from the above): one container plus PostgreSQL (16 by default; CI and docs target 18), one TLS-terminated public origin, and a stable `AUTH_SECRET`. Each optional piece adds a capability:

  | Add | To get |
  |---|---|
  | S3-compatible store (docs suggest Silo, MinIO and others) | Attachments |
  | SMTP | Email invites and OTP |
  | Redis | More than one API replica |
  | Your own GitHub App | GitHub sync |

## 5. Dev workflow and quality

- **Scripts** (root [package.json](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/package.json)):
  - `pnpm dev`: builds `packages/*`, then runs every app in parallel.
  - Build and checks: `build`, `lint` (`vp check`), `format` (`vp fmt`), `typecheck`.
  - Tests: `test`, `test:integration` (needs Postgres), `test:e2e` (Playwright), `test:browserstack`.
  - Drift checks: `i18n:check[:fix]`, `openapi:check[:fix]`.
  - Per-app scripts include `db:generate`, `db:migrate`, `db:studio` and `openapi:export` in `apps/api`.
  - Local setup is documented in [ENVIRONMENT_SETUP.md](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/ENVIRONMENT_SETUP.md).
- **Toolchain.** **Vite+** (`vite-plus` 1.6) wraps the Oxc tools. `vp fmt` runs **oxfmt** and `vp check` runs **Oxlint**: typescript, unicorn, oxc, react and jsx-a11y plugins, correctness rules as errors, not type-aware. A comment says the rules were migrated from a Biome baseline. Neither Biome nor ESLint is in the lockfile ([vite.config.ts#L25-L101](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/vite.config.ts#L25-L101)). Type checking is a separate step, `vp run -r typecheck` with TS 7.
- **Hooks and conventions.**
  - Husky runs `pnpm lint` on pre-commit and commitlint (conventional commits) on commit-msg. PR titles are linted as well ([.husky/](https://github.com/usekaneo/kaneo/tree/e46680d28a00be1173922ad065ca69243e30ab31/.husky), [commitlint.config.js](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/commitlint.config.js)).
  - Renovate runs weekly with a 7-day minimum release age and no automerge ([renovate.json](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/renovate.json)).
  - The `.devcontainer` is stale: it pins Node 22 plus bun, which conflicts with the `engines` field.
- **Contribution policy (unusually strict).**
  - A PR must link an open issue labelled `ready-for-contribution` unless the author is a maintainer or on a "vouched" list. A bot turns ineligible PRs into drafts ([CONTRIBUTING.md#L45-L79](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/CONTRIBUTING.md#L45-L79), [.github/contribution-policy.json](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/.github/contribution-policy.json)).
  - An **AI policy ("Human Voice")** requires descriptions in your own words and asks that you understand the code you submit ([AI_POLICY.md](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/AI_POLICY.md)).
  - Enforcement bots: `mellon` flags AI-written descriptions, `slop-labeler` scores comment blocks, and `agentscan` flags agent authors. These are crowd-control tooling for a ~10k-star repo.
  - The maintainers also use LLMs themselves: `issue-priority.yml` assigns priority labels via OpenRouter, and the maintainer-triggered "Peekareq" bots do screenshot/axe UI review and LLM code review ([.github/workflows/](https://github.com/usekaneo/kaneo/tree/e46680d28a00be1173922ad065ca69243e30ab31/.github/workflows)).
- **Tests.** Every suite uses Vitest except the e2e, which uses Playwright. Case counts are approximate regex counts.

  | Area | Files | ~Cases | Notes |
  |---|---|---|---|
  | API unit (`apps/api/src` + `tests/api`) | 66 + 142 | ~1,150 | |
  | API integration (`tests/api-integration`) | 198 | ~1,300 | Real Postgres 18, 4 CI shards. Strong on authorization boundaries, workspace RBAC, tenant isolation, sync, websocket security. |
  | Web (`apps/web`) | 380 | ~1,560 | jsdom |
  | CLI | 179 | ~820 | |
  | Importers | 36 | ~285 | |
  | Mobile | 13 | | |
  | Playwright e2e | 2 specs | **4 tests** | Plus BrowserStack cross-browser runs |

  **No coverage thresholds**: coverage is disabled in every config ([apps/api/vitest.config.ts#L6-L8](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/vitest.config.ts#L6-L8)). The honest picture is deep backend and authorization testing, thin end-to-end UI testing, and thin workflow-rule coverage (1 integration test).
- **CI** ([.github/workflows/ci.yml](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/.github/workflows/ci.yml)):
  - Smoke Playwright run against a freshly built image.
  - Lint, i18n-key check, OpenAPI-drift check, typecheck.
  - Unit tests, build, sharded integration tests.
  - Docker build tested with and without Redis, plus an upgrade-from-stable test.
  - MinIO storage tests.
  - actionlint and zizmor (all actions SHA-pinned).
  - TruffleHog on the diff. Nightly runs do full-history secret and zizmor scans and publish `nightly` images.
- **Release.** Releases are cut manually ([release.yml](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/.github/workflows/release.yml)):
  1. Dry-run semantic-release to plan the version.
  2. Require green CI on that SHA.
  3. Build and push the images *before* tagging.
  4. Validate the chart.
  5. Tag and generate the changelog.
  6. Promote the image tags and publish the chart.

  The CLI, MCP and PLANKA-import npm packages publish through their own workflows.
- **Security posture.** SECURITY.md uses private advisories with a 3-day acknowledgement target and supports the latest release only. Images run as non-root and support a read-only rootfs. Source maps are stripped. The SSRF guard is on by default. The release workflow verifies that the commit is an ancestor of `main`. Weak spots:
  - The chart's default DB password is only blocked once ingress is on.
  - Auth rate-limiting is off when self-hosted.
  - The `AUTH_SECRET` auto-generation footgun.

## 6. Assessment for someone building a competitor

My opinions below are labelled as opinions. Factual claims point back to the sections above.

### What Kaneo does well (worth copying)

1. **A typed contract with one source of truth.** Routes are declared once with `@hono/zod-openapi`. That gives runtime validation, an OpenAPI 3.1 spec for third parties and docs, and `hc<AppType>` end-to-end types for the web app, mobile app and CLI, with no codegen step. A CI check fails on spec drift. If you're on TypeScript, this is the right shape. Copy it.
2. **API-first surfaces built on one auth model.** Web, iOS, CLI and MCP all go through the same REST API. They authenticate with cookies, bearer session tokens, API keys, the device-code grant, or MCP OAuth 2.1 with dynamic client registration, and all of these resolve to one better-auth session in one middleware. Having the hosted MCP server call back into the REST API with the user's token means **MCP can never bypass authorization**. That's a good pattern. The MCP surface (42 tools) is a real differentiator for 2026 buyers.
3. **A small self-host footprint.** One container plus Postgres, with Redis, S3 and SMTP each optional and each turning on a specific capability. Coordination uses Postgres primitives (a `job_lease` table, advisory locks, outbox tables) rather than a queue broker. Runtime placeholder injection means one image serves any domain. Self-hosters reward this, and it's a big part of why the repo has ~10k stars (my inference).
4. **Authorization tested as a first-class concern.** Integration suites for tenant boundaries, RBAC and websocket security run against real Postgres, and WS revocation messages kick users out immediately when they lose access. Copy the discipline, including integration tests against real Postgres.
5. **Sensible operational details.** UTC timestamp defaults that survive a misconfigured DB time zone, `_FILE` secret variants, signed webhooks with an SSRF guard, encrypted notification secrets, admin audit log snapshots, and an upgrade-from-stable CI job.
6. **Markdown as the stored format for rich text.** It makes the API, CLI, MCP, imports and exports trivial. LLMs read and write it natively. The cost is losing fidelity for anything Markdown can't express.
7. **Honest positioning.** The comparison pages admit missing features. That builds trust with the self-host crowd. The founder ships a lot, and fast.

### Weaknesses and gaps (your openings)

1. **The data model is shallow for anything past small teams** (read in the schema):
   - one assignee per task
   - no watchers
   - no estimates or points
   - no sprints, cycles, milestones or epics, beyond subtask relations
   - no saved views
   - flat comments with no reactions
   - custom fields scoped to a project, not the workspace
   - one integration of each type per project, so one repo per project

   Multiple assignees, nested subtasks and multi-repo are all open top-voted issues. If you target teams of 20 or more, these are table stakes Kaneo doesn't meet.
2. **Odd label storage.** Attaching a label copies the label row per task, matched by name, instead of using a join table. That forces cascade-by-name logic, deletion locks and partial unique indexes. **Don't copy this.** Use a `task_label(task_id, label_id)` join table.
3. **Ordering uses integer `position`.** A reorder sends a batch of `{id, position, status}` rows. The server applies them in one `jsonb_to_recordset` update under a project row lock, with an optimistic `expectedTasks` check ([task/controllers/reorder-tasks.ts#L10-L111](https://github.com/usekaneo/kaneo/blob/e46680d28a00be1173922ad065ca69243e30ab31/apps/api/src/task/controllers/reorder-tasks.ts#L10-L111)). It's correct, but every drag rewrites sibling rows and serializes on the project. Fractional or lexicographic ranks (LexoRank-style) mean one row write per move. Pick that from day one.
4. **No collaborative editing.** Descriptions are debounced last-write-wins Markdown, and realtime is "invalidate and refetch". It's fine for small teams. A Yjs/CRDT-backed description editor with presence would be a clear UX step up, though expensive to build.
5. **Search is `ILIKE`.** It doesn't scale and has no ranking. Postgres `tsvector` plus `pg_trgm` is a cheap, large upgrade. Kaneo hasn't made it.
6. **Automation is just "git event → column".** There is no general rule engine (if field X changes, then do Y), no SLA or recurring rules beyond task recurrence, and no AI features at all. "Bring your own assistant via MCP" is a stance, and a defensible one, but it leaves room for built-in triage, summarisation and natural-language task creation.
7. **Reporting is missing.** I found no dashboards, burndown, cycle time, workload view or time-tracking reports. Time entries exist but nothing aggregates them.
8. **Enterprise gaps.** No SAML, SCIM, 2FA or passkeys, and a single generic OIDC slot. Guest access is on by default. Auth rate-limiting is off when self-hosted. Multi-tenancy is app-enforced with no RLS. S3 is the only attachment backend.
9. **Bus factor and process.** Two people wrote ~55% of commits. There are LLM-written issue triage bots on one side, anti-AI contribution gates on the other, and a heavy contribution-eligibility process. That suggests a maintainer-centric project that throttles outside contributions (my inference). Docs drift exists too: the docs pin 2.28.3 while the repo uses `:latest`, the devcontainer pins Node 22, and the pnpm versions disagree.
10. **A bleeding-edge toolchain is a maintenance tax.** TS 7, Vite+ 1.6, Vitest 5, pnpm 12, Node 24+ and React Compiler ship with a long `overrides` and `minimumReleaseAgeExclude` list in `pnpm-workspace.yaml`. Fast, but brittle. Pick boring, stable versions unless a feature truly needs the new one.
11. **Two validation libraries** (zod and valibot) in one API. A small thing, but it's accidental complexity. Standardize on one.

### Design decisions, recommended stance

| Decision | Kaneo | My recommendation |
|---|---|---|
| Stack | Hono + Drizzle + Postgres + better-auth; React SPA + TanStack Router/Query | **Copy** if you're TypeScript. The pieces fit, are light, and self-host well. better-auth's organization plugin gives you workspaces, roles and invites nearly for free. |
| SPA vs SSR | Pure SPA behind nginx | **Copy** for an app behind login. SSR buys nothing there. Keep marketing (Next) separate, as they do. |
| Statuses | Per-project columns are the statuses; `planned` and `archived` are virtual | Mostly copy, but add a **status category** (backlog / todo / in-progress / done / cancelled) on each column. Only a boolean `is_final` exists today, which limits cross-project reporting. |
| Labels | Per-task copied rows | **Avoid.** Use a join table. |
| Ordering | Integer positions | **Avoid.** Use fractional ranks. |
| Rich text | Markdown text columns | Copy for API and LLM friendliness. Add a CRDT layer only if you want real co-editing. |
| Realtime | WS + optional Redis fan-out, cache invalidation | Copy the shape, including initiator-echo suppression and access-revocation pushes. Plan for presence if you differentiate on collaboration. |
| Jobs | In-process cron + Postgres leases | Copy for v1. Move to pg-boss or Graphile Worker once you have retries and long-running imports. |
| Multi-tenancy | Shared DB, `workspace_id`, app-level checks | Copy, but **add Postgres RLS** or at least a mandatory tenant-scoped query helper. It's cheap insurance against the cross-tenant leak a single missed check would cause. |
| Billing | Same MIT codebase, gated by `KANEO_CLOUD`; read-only on lapse | Copy the "same build, no feature tiers" stance if you go open source. Read-only on lapse is a good, gentle failure mode. Decide on a license (MIT vs AGPL) deliberately: MIT lets anyone resell your cloud. |
| AI | MCP only | Ship MCP (with OAuth, not just API keys) **and** a few in-product AI features. That's the clearest gap. |
| Mobile push | Background polling every ~15 min | Avoid if mobile matters. Real APNs/FCM push is table stakes. |

### Bottom line

Kaneo is a well-engineered, deliberately small kanban, list and Gantt tool. Its moat is the self-host experience and the API, CLI and MCP surface, not depth of features. Competing on "simpler than Kaneo" is a losing pitch. Competing on depth means multiple assignees, sprints, real search, reporting, an automation engine, CRDT editing, push notifications and enterprise auth. Competing on built-in AI is open ground. If you go that way, borrow the typed-contract and auth plumbing wholesale and fix the data-model shortcuts (labels, ordering, status categories) before your first migration. Data-model mistakes are the expensive ones to undo.
