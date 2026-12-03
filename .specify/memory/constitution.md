<!--
Sync Impact Report (2026-12-03)
- Version: 2.3.0 → 2.4.0 (MINOR: relaxes the CI gates; nothing built depends on the removed rule)
- Modified: XI "Tests Are Part of Done" and "CI gates on every PR": browser tests run locally
  with `pnpm test:e2e`, not in CI (owner, 2026-12-03). Rationale: the serial three-browser run
  (one worker, one shared database) timed out in GitHub Actions
- Added / removed sections: none
- Templates: plan, spec and tasks templates need no change
- Follow-up: none
-->
<!--
Sync Impact Report (2026-12-01, feature 013)
- Version: 2.2.1 → 2.3.0 (MINOR: relaxes Principle IX; nothing built depends on the removed rules)
- Modified: IX "AI Through MCP, Not Inside the Product": the MCP server is a lean, Kaneo-style
  one (owner, 2026-12-01). Tools cover day-to-day work, not administration or destructive
  actions. Changes read "via MCP". Admin-written server instructions (guidelines),
  `get_workspace_guidelines` and prompt templates are removed from v1.
- Added / removed sections: none
- Templates: plan, spec and tasks templates need no change
- Follow-up: none
-->
<!--
Sync Impact Report (2026-12-01)
- Version: 2.2.0 → 2.2.1 (PATCH: clarifies where attachments may be stored; Principle I's port
  table already allowed S3-compatible storage)
- Modified: II "One D1 Database per Deployment": attachments may go to a connected
  S3-compatible bucket (feature 008, approved by the owner)
- Added / removed sections: none
- Templates: plan, spec and tasks templates need no change
- Follow-up: none
-->
<!--
Sync Impact Report (2026-11-29)
- Version: 2.1.0 → 2.2.0 (MINOR: a deferred rule now has a concrete value)
- Modified: XIII "Retention": delivery logs are kept for 30 days (feature 007)
- Added / removed sections: none
- Templates: plan, spec and tasks templates need no change
- Follow-up: none
-->
<!--
Sync Impact Report (2026-11-28)
- Version: 2.0.0 → 2.1.0 (MINOR: a deferred rule now has a concrete value)
- Modified: XIII "Retention": TODO(RETENTION_PERIODS) resolved for notifications (30 days);
  delivery logs deferred to feature 007, which introduces them
- Added / removed sections: none
- Templates: plan, spec and tasks templates need no change
- Follow-up: feature 007 sets the delivery-log retention period
-->
# PPM Constitution

## Product Context

- **What:** an open-source project-management tool, licensed under the **AGPL**.
- **Who runs it:** companies run it for internal use, each on its **own Cloudflare account**. One
  deployment serves one company. Workspaces are the teams or departments inside that company.
- **Not commercial:** there is no billing, no plans and no paid features.
- **Plugins** are first-party code, written by Claude.

## Core Principles

### I. Built for Cloudflare Workers

- The product MUST run on Cloudflare Workers and use web-standard APIs. A Node API that Workers
  supports MAY be used only when no web standard exists.
- Libraries that need Node-only APIs MUST NOT be used. Examples: `pg`, `ioredis`, `nodemailer`,
  in-process cron. Raw TCP MUST go through Workers' `connect()` sockets, for example for SMTP.
- A deployment MUST run on the Workers Paid plan. The free plan allows 10 ms of CPU per request,
  5 cron triggers per account and 24 hours of queue retention, which is too little. The install
  docs MUST state the cost up front.
- Every platform service MUST sit behind a port (an interface). Business logic MUST NOT touch a
  binding directly. The adapters:

  | Port | Adapter |
  |---|---|
  | Database | D1 |
  | Object storage | R2 binding, or any S3-compatible API over `fetch` |
  | Realtime | Durable Objects with WebSocket Hibernation |
  | Jobs | Queues, Cron Triggers, Workflows |
  | Email (out) | SMTP on port 465 or 587 over Workers sockets, or an HTTP email API. No Cloudflare email. |
  | Email (in) | An inbound webhook from an email provider (optional) |
  | AI | None in the product (Principle IX) |

