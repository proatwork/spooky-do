# Feature Specification: Plugins

**Feature Branch**: `011-plugins`

**Created**: 2026-11-30

**Status**: Draft

**Input**: User description: "Plugins (roadmap row 011, constitution IV and V): the plugin system: every plugin is its own Worker reached through a service binding, with no database, storage or secret bindings, acting only through the public API with a scoped token given at install time; after-hooks only, delivered from the outbox at least once with idempotency keys and per-subject sequence, retried with backoff and then dead-lettered; small payloads; per-plugin timeout, rate limit and query budget; a delivery log workspace admins can read and replay. The plugin reference is the contract: extension points, a versioned event catalog with documented triggers, payloads, idempotency and scopes, a generated REFERENCE.md and JSON Schemas with CI drift checks, a hand-written GUIDE.md, a plugin template and a fake event harness."

## Clarifications

### Decisions made by the owner

- **Scope and order** (2026-11-29): 011 is the plugin system; 012 builds outbound webhooks on it.
  Slack, Teams and GitHub aren't part of this run.
- **Built autonomously** (2026-11-29): Claude decides product questions and records them here.
- **No E2E for now** (2026-11-30): verification is by unit and integration tests only.

### Decisions made while specifying (2026-11-30)

- **Plugins come with the deployment.** Each plugin lives in this repository, is deployed as its
  own Worker, and is bound to the core with a service binding in the core's configuration. The
  deployment's available plugins are the ones it binds. There's no marketplace and no upload.
- **Workspace admins install plugins in their workspace.** Installing creates the plugin's own
  member of the workspace and its scoped token. Uninstalling removes both and stops deliveries.
  The member is a robot account: it can't sign in and appears as the plugin's name, marked
  "Plugin", wherever it acts.
