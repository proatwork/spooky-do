# Feature Specification: Outbound Webhooks

**Feature Branch**: `012-webhooks`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Outbound webhooks (roadmap row 012, constitution XIV, built as a plugin per IV): workspace admins create webhooks for the whole workspace or chosen projects, each with a URL, chosen events (project.created, task.created, comment.created, task.priority_changed, task.status_changed; attachment.added is reserved because 008 is skipped) and a generated signing secret shown once; payloads carry a version, the event ID, time, workspace, project, actor, IDs and changed fields, a plain-English summary and a link, comment bodies capped, never file contents; delivery through the outbox and Queue at least once with a sequence number, HMAC-SHA256 signature over timestamp and body, retries with backoff for about 24 hours, auto-disable after repeated failures with the admins notified; Send test event, a 30-day delivery log and one-click redelivery; SSRF guard; docs for internal receivers (public address or Cloudflare Tunnel). Built as the `webhooks` plugin on the 011 plugin system, which gains multi-instance plugins (one installation per webhook, sharing one robot member), per-installation event and project filters, an extended retry policy, auto-disable, test events, redelivery of any delivery and generated secrets. MCP management skipped (013 not in this run). Slack and Teams out of scope."

## Clarifications

### Decisions made by the owner

- **Scope** (2026-11-29): 012 is outbound webhooks only. Slack and Microsoft Teams aren't part of
  this run.
- **Built autonomously** (2026-11-29): Claude decides product questions and records them here.
- **No E2E for now** (2026-11-30): verification is by unit and integration tests only.

### Decisions made while specifying (2026-12-01)

- **Webhooks are a plugin** (constitution IV, XIV). The `webhooks` plugin is its own Worker, like
  the sample. It receives catalog events from the core and sends them on to the receivers'
  URLs. It reads anything else it needs through the API with its token.
- **One webhook is one installation of the `webhooks` plugin.** The plugin system gains plugins
  that can be added more than once per workspace ("multi-instance"). Each webhook therefore reuses
  what installations already have: the settings form, encrypted secrets, the delivery log,
  retries, replay and removal. Every webhook gets a name that admins choose.
- **One robot member per plugin per workspace.** All webhooks in a workspace act as the one
  "Webhooks (Plugin)" member. It is created with the first webhook and removed with the last.
- **Each installation can narrow its events and projects.** An admin picks which of the plugin's
  events an installation receives, and whether it covers the whole workspace or chosen projects.
  This works for every plugin. A plugin that's added once keeps all its events and the whole
  workspace by default.
- **v1 events** are `project.created`, `task.created`, `comment.created`,
  `task.priority_changed` and `task.status_changed`. `attachment.added` is **reserved** in the
  catalog because attachments (008) were skipped. The plugin can't subscribe to it until it fires.
  Adding it later is a new plugin version.
- **Catalog additions, compatible with version 1** (constitution XIV). Fields are added, none are
  removed:
  - `task.created` gains `depth`.
  - `task.status_changed` gains `fromColumnId`, so receivers get the old and new status.
  - `task.priority_changed` gains `fromPriority`.
- **`project.created` only reaches webhooks for the whole workspace.** A new project can't be one
  of a webhook's chosen projects yet.
- **Retries take about 24 hours.** A plugin's manifest can ask for the extended retry policy.
  Retries then come after 1, 5, 15 and 40 minutes, then 2, 6 and 15 hours: 8 attempts over about
  24 hours. Other plugins keep the 5 attempts over about an hour from 011. Webhooks ask for the
  extended policy.
- **Auto-disable.** An installation is disabled automatically when 5 deliveries in a row end
  failed, after all their retries, with no delivered one in between. This works for every plugin.
  - Test events don't count.
  - Neither do failures the core causes itself (plugin unavailable, workspace archived).
  - The workspace's admins are told by email when email is set up. The Plugins page always shows
    it.
  - The inbox isn't used, because its notifications belong to tasks.
- **A disabled installation gets nothing.** Events that happen while it's disabled aren't
  recorded, so enabling it again doesn't flood the receiver. Deliveries still waiting for a retry
  are marked failed ("Disabled"). After enabling, admins can redeliver them from the log.