- Requests MUST stay within 30 s of CPU and 128 MB of memory. Longer work MUST go to Queues.
  Imports and multi-step jobs MUST go to Workflows.
- The React app MUST be served as Workers static assets in single-page-app mode, with
  `run_worker_first` set for `/api/*`.
- Durable Objects and Workflows MAY hold temporary working state, such as WebSocket connections
  or an in-progress job. They MUST NOT hold data that has to be kept, so results MUST land in D1.
  Whether to adopt the Cloudflare Agents SDK is decided in the spec of the first feature that
  needs it.

**Rationale:** Workers is the required platform. Ports keep business logic testable, and keep
each adapter replaceable.

### II. One D1 Database per Deployment

- All data of record MUST live in one D1 database. A derived index (for example Vectorize) is
  allowed only if it can be rebuilt entirely from D1.
- Files MUST NOT be stored in D1. Attachments, avatars, exports and backups go to R2.
  Attachments MAY instead go to an S3-compatible bucket that the deployment admin connects.
- The design MUST respect D1's limits:
  - **10 GB per database.** Notifications, delivery logs, the event outbox and activity data
    each MUST have a retention policy and a scheduled cleanup job.
  - **One query at a time per database.** Every endpoint MUST have a query budget. Queries MUST
    be indexed and short. Bulk writes MUST be split into chunks.
  - **100 bound parameters per query, 1,000 queries per Worker call, 30 s per query.** Bulk
    actions and `IN (...)` lists MUST be chunked to fit.
- Atomic `batch()` is the only transaction available. Any all-or-nothing change MUST be written
  as a single batch.
- Read replicas (public beta) MUST NOT be load-bearing.
- **Backups:** Time Travel covers the last 30 days. A scheduled export to R2 MUST cover longer
  retention. Restores MUST be rehearsed.
- **Migrations:** there MUST be one sequential migration set, applied by the deploy pipeline. CI
  MUST test the upgrade from the previous release.

**Rationale:** a single database was a deliberate decision. Its limits are hard, so the design
has to plan for them from the start.

### III. One API Contract, One Way In

- Every endpoint MUST be declared once, with a single schema. Validation, the OpenAPI spec and
  the typed client are all derived from that declaration. CI MUST fail when the spec and the
  code disagree.
- Web, mobile, CLI, MCP, plugins and webhooks MUST all go through the public API and the shared
  event catalog. No client may have a private path.
- The codebase MUST use one validation library.

**Rationale:** with one contract and one path, a permission check can't be bypassed and no
client falls out of step with the others.

### IV. Plugins and Event Hooks

- Every plugin MUST run as its own Worker, called through a service binding.
- A plugin Worker MUST NOT have D1, R2 or secret bindings. It acts only through the public API,
  with the scoped token it is given at install time.
- **After hooks only:** a change and its event row MUST be written in the same `batch()`. This is
  the outbox. After the commit, a dispatcher sends the event to a Queue. A scheduled sweep resends
  any event not marked as delivered.
- **Delivery guarantees:**
  - Events are delivered at least once and carry an idempotency key.
  - Order is not guaranteed. A per-subject `sequence` number lets a plugin drop stale events.
  - Failed deliveries are retried with backoff, then moved to a dead-letter queue.
- **Small payloads:** a Queue message is limited to 128 KB, so events carry IDs and changed
  fields only. A plugin fetches everything else through the API.
- Each plugin MUST have its own timeout, rate limit and D1 query budget. Workspace admins MUST be
  able to see the delivery log and replay failed deliveries.
- The built-in integrations MUST be built as plugins: webhooks, Slack, Microsoft Teams, GitHub
  and email notifications.
