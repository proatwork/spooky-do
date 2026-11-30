# Research: Outbound Webhooks

## R1 Multi-instance plugins

- **Decision:**
  - The manifest gains `instances: { max, itemName }`. Without it a plugin is installed at most
    once per workspace, as in 011.
  - The unique index on `(workspace_id, plugin_id)` is replaced by a plain index. The install
    batch enforces the rule with a conditional insert: none live for a single-instance plugin,
    fewer than `max` for a multi-instance one. The batch runs as one serialized transaction, so
    two concurrent installs can't both pass.
  - Each installation has a `name`. For single-instance plugins it is the plugin's name.
- **Rationale:** each webhook gets the existing settings, secrets, log, retries, replay and
  removal for free.
- **Alternatives:**
  - One installation holding a list of webhooks in plugin storage. Per-URL retries, logs and
    auto-disable would all have to be rebuilt inside 1 MB of storage.
  - Webhooks in the core. That breaks constitution IV.

## R2 One robot per plugin per workspace

- **Decision:**
  - **Install:** the batch inserts the robot user and member only when no live installation of
    the plugin exists in the workspace. The installation's `robot_user_id` is
    `coalesce((select robot_user_id of a live sibling), :newRobotId)`.
  - **Uninstall:** the member is deleted only when no other live installation shares the robot.
- **Rationale:** a workspace shows one "Webhooks (Plugin)" member, not twenty.

## R3 Event and project filters

- **Decision:**
  - `plugin_installation.events` holds a JSON array, or null for all the manifest's events.
  - `project_ids` holds a JSON array, or null for the whole workspace.
  - The fan-out `insert … select` adds three conditions:
    - `i.disabled_at is null`;
    - `(i.events is null or exists (select 1 from json_each(i.events) where value = event))`;
    - `(i.project_ids is null or exists (select 1 from json_each(i.project_ids) where value = projectId))`.
  - `DeliveryCandidate` gains `projectId`. Events with a null project only reach whole-workspace
    installations.
  - Saved selections are checked against the manifest's events and the workspace's live
    projects.
- **Rationale:** a filtered-out event costs no row, no call and no extra query.

## R4 Retry policies

- **Decision:**
  - The manifest gains `delivery: { retries: "standard" | "extended" }`, defaulting to
    standard.
  - **Delays:**
    - standard: 60, 300, 900, 2400 s, which is 5 attempts;
    - extended: adds 7200, 21600 and 54000 s, which is 8 attempts over about 24 h.
  - Each delivery row stores `max_attempts`, set by fan-out from the registry. Claims and
    "failed after the last attempt" read the column instead of the constant.
  - `nextAttemptAt(attempts, max)` uses the shared delay list.
- **Rationale:** the row knows its own policy, so a redeployed manifest doesn't change rows in
  flight.

## R5 Disabled installations and auto-disable

- **Decision:**
  - New columns: `disabled_at`, `disabled_reason` (`failures`, `creator_left` or `admin`) and
    `consecutive_failures`.
  - `recordOutcomes` updates the counter in the same batch as each outcome:
    - a non-test delivery that ends `failed` adds 1, unless the core caused the failure
      (uninstalled, archived, unavailable, or disabled);
    - a delivered one resets the counter to 0.
  - A last statement disables installations at 5 or more and returns them. In the same batch,
    their pending deliveries are failed with the answer "Disabled".
  - The worker then emails the workspace's admins through the 007 provider, when one is set
    up. The email is sent once per disable, keyed by installation ID and `disabled_at`.
  - Disable and enable are admin routes. Enabling resets the counter. An admin who enables a
    `creator_left` installation becomes `installed_by`.
  - A delivery whose last attempt never recorded an outcome (the worker died, the lease ran out)
    is failed with "No answer was recorded" by the next claim, and isn't counted. That's rare,
    and counting it would need the installation's row in the claim (accepted, review finding).
- **Rationale:** the counter lives on the row the drain already joins. The inbox isn't used,
  because its notifications belong to tasks.

