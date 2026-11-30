# Research: Plugins

Decisions for feature 011, against the code as of `010-search`.

**Dependencies:**
- `esbuild` becomes a dev dependency of `apps/server`. It's already in the tree via Wrangler; the
  test config uses it to bundle plugins.
- A cron-expression matcher is written in-house (R8). The schedules plugins need are a small
  subset of cron.

## R1. Plugins in the repository, bound by service bindings

- **Layout:** each plugin is a package under `plugins/<name>/` (added to the pnpm workspace), with
  its own `wrangler.jsonc`, `manifest.ts`, `src/index.ts`, README and tests. The core lists them in
  `apps/server/src/plugins/registry.ts`, which maps the binding name to the manifest imported from
  the package.
- **Configuration:** `apps/server/wrangler.jsonc` binds each one under `services`.
- **Checks:**
  - a registry test compares the registry with `wrangler.jsonc` in both directions;
  - another test asserts that no plugin's `wrangler.jsonc` has `d1_databases`, `r2_buckets`,
    `kv_namespaces`, secrets or `vars` holding secrets (FR-019).
- **Availability:** a registry entry whose binding is missing from `env` (removed from the
  deployment) is "unavailable" (spec Edge Cases).
- **Tests (spike passed):** `vitest.config.ts` bundles every registered plugin with esbuild and
  passes them to the test runtime as auxiliary Workers (`miniflare.workers`), so service bindings
  resolve as in production.
- **Local dev:** `wrangler dev -c wrangler.jsonc -c ../../plugins/<name>/wrangler.jsonc` runs the
  core and its plugins together; `pnpm dev` and MANUAL.md use it.
- **Deploy:** `.github/workflows/deploy.yml` deploys every plugin Worker before the core, and
  creates `ppm-plugins` and `ppm-plugins-dlq`.

## R2. Manifest

`definePlugin()` in `packages/plugin-kit` (zod) declares:

- `id`, `name`, `version`, `description`;
- `events`: catalog names and versions;
- `scopes`;
- `settings`: a small field schema with `text`, `url`, `secret`, `select` and `boolean` fields,
  each with a label and required flag;
- `schedules`: cron expressions;
- `outboundHosts`;
- `limits`: `timeoutMs` up to 30,000 and `queryBudget` up to 10, each bounded by the core
  maximums. There's no per-plugin rate limit field: the rate limit is the binding's (R6).

The core validates every registered manifest at startup in tests. The reference documents the
schema.

## R3. Robot members

- **Who they are:** an installation creates a `user` row (`name` = plugin name, email
  `{installationId}@plugins.invalid`, no account, `robot = 1`) and a `member` row with role
  `member`. Viewers can't write, and plugins need to.
- **The new `user.robot` column** (a better-auth additional field, `input: false`) marks them. It
  is not `banned`, which would cascade into sessions and the admin screens.
- **Excluded explicitly**, each with a test:
  - 006: auto-follows, notifications and the inbox;
  - 007: digests (`digestFrequency` is `off` for robots);
  - assignee and mention pickers (the members list API marks robots, and the pickers leave them
    out);
  - last-admin checks (robots are never admins);
  - auto-join;
  - members-page actions (robots are managed only from Plugins);
  - the `assignee:` search filter.

## R4. Tokens: stateless, short-lived, checked against the installation

- **Format:** `ppm_pl.{pluginId}.{installationId}.{expiresAt}.{scopesVersion}.{hmac}`, HMAC-SHA256 with a
  key derived by HKDF from `AUTH_SECRET` (007's `unsubscribe-token.ts` pattern, separate info
  string). It lasts 15 minutes and is minted per delivery and per scheduled run.
- **The check:** one query reads the installation (not uninstalled, workspace not archived for
  writes, the scopes version matches) together with its robot user. That replaces the session
  lookup (FR-011, budget). A plugin principal carries `installationId`, `workspaceId`, `scopes`
  and the robot actor.