- **Not allowed in v1:**
  - "before" hooks that block or rewrite a change
  - UI code injection
  - direct database or storage access
  - custom field types
  - calling AI model providers directly

**Rationale:** least privilege holds by construction, because a plugin can't call what it isn't
bound to. A failing plugin can't break the core.

### V. The Plugin Reference Is the Contract

Claude writes the plugins, so the extension surface is closed: if it isn't in the plugin
reference, plugins MUST NOT use it.

- **Extension points (v1):**

  | # | Extension point | What a plugin declares or receives |
  |---|---|---|
  | 1 | Event subscriptions | Event names and versions from the catalog |
  | 2 | Scheduled tasks | A cron expression in the manifest, run by the core's single cron |
  | 3 | Inbound webhooks | A URL per installation. The plugin verifies signatures. |
  | 4 | Actions | Task-menu and command-palette commands, with the workspace, project, task and user as context |
  | 5 | Settings | A config schema that renders the settings form. Secret fields are encrypted at rest. |
  | 6 | Plugin storage | Namespaced key-value data through the API, with a quota, stored in D1 |
  | 7 | Task decorations | External links and badges, declared rather than rendered by the plugin |
  | 8 | Outbound hosts | The external domains it calls. These are reviewed, and model-provider hosts are not allowed. |

- **Event catalog (v1),** each event versioned:
  - `project.created`, `project.updated`, `project.archived`, `project.deleted`
  - `task.created`, `task.updated`, `task.moved`, `task.reparented`, `task.assigned`, `task.unassigned`
  - `task.status_changed`, `task.priority_changed`, `task.completed`, `task.reopened`, `task.deleted`
  - `comment.created`, `comment.updated`, `comment.deleted`
  - `attachment.added`, `attachment.removed`
  - `label.attached`, `label.detached`
  - `member.joined`, `member.removed`
  - `workflow.updated`, `project.workflow_changed`
  - `time_entry.created`
- **Each catalog entry MUST document:**
  - the exact trigger, including whether imports, bulk edits and other plugins fire it
  - the payload schema and an example
  - the idempotency key and how `sequence` behaves
  - the API scopes needed to act on the event
- **Docs:**
  - `docs/plugins/REFERENCE.md` and its JSON Schemas MUST be generated from code. They cover the
    catalog, manifest, scopes, API operations and webhook payloads. CI MUST fail on drift.
  - `docs/plugins/GUIDE.md` is written by hand. It covers lifecycle, guarantees, patterns and one
    worked example.
- **Versioning:** the catalog follows semantic versioning. A breaking change MUST ship as a new
  event version. The old version keeps firing for TODO(EVENT_DEPRECATION_WINDOW) releases.
- **Each plugin MUST ship:**
  - a manifest
  - a README
  - tests that run in the Workers runtime against the fake event harness

  The project maintains a plugin template.
- A PR that adds or changes an extension point MUST also update the reference, the template and
  the harness.

**Rationale:** an agent can only build reliably against a complete, machine-checked contract.

### VI. Workspace Isolation in One Shared Database

- Every row owned by a workspace MUST carry `workspace_id`.
- All queries MUST go through a repository layer that requires a workspace. A lint rule MUST ban
  raw D1 access outside that layer.
- Project-level restrictions MUST be enforced in the API, MCP, search, notifications, webhooks
  and plugin tokens.
- Every resource route and every plugin token scope MUST have a test proving it can't reach
  another workspace's data.
- Revoking access MUST take effect immediately, both on the API and on open WebSockets.

**Rationale:** D1 has no row-level security, so this layer is the only defense. It keeps
confidential teams, such as HR or leadership, apart.

### VII. Identity and Sign-In

- **Sign-in methods:** Google, Microsoft, and email plus password, where the email is the
  username. No other method may be added without amending this constitution.
- Admins MUST configure sign-in providers in the app. Credentials are stored encrypted in D1 and
  take effect without a redeploy. Sign-in providers MUST NOT be configured through environment
  variables.