- **Admins can disable and enable any installation by hand.** Enabling resets the failure count.
- **Generated signing secret.** A setting can be marked as generated. The core then creates the
  value and shows it once, when the webhook is created or the secret is regenerated. After that
  it is write-only like any secret. The secret is 32 random bytes, written as `whsec_` followed
  by base64url.
- **Signature.** Each request carries:
  - `PPM-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`
  - `PPM-Event`, the event name
  - `PPM-Event-Id`, the event ID, which is the same on every attempt
  - `PPM-Test: 1`, on test events only

  The timestamp is new on each attempt. The docs tell receivers to refuse timestamps older than
  5 minutes and to drop event IDs they've already handled.
- **SSRF guard.** One shared check, used when the URL is saved and again when the plugin sends.
  - The URL must be `https` on the default port or an explicit one.
  - No credentials in the URL.
  - Refused hosts:
    - `localhost` and `*.localhost`;
    - `.internal`, `.local`, and cloud metadata names such as `metadata.google.internal`;
    - IP literals in any form (dotted, decimal, octal, hex, IPv4-mapped IPv6) in a loopback,
      private, link-local, carrier-grade NAT, unspecified, multicast or reserved range.
  - Redirects aren't followed: a 3xx answer is a failure.
  - Internal receivers need a public address or a Cloudflare Tunnel. The docs say so.
- **Any public host.** The `webhooks` manifest declares `outboundHosts: ["*"]`, meaning "the
  addresses admins enter". Only plugins whose `url` settings pass the guard may declare it. The
  install dialog says "It contacts: the addresses you enter."
- **`url` settings in every plugin** pass the same guard when saved.
- **Send test event.**
  - An admin picks one of the webhook's events. The core then sends that event's catalog example,
    marked as a test, through the normal delivery path: plugin, signing, guard, delivery log.
  - It is tried once, without retries, and the result shows inline.
  - It never counts toward auto-disable.
  - Test payloads say `"test": true` and carry the example IDs.
- **Redeliver any delivery.** One-click redelivery now covers delivered deliveries too, not only
  failed ones. It sends the same event and event ID as a new attempt.
- **Payload** (version 1), a JSON object:
  - `version`, the event `id`, `event` (name), `occurredAt`, `sequence`, `test`;
  - `workspace` (`id`), `project` (`id`, `key`, `name`), `actor` (`id`, `name`, `via`);
  - `subject` (`type`, `id`, `ref`);
  - `data`: the event's IDs and changed fields from the catalog;
  - `task` (`id`, `ref`, `title`, `status`, `statusCategory`, `priority`, `parentId`, `depth`)
    for task and comment events;
  - `comment` (`id`, `body`, `truncated`) for `comment.created`. The body is cut at 2,000
    characters;
  - `summary`, one plain-English sentence, for example "Ana moved ONB-12 “Fix login” from In
    progress to Done.";
  - `url`, the link to the task or project in the app.

  Never file contents or download links. Payload summaries are English only (XIV says
  "plain-English").
- **Names come from one API read per event**, so a burst of events stays inside the plugin's API
  rate limit. When that read fails because the subject is gone, the payload goes out with IDs only
  and a generic summary.