- **Bearer requests carry no cookie:** they're exempt from the CSRF origin check, as
  `/api/unsubscribe/` is, and pass through the normal routes.

## R5. Deny by default: one scope map over every route

- `apps/server/src/plugins/scopes.ts` maps every `METHOD path-template` from the OpenAPI document
  to a scope, or to `null` (not for plugins).
- A middleware on `/api/*` refuses a plugin principal whose route is `null` or whose scopes lack
  the route's scope. `workspaceAccess` refuses any workspace other than the token's.
- A classification test fails on any unclassified route, like the isolation matrix.
- The reference's "operations per scope" table is generated from the same map.
- **v1 scopes:** `projects:read`, `tasks:read`, `tasks:write`, `comments:read`, `comments:write`,
  `labels:read`, `labels:write`, `members:read`, `storage`. Admin and settings routes stay `null`.
- `requestVia(c)` returns `plugin` for plugin principals (FR-013).

## R6. Limits

- **Timeout:** `AbortSignal.timeout(limits.timeoutMs)` on every service-binding call.
- **Rate limit:** a Workers Rate Limiting binding (`PLUGIN_RATE_LIMITER`, 60 requests per 60 s),
  keyed by installation. The binding's limit is fixed in configuration and can't be set per call,
  so every plugin gets the same limit and manifests don't declare one (implementation decision,
  2026-11-30: a "lower limit" emulated with scaled keys would be approximate and untested).
- **Query budget:** a request with a bearer token runs as `app.fetch(req, { ...env, DB:
  budgeted(env.DB, limit) }, ctx)`. The new env object is per request, so other requests are
  never counted. The counting proxy moves from `test/support/query-budget.ts` into
  `src/http/budget.ts`. Past the budget, a statement throws `QUERY_BUDGET_EXCEEDED` (429).

## R7. Events from the outbox, delivered from a table

- **The catalog** (`packages/shared/src/plugin-events.ts`): each event has its name, version,
  status (fired or reserved), trigger text, zod payload schema, example, the scopes to act on it,
  and the function that derives it from a `change_event` row.
- **Derivation:**

  | Recorded change | Catalog events |
  |---|---|
  | `task.created` | `task.created` |
  | `task.updated` | `task.updated`, plus `task.priority_changed` when `priority` is in the changes |
  | `task.moved` | `task.moved`; when the category changed, `task.status_changed`; on entering done or cancelled, `task.completed`; on leaving them, `task.reopened` |
  | `task.reparented` | `task.reparented` |
  | `task.assignees_changed` | `task.assigned` and `task.unassigned` per person |
  | `comment.created` / `edited` / `deleted` | `comment.created` / `updated` / `deleted` |
  | `label.attached` / `label.detached` | the same names |
  | `project.created` / `updated` / `archived` | the same names |
  | `project.workflow_changed` | the same name |

  `task.archived`, `task.restored`, `project.restored` and the follow actions aren't in the v1
  catalog and raise nothing.
- **Categories in moves:** `moveTask` and the 009 re-map worker now record `fromCategory` and
  `category` in `task.moved` changes. For older events, the column's category is read when the
  event is derived.