- **Settings at two levels:**
  - **Deployment admin:** turns each sign-in method on or off and enters each provider's
    credentials, once for the whole deployment. Sets the company email domains, once for the
    whole deployment. Turns **"Require company email domains"** on or off.
  - **Workspace admin:** decides only whether people on the company domains join the workspace
    automatically, and with which default role. Auto-join MUST NOT grant the workspace Admin
    role.
  - Workspaces MUST NOT restrict sign-in methods or define their own allowed domains.
- **Domain enforcement:** "Require company email domains" MUST be off by default. While it's on,
  only accounts on the company domains can sign in, accept invitations or be invited. Before it's
  turned on, the deployment admin MUST be shown the accounts it will block, and turning it off
  MUST restore their access. Only **verified** emails count as being on a company domain. An
  unverified provider email counts as outside the domains, because anyone can set one to a
  company address.
- **Sign-up flow:** it follows Kaneo's, with these differences:
  - Guest and anonymous access MUST NOT exist.
  - Sign-up MUST be closed by default.
  - **Setup code:** the operator sets a one-time setup code as a deployment secret
    (`SETUP_CODE`) when deploying. The product MUST NOT generate, print, display or log it.
    - Only someone who enters it can create the first account, which becomes the deployment
      admin. The code then stops working, even under simultaneous attempts.
    - Before the deployment is claimed, the code can be replaced only by setting a new secret,
      never from the web UI.
    - Without the secret, the setup screen explains how to set one, and no account can be
      created.
  - After the claim, people join only by invitation, or by auto-joining through a company domain
    with a verified email.
  - An invitation carries a role and MAY be limited to certain projects.
  - Turnstile captcha is optional.
- **Password reset:** by emailed link once email is configured. Before that, an admin resets
  passwords from the admin panel.
- Every credential type MUST resolve to one principal, in one middleware. That covers cookies,
  bearer tokens, API keys, device login, MCP OAuth 2.1 and plugin tokens.
- Auth features MUST come from better-auth and its plugins, following Principle XVII. That
  includes organizations, API keys, device login and the OAuth 2.1 provider.
- **Secure defaults:**
  - Rate limiting is always on, keyed by `cf-connecting-ip`.
  - The Worker refuses to start without an auth secret.
  - Password hashing is benchmarked against the CPU limit before each release.

**Rationale:** this is an internal company tool. Secure defaults matter more than an easy first
sign-up.

### VIII. Data Model Before Features

- **Join tables** MUST be used for labels, assignees and followers. Tasks support multiple
  assignees from day one.
- **Ordering** MUST use fractional ranks, so moving a task writes one row.
- **Status categories:** every status column MUST have one of: backlog, todo, in progress, done,
  cancelled. Columns come from workflow templates (Principle XVI).
- **Hierarchy** follows Principle XII. The relations table covers only `blocks` and `related`.
- **Custom fields** MUST be defined per workspace. They MAY be bound to specific projects.
- **Attribution:** every activity entry MUST record who acted and through what: the app, the API,
  MCP or a plugin.
- **Column conventions:**
  - timestamps in UTC epoch milliseconds
  - enum values enforced with `CHECK` constraints
  - text IDs generated by the app
  - soft-deleted tasks

**Rationale:** data-model mistakes are the expensive ones to undo. Kaneo's label copies and
integer ordering are the examples to avoid.

### IX. AI Through MCP, Not Inside the Product

- In v1, AI means the MCP server. The product itself MUST NOT call any model.
- **MCP tools:**
  - The tools MUST cover the day-to-day work of the API, including search, hierarchy and
    comments. Administration and destructive actions (archive, delete, remove) stay in the app.
  - The server keeps no state per connection, and clients authenticate with OAuth 2.1 through
    better-auth.
  - Every action is credited to the user and marked as done through MCP, for example "Ana (via
    MCP)".
  - Tool descriptions are written for models and generated from the API schemas.
  - Permissions are enforced only by the API, never by what the client is told.