## R6 Generated secrets

- **Decision:**
  - A `secret` field may have `generated: true`. Admins can't send a value for it.
  - On install, the core makes `whsec_` + base64url(32 random bytes), encrypts it like any
    secret, and returns `secrets: { key: value }` once in the 201 response.
  - `POST …/settings/{key}/regenerate` replaces it and returns it once. This is audited as
    `plugin.secret_regenerated`.
- **Rationale:** a strong secret the admin never has to invent.

## R7 SSRF guard

- **Decision:** `checkOutboundUrl(url)` in `@ppm/shared`, re-exported by `@ppm/plugin-kit`,
  returns `null` or a reason. It refuses:
  - schemes other than `https:`, and URLs with a username or password;
  - hostnames `localhost` and `*.localhost`, and names under `.local`, `.internal`,
    `.localdomain`, `.home.arpa` and `.lan`;
  - known metadata names (`metadata.google.internal`, `metadata`, `instance-data`);
  - IPv4 in any notation, normalized by WHATWG URL parsing (dotted, decimal, octal, hex), in
    these ranges: 0/8, 10/8, 100.64/10, 127/8, 169.254/16, 172.16/12, 192.0.0/24, 192.0.2/24,
    192.168/16, 198.18/15, 198.51.100/24, 203.0.113/24, 224/4 and 240/4;
  - IPv6 that is unspecified, loopback, IPv4-mapped or IPv4-compatible (checked against the IPv4
    list), unique-local fc00::/7, link-local fe80::/10, multicast ff00::/8 or documentation
    2001:db8::/32.

  The guard runs in two places:
  - in core settings validation for every `url` field, giving a 422 with `UNSAFE_URL`;
  - in the plugin before each send, together with `redirect: "manual"`, where any 3xx is a
    failure.

  A manifest may list `"*"` in `outboundHosts` only if it has a `url` setting.
- **Rationale:** WHATWG parsing already normalizes odd IPv4 forms, so the guard checks the parsed
  host. DNS rebinding isn't checked, because Workers can't resolve names first and can't reach
  private networks.

## R8 Event details (`events:read`)

- **Decision:**
  - A new scope, `events:read`, opens `GET /api/plugin/events/{eventId}`. It works only for an
    event this installation was sent (an existing delivery row with that idempotency key) in the
    token's workspace.
  - The handler re-derives the event from its `change_event` row (the ID before `:`) and returns
    `{ actor: { id, name, via }, project: { id, key, name } | null, task | null, comment | null,
    summary, url }`:
    - `task`: `{ id, ref, title, columnId, status, statusCategory, fromColumnId, fromStatus,
      fromStatusCategory, priority, fromPriority, parentId, depth, archived }`;
    - `comment`: `{ id, body }`.
  - The summary is built in English on the server.
  - Task and comment fields need `tasks:read`. The comment body also needs `comments:read`.
    Project fields need `projects:read`. A field the token's scopes don't cover is null.
  - Queries: token, event and delivery check, then actor, project, task and columns, then
    comment. That is at most 5 against the webhooks plugin's budget of 8.
- **Rationale:** one read per event keeps bursts inside the rate limit (advisor). Slack and Teams
  will need the same thing.

## R9 Test deliveries

- **Decision:**
  - `POST …/installations/{id}/test { event }` inserts a delivery with `test = 1`,
    `max_attempts = 1`, no change event, and the event's catalog example with the real
    workspace and project null. Its ID is `test:<uuid>`.
  - The route calls the plugin within the request (the same `deliverOne`), records the outcome,
    and returns `{ delivery }`. Outcomes with `test = 1` don't touch the failure counter.
  - The protocol gains `delivery.test: boolean`. The webhooks plugin skips the API read for tests
    and sends the example with `test: true` and the summary "This is a test event."
  - A test can be sent to a disabled installation, so admins can check a fix before turning it
    back on.