- **Fan-out:**
  - The outbox drain (006) inserts one `plugin_delivery` row per (event, subscribed installation in
    the change's workspace), with an `insert … select` in the same batch that marks the change
    delivered, so delivery is at least once.
  - It then sends one `{ kind: "deliver" }` wake-up to `ppm-plugins`.
  - The idempotency key is `{change_event.id}:{event}`, plus `:{userId}` for per-person events.
    `sequence` is `change_event.sequence`.
- **The worker:**
  - It claims due rows (`status = 'pending' and next_attempt_at <= now`, at most 50).
  - It calls each plugin, with up to 10 per installation in flight. Each answer updates its row:
    2xx is `delivered`; otherwise attempts go up and `next_attempt_at` follows the backoff
    schedule; after attempt 5 the row is `failed`.
  - Retries live on the row, not in Queue retries, so the log, replay and backoff read one
    source.
  - The minute cron wakes the worker when rows are due.
- **Replay** sets a failed row back to `pending` with attempts reset, keeping its idempotency key.

## R8. Scheduled runs

- At each minute, the cron finds the plugins whose schedules match the minute (UTC).
- For each of their installations it claims a row in `plugin_run (installation_id, minute)`,
  unique, so a cron that fires twice runs nothing twice.
- It enqueues `{ kind: "run", runId }`; the worker calls the plugin's `/scheduled` with a token.
- `matchesCron(expr, date)` supports `*`, lists, ranges and steps over minute, hour,
  day-of-month, month and day-of-week. It is unit-tested.

## R9. Settings and storage

- **Settings** live as JSON on the installation. Secret fields are encrypted with 001's secrets
  port (`$ba$` payloads) and returned as `{ set: true }`. Deliveries carry the decrypted
  settings, so plugins never store secrets themselves.
- **Storage** is `plugin_storage (installation_id, key, value, updated_at)`. The endpoints are
  `GET/PUT/DELETE /api/plugin/storage/{key}` and `GET /api/plugin/storage?prefix&cursor`, all with
  the `storage` scope. Keys are at most 200 characters and values at most 64 KB. The quota is
  checked inside the write (1 MB and 1,000 keys per installation, guarded `insert … select`).

## R10. The protocol between core and plugin

- **`POST /events`:**
  - body `{ delivery: { id, attempt }, installation: { id, workspaceId }, event, settings, api: {
    baseUrl, token } }`;
  - 2xx acknowledges; anything else, or a timeout, is a failure;
  - the plugin's short answer body is kept (first 500 characters) for the log.
- **`POST /scheduled`:** body `{ run: { id, cron, scheduledTime }, installation, settings, api }`.
- **`api.baseUrl`** is the deployment's own origin, from the request that woke the drain. It falls
  back to 007's email `app_url`, then to the `APP_URL` var. The plugin calls it with
  `Authorization: Bearer`.
- These bodies are documented and schema'd in the reference.

## R11. The generated reference

- `pnpm plugins:docs` (a script in `apps/server`) renders `docs/plugins/REFERENCE.md` and
  `docs/plugins/schemas/*.json`, using zod 4's `z.toJSONSchema`.
- It renders the extension points (built and planned), the catalog, the manifest, the scopes, the
  operations per scope (from R5's map), and the protocol bodies.
- `pnpm plugins:docs --check` fails on drift. It's added to CI and to the `check` gate.
- `docs/plugins/GUIDE.md` is written by hand.

## R12. The plugin kit, template and harness

- **`packages/plugin-kit`** holds:
  - `definePlugin`, the manifest types and protocol types;
  - `createPlugin({ onEvent, onScheduled })`, which returns the Worker's `fetch` with body
    validation;
  - `apiClient(api)`, a typed `fetch` wrapper;
  - the fake harness: `deliver(plugin, event, opts)`, `runScheduled`, `fakeApi()` (records
    calls), and `sampleEvent(name)` from the catalog's examples.
- **`plugins/sample`** is the template and working example.
  - It subscribes to `task.completed` and `comment.created`.
  - It keeps a count per event in plugin storage.
  - Its daily schedule writes a summary key.
  - Its tests run in the Workers runtime with the harness.
  - Its README says how to copy it.

## R13. Audit and history

- **New audit actions** `plugin.installed`, `plugin.settings_changed`, `plugin.scopes_approved`,
  `plugin.uninstalled` and `plugin.replayed` need a third `audit_log_entry` rebuild (0006
  pattern).
- **The 0007 migration test** gets the same "actions through 009" slice that 0006's test has.
- **009's FR-018 note** changes to "reserved in the catalog; delivered once template events reach
  the outbox", to match this spec.