- **If AI is added inside the product later,** that requires an amendment, and the feature MUST:
  - be off by default
  - go through a single core gateway (`ai:invoke`) that applies the provider mode, spend caps
    and a kill switch
  - propose changes as suggestions that a person accepts, with the result credited to AI
  - cite its sources
  - never let a plugin call a model provider directly
- **Never build:**
  - estimate or story-point prediction
  - slip-risk scores
  - auto-closing stale tasks
  - unsolicited AI-written tasks or comments
  - natural-language reports
  - an in-house coding agent
  - rewrite buttons in every text box
  - a built-in chatbot

**Rationale:** usage evidence favors external assistants over AI features built into the product
(`ai-features-study.md`). This approach costs nothing to run and sends no data to a model.

### X. Scale Within One Database

- Search follows Principle XV.
- **Live updates:**
  - The server publishes a typed event to that project's Durable Object hub.
  - The hub fans it out over hibernating WebSockets.
  - Clients refetch the data or patch their cache.
  - The user who made the change MUST NOT receive their own change back.
- Every spec MUST state performance targets at a defined size, for example 10,000 tasks per
  project. It MUST also give a D1 query budget per endpoint.

**Rationale:** one single-threaded database means performance has to be budgeted up front.

### XI. Tests Are Part of Done

- Tests MUST run in the Workers runtime with `@cloudflare/vitest-plugin` (Vitest 4.1 or later).
  They run against real D1, R2, Durable Objects and Queues, with storage isolated per test file.
- Authorization and isolation tests MUST NOT mock the database.
- Event delivery MUST be tested end to end: change, outbox, Queue, plugin or webhook, then the
  API callback. The tests cover retries, the dead-letter queue and auto-disable.
- Every user-facing flow MUST have an end-to-end browser test. Browser tests run locally
  (`pnpm test:e2e`), not in CI.
- CI MUST enforce coverage thresholds for auth, permissions, the plugin runtime, the outbox,
  webhooks and search.

**Rationale:** tests that never ran don't count. Mocked security tests prove nothing about
security.

### XII. Task Hierarchy (Nested Subtasks)

- **Subtasks are full tasks.** A subtask has its own status, assignees, dates, labels, comments,
  custom fields and time entries.
- **`parent_id`** is the only source of truth for the hierarchy.
- **Depth:** at most 5 levels in total, meaning a top-level task plus 4 levels of subtasks.
  Anything deeper MUST be rejected with a message that says where the limit was hit.
- **Same project:** subtasks MUST live in their parent's project. Moving a task to another
  project moves its whole subtree.
- **No cycles:** a task MUST NOT be placed under one of its own descendants.
- **Queries:** the ancestor chain and the subtree MUST each be fetched in a single query.
- **API and events:**
  - Task responses MUST include `parentId` and an `ancestors` array (`id`, `number`, `title`),
    ordered from the top-level task down.
  - Events carry `parentId` and `ancestorIds`.
  - Moving a task to a new parent is a separate operation that emits `task.reparented`.
- **UI:**
  - Task detail shows a clickable breadcrumb of all ancestors.
  - Cards, list rows and search results show the chain in short form (`Top › … › Parent`). The
    full chain appears on hover or focus.
  - The list view is a collapsible tree.
  - Whether subtasks appear as their own cards on the board is a per-project setting.
  - Progress counts all descendants.
  - Subtasks are added inside the parent's detail view, at any level.
  - A task can be moved to a new parent by drag and drop or with a "Move to parent…" action.
- **Behavior:**
  - Completing a parent that still has open subtasks MUST ask the user first. Subtasks are never
    changed automatically.
  - Archiving or deleting a parent shows how many subtasks are affected, then soft-deletes the
    whole subtree. Restoring the parent restores the subtree.