- **Plugins act only through the API with scoped tokens.** The token is sent with each delivery and
  each scheduled run, not stored by the plugin. It grants exactly the scopes in the plugin's
  manifest, within the one workspace. Changes it makes are attributed to the plugin ("via a
  plugin").
- **Extension points in 011:**
  - event subscriptions;
  - scheduled tasks;
  - settings, with secret fields encrypted at rest;
  - plugin storage;
  - outbound hosts, declared in the manifest and checked in review.

  Inbound webhooks, actions (task menu and palette commands) and task decorations are listed in
  the reference as **planned**. They're built with the first plugin that needs them; none of
  this run's plugins does. The reference says so, so no plugin uses them before they exist.
- **The event catalog** is versioned (all events are version 1). Events whose source doesn't exist
  yet are listed as **reserved**: they're documented, but nothing fires them yet. That covers
  attachments, time entries, `project.deleted` and `task.deleted` (nothing is hard-deleted today),
  `member.joined` and `member.removed` (membership changes don't go through the outbox yet), and
  `workflow.updated` (template changes are audited, 009). Every other catalog event fires from the
  outbox.
- **Task events are derived from recorded changes.** One recorded change can raise several
  catalog events. A move to a done column raises `task.moved`, `task.status_changed` and
  `task.completed`; an assignee change raises `task.assigned` and `task.unassigned` for each
  person. All carry the change's idempotency key plus the event name, and the task's `sequence`.
- **Moves made by workflow changes** (009 re-maps) raise `task.moved` with `reason`, like any other
  move, so plugins see every column change.
- **Deliveries retry 5 times** over about an hour (1, 5, 15 and 40 minutes), then are marked
  failed. A failed delivery can be replayed from the log; replaying sends the same event and
  idempotency key again.
- **Limits per plugin**, from its manifest within core maximums:
  - a timeout per call (default 10 s, at most 30 s);
  - an API rate limit (default 60 requests a minute per installation);
  - a query budget per API request (default 6);
  - storage of 1 MB and 1,000 keys per installation.
- **The delivery log is kept 30 days**, like the email delivery log (007).
- **Plugins never get workspace data in the event beyond IDs and changed fields** (IV "small
  payloads"); they read more through the API.

### Decisions made while building (2026-11-30)

- **One rate limit for every plugin:** 60 API calls a minute per installation, the rate-limit
  binding's own limit. Bindings can't be set per call, so manifests don't declare one.
- **Events name the subject as the API does:** `subject.ref` is the task number (`ONB-12`) or the
  project key, because API paths take those, not IDs.
- **Calls name the plugin's own member** (`installation.robotUserId`), so a plugin can ignore its
  own changes without ignoring every plugin's.
- **The API origin** a plugin calls is the deployment's address as the installing admin used it,
  saved with the installation and refreshed when its settings change.
- **Scheduled runs aren't retried:** a failed run waits for the next matching minute.
- **Archived workspaces pause deliveries** rather than dropping them (review finding: the edge
  cases said both "still delivered" and "stop"); nothing is lost if the workspace is restored.
- **Plugins read comment text only with `comments:read`:** project activity needs it, and search
  ignores `comments=1` without it.
- **Approving new permissions** replaces the installation's scopes with the manifest's, so scopes
  a newer manifest dropped go too.
- **The reference is regenerated** with `pnpm plugins:docs` and checked with
  `pnpm plugins:docs:check` (CI); the server test suite fails on drift too.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Install a plugin in a workspace (Priority: P1)

Raj, a workspace admin, opens Workspace → Plugins, sees the plugins this deployment offers, reads
what each one does and which permissions it asks for, fills in its settings and installs it. Later
he changes a setting and finally uninstalls it.

**Why this priority**: nothing a plugin does happens until it's installed.

**Independent Test**: as a workspace admin, install the sample plugin with settings, check its
member and token exist with the manifest's scopes, change a secret setting (never shown back),
then uninstall and check it can no longer act.

**Acceptance Scenarios**:

1. **Given** Workspace → Plugins, **Then** Raj sees each available plugin with its name,
   description, the events it listens to, the permissions it asks for ("Read tasks", "Write
   comments") and the external sites it contacts.
2. **Given** a plugin with settings, **When** he installs it, **Then** a form built from the
   plugin's settings schema asks for them; required fields must be filled; secret fields are
   write-only.
3. **Given** an installed plugin, **Then** it appears in Members as "{plugin} (Plugin)", and its
   changes show "via a plugin" in timelines.
4. **Given** an installed plugin, **When** Raj changes its settings, **Then** the next delivery
   uses them; secret fields show "Saved. Enter a new value to replace it."
5. **Given** he uninstalls it, **Then** it stops receiving events at once, its token stops working,
   its member is removed, its storage is deleted, and its past changes keep their attribution.
6. **Given** a Member or Viewer, **Then** they see installed plugins but can't install, change or
   uninstall them.

---

### User Story 2 - Plugins hear about changes, reliably (Priority: P1)

The sample plugin listens to `task.completed` and `comment.created`. When Bo completes a task, the
plugin receives the event within seconds, exactly as the reference describes, and can read the task
through the API with its token. If the plugin is down, the event is retried and arrives once it's
back.

**Why this priority**: event hooks are the point of plugins (IV).

**Independent Test**: install the sample plugin, make changes, and check which events it receives,
their payloads, idempotency keys and sequences; make the plugin fail and check the retries.

**Acceptance Scenarios**:

1. **Given** an installed plugin subscribed to `task.completed`, **When** a task moves to a done
   column, **Then** the plugin receives one `task.completed` event with the task's ID, project,
   column, the change's actor and `via`, an idempotency key and the task's sequence.
2. **Given** events the plugin isn't subscribed to, **Then** it never receives them.
3. **Given** the plugin's Worker answers with an error or times out, **Then** the delivery is
   retried after 1, 5, 15 and 40 minutes, and marked failed after the fifth attempt.
4. **Given** the same event delivered twice (a retry after an unacknowledged success), **Then** it
   carries the same idempotency key.
5. **Given** a plugin's token, **When** it calls an API operation inside its scopes and workspace,
   **Then** it works; outside its scopes or workspace, **Then** it's refused.
6. **Given** a plugin making too many calls, **Then** they're refused with "rate limited" until the
   minute passes, without affecting other plugins or people.
7. **Given** two workspaces with the plugin installed, **Then** each installation receives only its
   own workspace's events.

---

### User Story 3 - See what was delivered and replay failures (Priority: P2)

Raj opens a plugin's delivery log, sees each event sent with its status, attempts and the plugin's
answer, and replays the ones that failed while the plugin's endpoint was down.

**Why this priority**: required by IV, and needed to trust plugins, but plugins work without it.

**Independent Test**: produce delivered, retrying and failed deliveries, read the log, replay a
failed one and check it's delivered again with the same idempotency key.

**Acceptance Scenarios**:

1. **Given** an installed plugin, **When** Raj opens its log, **Then** he sees its deliveries,
   newest first: event, subject, status (delivered, retrying, failed), attempts, last answer and
   time; with a filter by status.
2. **Given** a failed delivery, **When** he replays it, **Then** it's sent again as a new attempt
   with the same event and idempotency key, and the log shows the outcome.
3. **Given** many failed deliveries, **When** he chooses "Replay all failed", **Then** they're
   queued again, up to 500 at a time.
4. **Given** entries older than 30 days, **Then** they're gone.

---

### User Story 4 - Plugins run on a schedule and keep their own data (Priority: P2)

A plugin declares a daily task at 06:00 UTC and keeps a cursor in its storage between runs.

**Why this priority**: needed by integrations that poll or summarise; event hooks come first.

**Independent Test**: trigger the core's cron at a matching minute, check each installation's run
and token; write, read and delete storage keys through the API within the quota.

**Acceptance Scenarios**:

1. **Given** a plugin declaring `0 6 * * *`, **When** the core's minute cron runs at 06:00 UTC,
   **Then** each of its installations gets one scheduled run, with its token and settings.
2. **Given** a plugin's token, **When** it stores, reads, lists and deletes keys, **Then** they're
   its own, per installation, invisible to other plugins and installations.
3. **Given** storage at its quota, **When** the plugin writes more, **Then** it's refused with a
   clear error, and nothing is lost.

---

### User Story 5 - Build a plugin against a complete contract (Priority: P1)

Claude builds the webhooks plugin (012) by reading only the plugin reference and guide, starting
from the template, and testing it with the fake event harness.

**Why this priority**: the contract is what makes plugins reliable (V); 012 depends on it.

**Independent Test**: regenerate the reference and check it matches the committed one; build the
template plugin from scratch with the guide; run its tests in the Workers runtime with the
harness.

**Acceptance Scenarios**:

1. **Given** the code, **When** the reference is generated, **Then** `docs/plugins/REFERENCE.md`
   and its JSON Schemas list every extension point (built and planned), every catalog event
   (fired and reserved) with its trigger, payload schema, example, idempotency key, sequence
   behaviour and the scopes to act on it, the manifest schema, the scopes and the API operations
   each scope allows.
2. **Given** a change to an event, scope or manifest field without regenerating, **Then** CI fails.
3. **Given** the template, **Then** it contains a manifest, a README, a working Worker and tests that
   run against the fake event harness.
4. **Given** the harness, **Then** a plugin's tests can send it any catalog event, a scheduled run
   and settings, and stub the API it calls.

---

### Edge Cases

- **A plugin missing from the deployment** (its binding removed) while installed: deliveries fail
  with "This plugin isn't available in this deployment"; the plugins page says so.
- **A plugin's manifest adds scopes in a new version:** existing installations keep their old
  scopes until an admin approves the new ones ("Review new permissions").
- **An event whose task was archived** before delivery: still delivered; the plugin finds the
  current state through the API.
- **A plugin acting on its own events:** its own changes raise events like anyone else's; the
  plugin receives them with `actor` set to itself, so it can ignore them.
- **Archived workspaces:** deliveries wait (they're recorded, not sent) and go out if the workspace
  is restored within the 30-day log; scheduled runs don't run; tokens are read-only.
- **Removed from the deployment's bindings mid-retry:** the retry fails as above.
- **A leaked token:** tokens are bearer tokens, so each one expires 15 minutes after the delivery
  or run it came with, works for one installation only, and stops at once when the plugin is
  uninstalled.
- **Huge changes** (a bulk re-map of 10,000 tasks): one event per task, delivered in queue batches
  within the plugin's rate limits; nothing is dropped.

## Requirements *(mandatory)*

### Functional Requirements

**Installing**

- **FR-001**: The deployment's plugins MUST be those bound to the core with service bindings,
  each with a manifest in the repository.
- **FR-002**: Workspace admins MUST be able to install, configure and uninstall plugins in their
  workspace; Members and Viewers see them read-only.
- **FR-003**: Installing MUST create the plugin's robot member and record the scopes the manifest
  asks for; uninstalling MUST revoke its access, stop deliveries and delete its storage.
- **FR-004**: Settings MUST be validated against the manifest's schema; secret fields MUST be
  encrypted at rest and never returned.
- **FR-005**: A new manifest version that asks for more scopes MUST keep the old scopes until an
  admin approves the new ones.

**Events and delivery**

- **FR-006**: Every committed change MUST raise the catalog events it implies, delivered to every
  installation in the change's workspace subscribed to them, at least once, with an idempotency key
  and the subject's sequence.
- **FR-007**: Events MUST carry IDs and changed fields only, under 64 KB.
- **FR-008**: A failed delivery MUST be retried after 1, 5, 15 and 40 minutes, then marked failed.
- **FR-009**: Each call to a plugin MUST stop at the plugin's timeout.
- **FR-010**: Workspace admins MUST be able to read each plugin's delivery log and replay failed
  deliveries, singly or all; entries MUST be deleted after 30 days.

**Acting through the API**

- **FR-011**: Every delivery and scheduled run MUST carry a token valid for 15 minutes, scoped to
  the installation's workspace and approved scopes, and accepted only by the operations those scopes
  allow.
- **FR-012**: Plugin API calls MUST be rate limited per installation and held to the plugin's
  query budget per request.
- **FR-013**: Changes made with a plugin token MUST be attributed to the plugin's member, via
  "plugin".
- **FR-014**: Plugins MUST be able to store, read, list and delete their own keys per installation,
  within the quota.
- **FR-015**: Scheduled tasks MUST run from the core's minute cron, once per installation per
  matching minute.

**Contract**

- **FR-016**: The plugin reference (markdown and JSON Schemas) MUST be generated from code, and CI
  MUST fail when the committed reference differs from what the code generates.
- **FR-017**: The catalog MUST document each event's trigger, payload schema with an example,
  idempotency key, sequence behaviour and the scopes needed to act on it, and mark reserved events.
- **FR-018**: The repository MUST contain a guide, a plugin template with tests, and a fake event
  harness that runs in the Workers runtime.
- **FR-019**: Plugin Workers MUST NOT have database, storage or secret bindings (checked by a
  test over every plugin's configuration).

### Key Entities

- **Plugin**: a bound Worker with a manifest: name, version, description, events, scopes,
  settings schema, schedules, outbound hosts, limits.
- **Installation**: a plugin in one workspace: its robot member, approved scopes, settings
  (secrets encrypted), status.
- **Catalog event**: a named, versioned event derived from recorded changes.
- **Delivery**: one event to one installation: status, attempts, last answer, times; replayable.
- **Plugin token**: short-lived, scoped access for one installation.
- **Plugin storage entry**: a key and value per installation.

## Performance and Query Budget *(constitution Principle X)*

Defined size: 10 plugins installed per workspace, 200 workspaces, and 003's change volumes (bulk
re-maps of 10,000 tasks).

- An event MUST reach a subscribed plugin within 10 seconds when the plugin answers at once.
- Fanning out a recorded change to installations MUST NOT slow the request that made it (the
  outbox does it after commit).
- A 10,000-task re-map MUST be delivered without loss, within each plugin's rate limit.
- Database queries per request (session lookup included):

| Request | Budget |
|---|---|
| List plugins and installations | 3 |
| Install, change settings, uninstall | 4 |
| One page of a delivery log | 3 |
| Replay one / all failed | 4 |
| Plugin API call (token check) | the operation's budget, the token check replacing the session |
| Storage read, write, list, delete | 3 |

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| Plugins page | Everyone | Workspace → Plugins | "Plugins add features to this workspace. Each one only does what its permissions allow." |
| No plugins | Everyone | Plugins page | "This deployment doesn't offer any plugins yet." |
| Permissions | Workspace Admins | Install dialog | "{plugin} asks to: {permissions}." and "It contacts: {hosts}." |
| Installed | Workspace Admins | Toast | "{plugin} is installed." |
| Uninstall | Workspace Admins | Confirmation | "Uninstall {plugin}? It stops at once, and its saved data is deleted. What it already did stays." |
| Secret saved | Workspace Admins | Settings form | "Saved. Enter a new value to replace it." |
| New permissions | Workspace Admins | Plugins page | "{plugin} was updated and asks for more permissions: {permissions}. It keeps its current ones until you approve." |
| Unavailable | Workspace Admins | Plugins page | "This plugin isn't available in this deployment any more. Uninstall it, or ask the deployment admin." |
| Robot member | Everyone | Members, timelines | "{plugin} (Plugin)"; timelines: "via a plugin" |
| Delivery statuses | Workspace Admins | Delivery log | "Delivered", "Retrying", "Failed" |
| Redeliver | Workspace Admins | Delivery log | "Redeliver"; "Redeliver all failed" (renamed by 012) |
| Replayed | Workspace Admins | Toast | "{count} deliveries queued again." |
| Log empty | Workspace Admins | Delivery log | "Nothing delivered in the last 30 days." |
| Log retention | Workspace Admins | Delivery log footer | "Deliveries are kept for 30 days." |
| Rate limited | Plugin (API) | Error | `RATE_LIMITED`: "Too many requests from this plugin. Try again in a minute." |
| Out of scope | Plugin (API) | Error | `FORBIDDEN`: "This plugin isn't allowed to do that." |
| Storage full | Plugin (API) | Error | `STORAGE_FULL`: "This plugin's storage is full." |

All other wording follows `GLOSSARY.md`. New terms: Plugin, Installation, Event, Delivery,
Scope.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A workspace admin installs a plugin, from opening Plugins to installed, in under 2
  minutes.
- **SC-002**: Every catalog event that fires reaches every subscribed installation at least once,
  and no installation ever receives another workspace's event (automated tests).
- **SC-003**: A plugin token can't do anything outside its workspace and scopes (tests over every
  API operation).
- **SC-004**: The committed reference always matches the code (CI).
- **SC-005**: A plugin built from the template passes its harness tests without changes to the
  core.
- **SC-006**: A failed plugin never breaks or slows a person's request.

## Assumptions

- **Builds on** 006's outbox and drain, 007's encrypted secrets and delivery log pattern, 009's
  change actions, and the API of 001–010.
- **Plugins are first-party**, written by Claude in this repository (Product Context).
- **Webhooks (012)** are the first real plugin; this feature ships the template plugin as the
  working example.
- **MCP (013)** is skipped in this run.