- **Only data from projects the creator can see** (XIV). There are no project-level restrictions
  yet, and only admins create webhooks, so today that is the whole workspace.
  - A webhook is disabled automatically when its creator leaves the workspace ("Its creator left
    the workspace"). An admin who enables it again becomes its creator.
  - The robot reads with workspace-wide access. Once project restrictions exist, filtering by
    what the creator can see becomes a requirement for that feature.
- **Webhook URLs are for admins.** Members and Viewers see a webhook's name, events, projects and
  status, but not its URL. Signing secrets are never shown after creation.
- **At most 20 webhooks per workspace.**
- **Managed in the app and through the API.** MCP management waits for MCP (013), which isn't in
  this run.
- **The receiver's answer:** any 2xx is success. Everything else is a failure and is retried:
  another status, a 3xx, a timeout after 10 seconds, or a connection error. The first 500
  characters of the answer are kept in the log, as for every plugin.

### Decisions made while building (2026-12-01)

- **One read per event is a new operation.** The task API alone has no actor, column or project
  names, so a summary would take three reads, and bursts would hit the 60-a-minute rate limit.
  The plugin API gains `GET /api/plugin/events/{eventId}` behind a new scope, `events:read`
  (research R8). It works only for events the installation was sent. It returns the actor,
  project, task (with the old status and priority), comment, an English summary and the link.
  Slack and Teams can use it later.
- **Installation routes moved** to `/api/workspaces/{id}/installations/{installationId}/…`,
  because several installations of one plugin can't be addressed by plugin ID. Install stays on
  `/plugins/{pluginId}`. "Replay" became "Redeliver" and also works on delivered deliveries.
  Redelivering to a turned-off installation is refused with `PLUGIN_DISABLED`.
- **The payload's `task` also carries** `fromStatus`, `fromStatusCategory` and `fromPriority`,
  so receivers get the old values without reading `data`.
- **`depth` counts from 1 for a top-level task**, as the Task API does. It's null for tasks created
  before 012.
- **A test event is tried, then recorded once with its outcome**, so the request stays inside 4
  queries. The plugin's success note ("The receiver answered 200.") is what the log and the
  inline result show.
- **Plugin handlers may return `{ note }`**, which the delivery log shows. Webhooks use it for the
  receiver's status.
- **The signature timestamp comes from the plugin's own clock** on each attempt, so retries are
  signed afresh.
- **The auto-disable email is generic:** "The {item} {name} in {workspace} was turned off", with
  "It failed 5 deliveries in a row, so it was stopped. Fix the problem, then turn it back on in
  Workspace → Plugins." It goes to the workspace's admins through the 007 email provider, and is
  skipped when email isn't set up.
- **`url` settings in every plugin** must now be public `https`. In 011 `http:` was accepted.
- **Coverage thresholds** now cover the plugin runtime: `src/plugins/**`, `src/jobs/plugins.ts`,
  the outbox drain and the plugin repositories (constitution XI). The webhooks plugin's own code
  is covered by its harness tests and the core's end-to-end tests. The plugin package has no
  separate threshold.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Create a webhook (Priority: P1)

Raj, a workspace admin, wants the company's CI dashboard to hear when tasks change status in the
Platform project. He opens Workspace → Plugins and chooses "Add webhook" on Webhooks. He names it
"CI dashboard", enters `https://ci.example.com/hooks/ppm`, ticks "Status changed", and limits it
to Platform. He copies the signing secret, which is shown once.

**Why this priority**: nothing is sent until a webhook exists.

**Independent Test**: as a workspace admin, create a webhook with a URL, two events and one
project through the API. Check that the secret is returned once and never again, and that the
webhook is listed with its name, events, projects and status. Then try unsafe URLs and check each
one is refused with a clear error.

**Acceptance Scenarios**:

1. **Given** Workspace → Plugins, **Then** Webhooks shows its webhooks with name, URL (admins
   only), events, projects and status (Active, Disabled), and an "Add webhook" button.
2. **Given** the add dialog, **When** Raj enters a name, an `https` URL, at least one event and
   "Whole workspace" or chosen projects, **Then** the webhook is created and its signing secret is
   shown once, with "Copy" and "Copy this secret now. You won't see it again."
3. **Given** a URL that isn't `https`, points at localhost, a private or link-local address, a
   cloud metadata host, or carries a username or password, **Then** it is refused: "This address
   can't receive webhooks. Use a public https address."
4. **Given** a workspace with 20 webhooks, **When** he adds another, **Then** it is refused: "A
   workspace can have up to 20 webhooks."
5. **Given** an existing webhook, **When** he changes its URL, events or projects, **Then** the
   next event uses them. When he chooses "Regenerate secret", the new secret is shown once and the
   old one stops being used at once.
6. **Given** he deletes a webhook, **Then** it stops at once, with no further deliveries. If it
   was the last one, the Webhooks robot member is removed.
7. **Given** a Member or Viewer, **Then** they see the webhooks' names, events, projects and status,
   but no URL, and can't change anything.

---

### User Story 2 - Receivers get signed, readable events (Priority: P1)

When Bo moves PLAT-7 "Fix login" from In progress to Done, the CI dashboard receives a signed
`task.status_changed` request within seconds. It says who did what in plain English, links to
the task, and carries the old and new status.

**Why this priority**: the point of webhooks (XIV).

**Independent Test**: create webhooks with different events and projects. Make the five kinds of
change and check which receivers get which events. Check each payload's fields, summary, link
and signature. Check a comment longer than 2,000 characters is cut and marked truncated.

**Acceptance Scenarios**:

1. **Given** a webhook for `task.status_changed` in Platform, **When** a Platform task changes
   status category, **Then** the receiver gets one POST with:
   - the payload fields listed in Clarifications;
   - the old and new column and category;
   - a summary such as "Bo moved PLAT-7 “Fix login” from In progress to Done.";
   - the task's link;
   - a valid `PPM-Signature`.
2. **Given** the same webhook, **When** a task in another project changes, or a Platform task gets
   a comment, **Then** nothing is sent to it.
3. **Given** a webhook for `task.created`, **When** a subtask is created, **Then** the payload
   carries `parentId` and `depth`.
4. **Given** a webhook for `comment.created`, **When** a 5,000-character comment is posted,
   **Then** `comment.body` holds the first 2,000 characters and `comment.truncated` is true.
5. **Given** a webhook for the whole workspace with `project.created`, **When** a project is
   created, **Then** it receives the project's key, name and link.
6. **Given** a webhook for `task.priority_changed`, **Then** the payload carries the old and the
   new priority.
7. **Given** the receiver checks the signature with the secret, **Then** it matches. With another
   secret, or a changed body or timestamp, it doesn't.
8. **Given** two workspaces, **Then** a webhook never receives the other workspace's events.

---

### User Story 3 - Failures are retried, and a dead receiver is switched off (Priority: P1)

The CI dashboard is down for an afternoon. Deliveries keep retrying and arrive when it comes
back. Later the receiver is gone for good. After five deliveries fail for a whole day, the
webhook disables itself. Raj gets an email and sees it on the Plugins page, fixes the URL and
enables it again.

**Why this priority**: reliability is required by XIV and protects receivers and the deployment.

**Independent Test**:
- Make the receiver fail.
- Check that the 8 attempts come at the extended times, with a new timestamp and the same event ID
  each time.
- Make 5 deliveries in a row end failed. Check that the webhook is disabled, the admins are
  emailed, waiting deliveries are marked failed, and new events aren't recorded.
- Enable it again and check that deliveries resume.

**Acceptance Scenarios**:

1. **Given** the receiver answers 500, times out or redirects, **Then** the delivery is retried
   after 1, 5, 15 and 40 minutes, then 2, 6 and 15 hours, and marked failed after the eighth
   attempt.
2. **Given** a retry, **Then** it carries the same event ID and a new signature timestamp.
3. **Given** 5 deliveries in a row end failed with none delivered in between, **Then** the webhook
   is disabled. The admins get the email "The webhook {name} in {workspace} was turned off after
   repeated failures", and the Plugins page shows it.
4. **Given** a disabled webhook, **Then** events aren't recorded for it, and the ones waiting to
   retry are marked failed with "Disabled".
5. **Given** Raj enables it again, **Then** the failure count starts over and new events are
   delivered.
6. **Given** the sample plugin (which doesn't ask for extended retries), **Then** it keeps 5
   attempts over about an hour, and also auto-disables after 5 failed deliveries in a row.
7. **Given** the webhook's creator leaves the workspace, **Then** the webhook is disabled ("Its
   creator left the workspace").

---

### User Story 4 - Test, inspect and redeliver (Priority: P2)

Before telling the CI team it's live, Raj chooses "Send test event" and sees "Delivered (200)"
under the button. A week later the CI team reports a missed event. He opens the webhook's
delivery log, finds it, and redelivers it with one click.

**Why this priority**: required admin tools (XIV), but webhooks work without them.

**Independent Test**:
- Send a test event to a receiver that succeeds and to one that fails. Check the inline result,
  the log entry, the `test` flag and the header.
- Check that test failures don't count toward auto-disable.
- Redeliver a delivered entry and a failed one, and check both are sent again with the same event
  ID.

**Acceptance Scenarios**:

1. **Given** a webhook, **When** Raj sends a test event for one of its events, **Then** the receiver
   gets that event's example, signed and marked `"test": true`. The dialog shows "Delivered
   ({status})" or "Failed: {answer}".
2. **Given** a test event fails, **Then** it is not retried, and it doesn't count toward
   auto-disable.
3. **Given** the delivery log, **Then** each entry shows the event, subject, status, attempts, last
   answer and time. A filter narrows by status, and test entries are marked "Test".
4. **Given** any delivered or failed entry, **When** he chooses "Redeliver", **Then** it is sent
   again with the same event and event ID, and the log shows the outcome.
5. **Given** entries older than 30 days, **Then** they're gone.

---

### User Story 5 - Build integrations from the docs (Priority: P2)

A developer at Raj's company writes the receiver using only the webhook docs: the payload schema,
the headers, how to check the signature (with a code sample), the retry schedule and what each
answer means.

**Why this priority**: required by the constitution (V: webhook payloads in the generated
reference) and by XIV (docs for internal receivers).

**Independent Test**: regenerate the reference and check the webhook payload schema and its
example are there and match the code. Verify a signature by following the docs' steps.

**Acceptance Scenarios**:

1. **Given** the code, **When** the reference is generated, **Then** it includes the webhook payload
   schema (JSON Schema) and an example, and CI fails on drift.
2. **Given** the webhooks guide, **Then** it covers:
   - headers and signature checking, with timestamp tolerance and replay protection;
   - retries and auto-disable;
   - at least once delivery, no order, and `sequence`;
   - what to answer;
   - the SSRF rules;
   - the advice that internal receivers need a public address or a Cloudflare Tunnel.

---

### Edge Cases

- **The task is gone or archived** before the plugin reads it. An archived task is still sent with
  its current state. If the read fails because the task can't be found, the payload goes out with
  IDs only and the summary "A task changed in {project key}." It isn't retried forever.
- **A burst of events**, such as a bulk move of 500 tasks with 20 webhooks. Every event is
  delivered. Each delivery makes at most one API read, and reads over the rate limit are retried
  with the delivery.
- **A URL that becomes unsafe later**, for example after an edit that skipped the check. The plugin
  checks again before sending, and the delivery fails with "This address can't receive webhooks."
- **The receiver redirects.** The redirect isn't followed, and the delivery fails with the 3xx
  status.
- **Archived workspace.** Deliveries pause, as in 011.
- **A webhook edited while deliveries are waiting.** Retries use the current URL and secret.
- **An event the webhook no longer selects.** Deliveries already recorded still go out. New ones
  follow the new selection.
- **A webhook's project is archived.** The webhook keeps it selected. Events from that project stop
  because nothing changes there.
- **A comment with Markdown and mentions.** The body is sent as written, cut at 2,000 characters.
  It is never cut inside a character.
- **The Webhooks Worker is missing from the deployment.** Deliveries fail with "This plugin isn't
  available in this deployment" (011), and these don't count toward auto-disable.
- **Two admins edit one webhook at once.** The last save wins.

## Requirements *(mandatory)*

### Functional Requirements

**Plugin system additions (any plugin)**

- **FR-001**: A plugin's manifest MUST be able to declare that it can be added more than once per
  workspace, with a name for one item ("webhook"). Each installation then has a name chosen by
  the admin.
- **FR-002**: All installations of a plugin in a workspace MUST share one robot member. It is
  created with the first installation and removed with the last.
- **FR-003**: Each installation MUST have an event selection (a non-empty subset of the
  manifest's events) and a project selection (whole workspace, or chosen projects). Deliveries
  MUST be recorded only for events in both. Events not tied to a project (`project.created`) reach
  only whole-workspace installations.
- **FR-004**: A manifest MUST be able to ask for the extended retry policy: 8 attempts, retried
  after 1, 5, 15 and 40 minutes and 2, 6 and 15 hours. Without it, the 011 policy stays.
- **FR-005**: An installation MUST be disabled automatically when 5 deliveries in a row end failed
  with none delivered in between. Test deliveries, and failures the core causes itself (plugin
  unavailable, workspace archived), don't count. The workspace's admins MUST be emailed when
  email is set up, and the Plugins page MUST show the reason.
- **FR-006**: Admins MUST be able to disable and enable an installation. While it's disabled, no
  deliveries are recorded or sent for it, and waiting ones are marked failed. Enabling resets the
  failure count.
- **FR-007**: A setting MUST be able to be generated by the core. Its value is returned once, on
  creation and on regeneration, then treated as a secret.
- **FR-008**: Every `url` setting MUST pass the shared SSRF guard when saved: `https` only, no
  credentials, no local, private, link-local, metadata or reserved hosts, in any IP notation. A
  manifest MAY declare `"*"` as an outbound host only when it has a `url` setting.
- **FR-009**: Admins MUST be able to send a test event of any of an installation's events. It is
  delivered once, without retries, logged as a test and shown inline. It doesn't count toward
  auto-disable.
- **FR-010**: Admins MUST be able to redeliver any delivered or failed delivery in the log, with the
  same event and event ID.
- **FR-011**: The catalog MUST add `depth` to `task.created`, `fromColumnId` to
  `task.status_changed` and `fromPriority` to `task.priority_changed`, still version 1.
- **FR-012**: An installation MUST be disabled when the member who created it leaves the
  workspace. An admin who enables it becomes its creator.

**The webhooks plugin**

- **FR-013**: The `webhooks` plugin MUST subscribe to `project.created`, `task.created`,
  `comment.created`, `task.priority_changed` and `task.status_changed`, ask for the extended retry
  policy, and allow at most 20 installations per workspace.
- **FR-014**: Each webhook MUST have a name, a URL, its events, its projects and a generated signing
  secret.
- **FR-015**: Each delivery MUST POST the version 1 payload (Clarifications) as JSON, signed with
  the headers listed there.
- **FR-016**: The payload MUST carry a one-sentence English summary and a link to the subject in
  the app. A comment body MUST be cut at 2,000 characters, with `truncated` set. File contents
  and download links MUST never be sent.
- **FR-017**: The plugin MUST make at most one API read per delivery. When the subject can't be
  found, it MUST still send the event with IDs only.
- **FR-018**: The plugin MUST check the URL with the SSRF guard before every send. It MUST NOT follow
  redirects, MUST stop waiting after 10 seconds, and MUST treat any non-2xx answer as a failure.
- **FR-019**: Members and Viewers MUST NOT see a webhook's URL. Nobody sees its secret after it's
  shown once.

**Contract and docs**

- **FR-020**: The generated reference MUST include the webhook payload's JSON Schema and an example,
  and CI MUST fail on drift.
- **FR-021**: The repository MUST document webhooks for receivers:
  - headers;
  - signature checking, with a code sample;
  - timestamp tolerance and replay protection;
  - retries and auto-disable;
  - delivery guarantees;
  - the SSRF rules;
  - that internal receivers need a public address or a Cloudflare Tunnel.
- **FR-022**: The webhooks plugin MUST ship:
  - a manifest;
  - a README;
  - harness tests in the Workers runtime;
  - core integration tests for every path from a change to the receiver: outbox, Queue, plugin,
    receiver, and the plugin's API read;
  - tests for retries, auto-disable and the SSRF guard.

### Key Entities

- **Webhook**: an installation of the `webhooks` plugin. It has a name, URL, events, projects,
  signing secret (generated, encrypted), status (active or disabled, with a reason), creator and
  failure count.
- **Installation** (011), now with a name, an event selection, a project selection, a status with
  a disabled reason, and a consecutive-failure count.
- **Delivery** (011), now possibly a test delivery. Its attempts follow its plugin's retry policy.
- **Webhook payload**: the versioned JSON body that receivers get.

## Performance and Query Budget *(constitution Principle X)*

Defined size: 20 webhooks per workspace, 200 workspaces, and 003's change volumes (bulk moves of
10,000 tasks).

- An event MUST reach the receiver within 10 seconds when the receiver answers at once.
- The event and project filters MUST be applied when deliveries are recorded. They add no
  per-event query, and a filtered-out event costs no delivery row and no plugin call.
- A bulk move of 500 tasks with 20 webhooks MUST be delivered without loss, inside the plugin's
  rate limit, with retries if needed.
- Database queries per request (session lookup included):

| Request | Budget |
|---|---|
| List plugins and installations (webhooks included) | 3 |
| Add, change, regenerate secret, disable, enable, delete | 5 |
| Send test event | 4 |
| One page of a delivery log | 3 |
| Redeliver one | 4 |
| The plugin's one API read per delivery | that operation's budget |

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| Add | Workspace Admins | Plugins page, Webhooks | "Add {item}" ("Add webhook") |
| No webhooks | Everyone | Webhooks section | "No webhooks yet. Add one to send this workspace's changes to another system." |
| Hosts | Workspace Admins | Add dialog | "It contacts: the addresses you enter." |
| Name | Workspace Admins | Add dialog | "Name" |
| Events | Workspace Admins | Add dialog | "Events" with the catalog names: "Project created", "Task created", "Comment added", "Priority changed", "Status changed" |
| Projects | Workspace Admins | Add dialog | "Whole workspace" / "Chosen projects" |
| Secret shown once | Workspace Admins | After add or regenerate | "Signing secret" and "Copy this secret now. You won't see it again."; "Copy" |
| Regenerate | Workspace Admins | Confirmation | "Regenerate the signing secret? The old one stops working at once, so update your receiver." |
| Unsafe URL | Workspace Admins | Form error | `UNSAFE_URL`: "This address can't receive webhooks. Use a public https address." |
| Limit | Workspace Admins | Form error | `INSTALLATION_LIMIT`: "A workspace can have up to {max} webhooks." |
| Hosts (any) | Workspace Admins | Plugin card | "The addresses you enter" |
| Permission | Workspace Admins | Install dialog | "Read the details of events it receives" (`events:read`) |
| Pick events | Workspace Admins | Add dialog | "Choose at least one event." / "Choose at least one project." |
| Statuses | Everyone | Webhooks list | "Active", "Disabled" |
| Auto-disabled | Workspace Admins | Plugins page | "Turned off after 5 failed deliveries in a row. Fix the receiver, then turn it back on." |
| Creator left | Workspace Admins | Plugins page | "Turned off because the person who created it left the workspace. Turn it back on to take it over." |
| Turned off by an admin | Workspace Admins | Plugins page | "Turned off by an admin." |
| Auto-disabled | Workspace Admins | Email (subject) | "The {item} {name} in {workspace} was turned off" ("The webhook CI dashboard in Acme was turned off") |
| Auto-disabled | Workspace Admins | Email (body) | "It failed {failures} deliveries in a row, so it was stopped. Fix the problem, then turn it back on in Workspace → Plugins." and "Open Plugins" |
| Enable / Disable | Workspace Admins | Buttons | "Turn on" / "Turn off" |
| Test | Workspace Admins | Button | "Send test event" |
| Test result | Workspace Admins | Inline | "Delivered: {answer}" / "Failed: {answer}", where the answer is the plugin's note (the webhooks plugin writes the receiver's status; plugin text, not catalogue) |
| Test entry | Workspace Admins | Delivery log | "Test" |
| No answer | Workspace Admins | Test result | "No answer from the address." |
| Project gone | Workspace Admins | Webhooks list, edit dialog | "Archived or deleted project" |
| Redeliver | Workspace Admins | Delivery log | "Redeliver"; "Redeliver all failed" (hidden while turned off) |
| Delete | Workspace Admins | Confirmation | "Delete the {item} {name}? It stops at once." |
| Robot member | Everyone | Members, timelines | "Webhooks (Plugin)" |
| Disabled delivery | Workspace Admins | Delivery log answer | "Disabled" |
| Payload summary | Receivers | Payload `summary` | e.g. "Bo moved PLAT-7 “Fix login” from In progress to Done." (English only) |

All other wording follows `GLOSSARY.md`. New terms: Webhook, Signing secret.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An admin creates a working webhook, from opening Plugins to a delivered test event, in
  under 2 minutes.
- **SC-002**: Every selected event reaches its webhook at least once, unselected or other-project
  events never do, and no webhook ever receives another workspace's events (automated tests).
- **SC-003**: Every request a receiver gets is signed and verifiable with the documented steps,
  and none goes to a URL the SSRF guard refuses (tests over the guard's cases).
- **SC-004**: A receiver that is down for up to 20 hours gets every event once it's back, with no
  admin action.
- **SC-005**: A receiver that is gone for good is switched off automatically, and the admins are
  told the same day.
- **SC-006**: A developer verifies signatures and handles every v1 event using only the docs.

## Assumptions

- **Builds on** 011's plugin system, 007's email sending, and 006's outbox and drain.
- **No project-level restrictions exist yet.** Every workspace member sees every project, so "data
  the creator can see" is the creator's workspace.
- **Workers can't reach private networks.** The guard also protects the hosts Workers *can*
  reach, such as metadata names. It can't stop DNS names that resolve to private addresses. That
  is accepted, because Workers fetches don't reach private networks anyway.
- **MCP (013)** and **attachments (008)** are skipped in this run.
- **Payload summaries are English**, like log entries, and aren't translated.