**Rationale:** nested work is central to the product. A user always has to be able to see where
a subtask sits.

### XIII. Clear Communication Comes First

- **Talking inside tasks:**
  - Comments support Markdown, pasted images, @mentions, replies one level deep, reactions,
    quote-replies and resolvable threads.
  - Task references such as `PROJ-42` and task links show the task's title and status.
  - Edited comments are marked as edited, and drafts survive closing the page.
  - Comments appear live.
- **Staying in the loop:**
  - The creator, assignees, commenters and anyone mentioned follow a task automatically. Anyone
    can follow or unfollow manually.
  - The inbox groups notifications by task and deep-links to the exact change.
  - People MUST NOT be notified about their own changes.
  - Bursts of changes to one task merge into a single notification.
  - Mentions and assignments always notify. Everything else defaults to a digest.
  - Each person chooses, per event type, how they hear about it: in the app, by email or in chat.
    Daily or weekly digests are available.
- **Clear product language:**
  - `GLOSSARY.md` defines the terms. The UI, API, docs and plugin reference MUST use those terms
    word for word.
  - Errors state what happened, why, and what to do next. API errors carry both a sentence and a
    code.
  - Empty states give the next step, and destructive confirmations state the consequence.
  - Activity entries read as sentences.
  - All strings go through the translation catalog from day one.
- **Reaching people outside the app:**
  - Reply-by-email is optional and needs a provider with inbound webhooks. It strips quotes and
    signatures, and the sender must match a known user.
  - Slack and Microsoft Teams plugins post notifications and show link previews.
  - Every task and comment has a stable link that survives the login redirect.
  - Public sharing is off by default. An admin can enable it per project.
  - Tasks offer "Copy as Markdown" and "Copy branch name".
- **Retention:** notifications are kept for 30 days after their last update, then deleted by a
  scheduled cleanup. Delivery logs are kept for 30 days after they were written, then deleted
  by the same cleanup. Comments are kept forever.
- **Enforcement:** every spec MUST include a Communication section that answers:
  - who needs to know
  - how they're told
  - exactly what the UI and the messages say

**Rationale:** the user ranks ease of communication as the most important quality.

### XIV. Outbound Webhooks

- Webhooks are a built-in plugin that uses the shared event catalog. The v1 triggers:

  | Trigger | Event |
  |---|---|
  | Project created | `project.created` |
  | Task or subtask created | `task.created`, which carries `parentId` and `depth` |
  | Comment added | `comment.created` |
  | File attached | `attachment.added` |
  | Priority changed | `task.priority_changed` |
  | Status changed | `task.status_changed`, with the old and new status and their categories |

- Workspace admins create webhooks for a whole workspace or for chosen projects. Each webhook
  has a URL, a list of events and a generated signing secret. Webhooks can be managed in the
  app, through the API and through MCP.
- A webhook MUST only include data from projects its creator can see.
- **Payloads** carry:
  - a version and a unique event ID
  - the time, workspace, project and actor
  - the IDs and changed fields
  - a plain-English summary and a link

  Comment bodies are capped in size. Attachments are described by metadata and an in-app link.
  Payloads MUST NOT include file contents or public download links.
- **Delivery:**
  - Webhooks use the outbox and Queue, so delivery is at least once, with no ordering guarantee
    and a `sequence` number.
  - Every request is signed with HMAC-SHA256 over the timestamp and body, so replays can be
    rejected.
  - Failed deliveries are retried with backoff for about 24 hours.
  - After repeated failures the webhook is disabled automatically, and the admin MUST be
    notified.
- **Admin tools:** a "Send test event" button, a delivery log kept for 30 days, and one-click
  redelivery.
- **Network:**
  - An SSRF guard blocks localhost, link-local and cloud metadata addresses.
  - Workers can't reach a private network, so the docs MUST tell admins that internal receivers
    need a public address or a Cloudflare Tunnel.

**Rationale:** webhooks let companies wire the tool into their own systems without asking for a
plugin.