- **Rationale:** it follows the same path as real events and gives an immediate answer.

## R10 Redeliver any delivery

- **Decision:** `…/deliveries/{deliveryId}/redeliver` accepts `delivered` or `failed`. It resets
  `attempts` to 0 and sets the status to `pending`, keeping the policy's `max_attempts`.
  "Redeliver all failed" keeps 011's batch of 500. Test deliveries are redelivered as tests.
- **Rationale:** XIV asks for one-click redelivery, which covers deliveries that succeeded but
  that the receiver lost.

## R11 The webhooks plugin

- **Decision:**
  - **Manifest:**
    - `id: "webhooks"`;
    - the five events;
    - scopes `events:read`, `tasks:read`, `comments:read`, `projects:read`;
    - settings `url` (url, required) and `secret` (secret, generated);
    - `instances: { max: 20, itemName: "webhook" }`;
    - `delivery: { retries: "extended" }`;
    - `outboundHosts: ["*"]`;
    - `limits: { timeoutMs: 20000, queryBudget: 8 }`.
  - **Send:** `fetch(url, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000), headers, body })`.
    Any non-2xx throws, so the core retries.
  - **Details read fails:**
    - 404: send the payload with IDs only and the generic summary;
    - 429 or 5xx: throw, so the core retries.
  - **Signature:** HMAC-SHA256 of `${t}.${body}` with the secret's UTF-8 bytes, as hex.
  - **Comment body:** cut at 2,000 code points, sets `truncated`.
- **Rationale:** the spec's Clarifications.

## R12 Payload schema in the reference

- **Decision:**
  - `plugins/webhooks/src/payload.ts` defines `webhookPayloadSchema` (zod, every field
    described) and `examplePayload`.
  - The reference generator imports `@ppm/plugin-webhooks/payload` and writes:
    - a "Webhook payload" section with the headers table and example;
    - `docs/plugins/schemas/webhook-payload.json`.

    `plugins:docs:check` and the server drift test cover both.
  - `docs/webhooks.md` is written by hand for receivers.

## R13 Catalog additions

- **Decision:** added to version 1:
  - `task.created.depth`: recorded on the change when the task is created; null for older
    changes;
  - `task.status_changed.fromColumnId`;
  - `task.priority_changed.fromPriority`: from the recorded `fromPriority`.

  Examples and the reference are regenerated.
- **Rationale:** XIV asks for depth, old and new status, and the old priority. The fields are
  additive, so plugins already deployed keep working.

## R14 Creator leaves

- **Decision:** `removeMember`'s batch also disables that workspace's live installations with
  `installed_by` equal to the removed user, with reason `creator_left`. This covers both removal
  by an admin and leaving.
  - Deactivating a user at deployment level doesn't trigger it. Membership stays and the person
    can come back.
- **Rationale:** XIV: "only data from projects its creator can see".

## R15 Installation routes

- **Decision:**
  - Install stays `POST /workspaces/{id}/plugins/{pluginId}`. The body gains `name`, `events`
    and `projectIds`.
  - Everything about one installation moves to `/workspaces/{id}/installations/{installationId}`:
    - `PATCH` and `DELETE`;
    - `/disable` and `/enable`;
    - `/test`;
    - `/settings/{key}/regenerate`;
    - `/deliveries`, `/deliveries/{deliveryId}/redeliver` and `/deliveries/redeliver-failed`.
  - The 011 paths keyed by plugin ID are removed. They were never released.
  - Members and Viewers get installations without `url` settings. Secrets are always `{ set }`.

## R16 Auto-disable email

- **Decision:** sent by the `ppm-plugins` worker after `recordOutcomes` reports newly disabled
  installations.
  - It uses the deployment's 007 email provider. Without one, nothing is sent and the Plugins page
    still shows the reason.
  - Recipients are the workspace's admin members who aren't robots.
  - Subject and body come from the server catalogue (`email.pluginDisabled.*`), with a link to
    Workspace → Plugins.