### XV. Search Tasks

- **Where search lives:**
  - Every project view (board, list, backlog, calendar) has a filter box that narrows the visible
    tasks as you type.
  - Global search (`mod+K` or `/`) covers everything the user can see.
- **What it searches:**
  - The task number. `PROJ-42` is an exact match and jumps straight to the task.
  - Title and description.
  - Comments, behind an "include comments" toggle.
- **Query syntax:** free text combined with filters.
  - The filters: `assignee:`, `status:`, `is:<category>`, `priority:`, `label:`,
    `due:`/`created:` with relative or absolute dates, and `parent:` for a subtree.
  - Any filter can be negated with `-`.
  - Every filter also exists as a dropdown chip, so nobody has to learn the syntax.
- **Results:**
  - Ranked by relevance, with the matched words highlighted.
  - A subtask in the results shows its ancestor chain. In tree views, the ancestors of a match
    stay visible, dimmed.
  - Results MUST respect permissions.
- **Sharing:** the search lives in the URL, so a link reproduces it.
- **No saved searches in v1.** A built-in "My tasks" view shows everything assigned to the user
  across projects, grouped by status category.
- **Parity:** the same query language MUST work in the API and in the MCP `search_tasks` tool.
- **Implementation:**
  - SQLite FTS5 with prefix matching and BM25 ranking.
  - The search index is updated in the same `batch()` as the write it reflects.
  - `LIKE` scans MUST NOT be used. D1 also caps LIKE patterns at 50 bytes.
- **Speed:** results MUST return within 200 ms at 10,000 tasks per project. CI measures this.

**Rationale:** finding work fast is a core need, and the single-database limits rule out naive
scans.

### XVI. Workflow Templates (Default Columns)

- **Templates:**
  - A workflow template is an ordered list of columns. Each column has a name, color, icon and
    status category.
  - Deployment admins manage company templates, one of which is the company default.
  - Workspace admins manage workspace templates and pick their workspace's default.
  - The product ships with an editable starter template: To Do, In Progress, Done.
- **New projects:** a project is created from a template. The workspace default is preselected,
  and any other template can be chosen.
- **Linked projects:** by default a project stays linked to its template. Its columns are the
  template's columns, not copies.
  - Adding or renaming a template column applies to every linked project.
  - Removing a column MUST ask where its tasks move to. The confirmation shows how many tasks in
    how many projects are affected.
- **Detaching:** where the workspace allows it, a project can detach and get its own copy of the
  columns. Workspaces can lock this. Re-linking needs a column-by-column mapping.
- A column belongs to exactly one template or to one detached project. Re-mapping tasks between
  columns runs in chunked batches.
- Changes emit `workflow.updated` and `project.workflow_changed`.

**Rationale:** companies use different workflows, and setting columns up project by project is
tedious. Status categories keep cross-project features working whatever the columns are called.

### XVII. Reuse Before Building

- General-purpose and infrastructure modules MUST NOT be hand-rolled when a better, already-written
  alternative exists. Each need MUST be met by the first of these that fits:
  1. a platform feature (Workers or Cloudflare)
  2. a feature of a dependency the project already uses
  3. a well-maintained library
  4. custom code
- **A library qualifies only if it:**
  - runs on Workers, using web-standard APIs, with no Node-only or native modules
  - has an AGPL-compatible license
  - is maintained, with a release in roughly the last 12 months
  - is typed
  - is small enough for the Worker bundle and the web app's size budget
- **Writing a module ourselves needs a written justification** in the feature's `research.md`. It
  names the alternatives considered and why each was rejected, for example:
  - it doesn't run on Workers
  - its license doesn't fit
  - it's unmaintained
  - it's too heavy
  - it doesn't meet the requirement
- Every plan's Constitution Check MUST list the feature's custom-built modules, each linked to its
  justification.
- **Adding a dependency** still needs explicit approval from the project owner before it's
  installed. Reuse is the default, but each dependency is the owner's decision.
- **Domain logic is exempt.** Code that implements this product's own rules (permissions,
  workspace rules, the account-creation gate) is the product. It doesn't need a library search.

**Rationale:** code we write ourselves is code we have to test, secure and maintain. Proven
modules carry fewer bugs and free effort for the product itself.

## Platform Constraints

- **File uploads:** presigned R2 URLs only work on the S3 endpoint, not on custom domains, and
  only for PUT. Browser uploads MUST either PUT directly to the S3 endpoint with CORS configured,
  or go through a Worker proxy.
- **Email:**
  - Cloudflare email services MUST NOT be used.
  - The deployment admin configures email in the app, as either SMTP (port 465 or 587) or an
    HTTP email API. Credentials are encrypted in D1, and a "Send test email" button checks the
    setup.
  - Port 25 is blocked on Workers, and `sendmail` can't run there because there is no host
    machine.
  - Without email configured, notifications stay in the app and admins reset passwords.
  - Reply-by-email needs a provider with inbound webhooks.
- **Long jobs:** imports and bulk changes run as Workflows. Cron Triggers only enqueue work.
- **Config:** bindings and secrets are declared in the Wrangler config and validated at startup.
  The Worker MUST fail fast when a required one is missing. `SETUP_CODE` is the one optional
  secret: without it, the Worker starts and shows the setup explanation (Principle VII). Sign-in
  and email providers are configured in the app.
- **Outbound requests:** all outbound calls, from webhooks and plugins alike, MUST pass the SSRF
  guard. Stored secrets MUST be encrypted at rest.
- **Self-hosting:** a company self-hosts by deploying to its own Cloudflare account on the Workers
  Paid plan. This MUST be documented and tested in CI.
- **License:** AGPL. There MUST be no closed-source features.
- **Toolchain:** stable TypeScript and Wrangler. Using bleeding-edge tooling needs a written
  rationale.
- **Supply chain:**
  - Dependency updates wait out a minimum release age.
  - GitHub Actions are pinned to commit SHAs.
  - Secret scanning runs in CI.

## Development Workflow & Quality Gates

- **Spec and plan:**
  - Every feature goes through spec, plan and tasks.
  - Every spec MUST include the Communication section (Principle XIII), a performance target and
    a D1 query budget (Principle X).
  - Every `plan.md` MUST pass a Constitution Check against Principles I–XVII. Each violation
    needs a written justification, or the plan doesn't pass.
  - The Constitution Check MUST include a "Custom modules" table listing each hand-written
    general-purpose module and its `research.md` justification (Principle XVII).
- **CI gates on every PR:**
  - format and lint, with one formatter and one linter
  - typecheck
  - OpenAPI drift check
  - plugin reference drift check
  - translation-key check
  - runtime tests
  - coverage thresholds
  - the upgrade-from-previous-release test
- **Commits:** conventional commits, with the pre-commit hooks mirroring the CI lint gate.
- **Extension points:** changing one requires a constitution amendment (Principle V).

## Governance

- **Precedence:** this constitution overrides every spec, plan and practice. Every review MUST
  check compliance.
- **Amendments:** an amendment is a PR containing the change, a rationale and a migration note for
  any affected specs or code.
- **Versioning:** semantic versioning.
  - MAJOR: a principle is removed or redefined.
  - MINOR: a principle or section is added, or guidance is materially expanded.
  - PATCH: wording only.
- **Reviews:** a compliance review happens at every plan's Constitution Check, and whenever a
  feature touches plugins, auth, isolation or the data model.
- **Background references:** `kaneo-study.md`, `ai-features-study.md` and
  `cloudflare-platform-facts.md`. The platform limits cited here MUST be re-verified against
  Cloudflare's docs before any plan relies on a specific number.

**Version**: 2.4.0 | **Ratified**: 2026-11-27 | **Last Amended**: 2026-12-03
