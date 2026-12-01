# Writing a plugin

This guide explains how plugins work and how to build one. It is written by hand.

The exact contract is in [REFERENCE.md](REFERENCE.md), which is generated from the code: the
event catalog, each event's payload schema, the manifest schema, the scopes, the API operations
each scope allows, and the request bodies. If something isn't in the reference, plugins must not
use it (constitution V).

Start from the template in [plugins/sample](../../plugins/sample). Its README says how to copy it
and how to bind the new plugin to the core.

## What a plugin is

- A plugin is its own Cloudflare Worker, in `plugins/<name>/` in this repository.
- The core calls it through a service binding. Nothing else can call it.
- It has no database, storage, KV or secret bindings, and no vars (constitution IV).
- It acts only through the public API, with a token the core gives it on each call.
- It is built with `@ppm/plugin-kit`:
  - `definePlugin(manifest)` declares what it needs.
  - `createPlugin({ onEvent, onScheduled })` is its Worker.
  - `@ppm/plugin-kit/harness` tests it with a fake core.

## Lifecycle

1. **Deploy.** The plugin's Worker is deployed with the deployment, before the core. The
   deployment's plugins are the ones the core binds. There's no marketplace and no upload.
2. **Install.** A workspace admin installs the plugin in a workspace and fills in its settings.
   They can also narrow which of its events it receives, and limit it to chosen projects.
   Installing creates the plugin's robot member in that workspace. The robot can't sign in. It
   appears as the plugin's name, marked "Plugin", wherever it acts.
   - **More than once.** A manifest with `instances: { max, itemName }` can be added up to `max`
     times per workspace, each with its own name, settings, filters and delivery log, such as
     one per webhook. All of a plugin's installations in a workspace share one robot member.
     `installation.id` tells them apart.
3. **Token.** Each delivery and each scheduled run comes with a fresh token (the `api.token`
   field of the request body). The kit's `api` client sends it for you.
   - It grants exactly the manifest's scopes, in that one workspace.
   - It expires 15 minutes after the call it came with.
   - Don't store it. Use the one that comes with the current call.
4. **Deliveries.** The core sends each subscribed event to `POST /events`, and each scheduled run
   to `POST /scheduled`.
5. **New versions.** If a new manifest asks for more scopes, existing installations keep the old
   scopes until an admin approves the new ones.
6. **Turn off and on.** An admin can turn an installation off. The core also turns it off after
   5 deliveries in a row end failed, or when the admin who installed it leaves the workspace.
   While it's off, no events are recorded for it and waiting deliveries fail with `Disabled`.
   Turning it back on starts the failure count over.
7. **Uninstall.** Uninstalling deletes the installation's storage and stops deliveries. The robot
   member goes with the plugin's last installation in the workspace. Tokens stop working at
   once. What the plugin already did stays attributed to it.

When a workspace is archived, deliveries and scheduled runs stop, and tokens become read-only.
Deliveries for an archived workspace or an uninstalled plugin are marked failed at once, without
retries.

## The two calls

The core POSTs JSON to the plugin. `createPlugin` validates the body and calls your handler.

- `POST /events` calls `onEvent({ event, delivery, installation, settings, api, fetch })`.
- `POST /scheduled` calls `onScheduled({ run, installation, settings, api, fetch })`.

What the plugin answers:

- **2xx** acknowledges the call. `createPlugin` answers `200 { ok: true }` when your handler
  returns. If `onEvent` returns `{ note }`, the answer carries it, for example what an outside
  system answered. It's kept to 200 characters and shown in the delivery log.
- **Anything else, or a timeout,** is a failure. When your handler throws, `createPlugin` answers
  500 with the error message (at most 200 characters).
- The core keeps the first 500 characters of the answer in the delivery log. Don't put secrets in
  error messages.
- An invalid body gets 400. An unknown path gets 404, and so does `/scheduled` without
  `onScheduled`.

In the handler:

- `api` calls the API as the robot: `api.get/post/patch/put/delete(path, body?)`. Paths start
  after `/api`, for example `api.get("/plugin/storage")`. A non-2xx answer throws `ApiCallError`
  with `status`, `code` and `message`.
- `api.storage` is the plugin's storage (see below).
- `fetch` calls outbound hosts. Use it rather than the global `fetch`, so tests can stub those
  calls too.
- `api.baseUrl` is the deployment's address, for links into the app.
- `delivery.test` is true for a test event an admin sent from the Plugins page. The event is the
  catalog example: its IDs don't exist, so don't read them through the API. It's tried once and
  never counts toward turning the installation off.

### Reading what an event is about in one call

With the `events:read` scope, ``api.get(`/plugin/events/${event.id}`)`` gives the event's
details:
- the actor's name, and the project and task with their names and status;
- the comment;
- for `attachment.added` and `attachment.removed`, the file's name, kind, size and type
  (`tasks:read`); never its content, a download address or a Dropbox link;
- an English sentence and a link.

It only works for events this installation was sent. Fields your other scopes don't cover are
`null`: task fields need `tasks:read`, and comment text needs `comments:read`. One call per event
keeps a burst of events inside the rate limit. A 404 means the subject is gone.

## Delivery guarantees

- **At least once.** An event can arrive more than once, for example after a retry when your 2xx
  answer got lost.
- **Idempotency key.** `event.id` is the same on every delivery of the same event, retries and
  replays included. Use it to do your work once.
- **No order.** Events can arrive in any order.
- **Sequence.** `event.sequence` is per subject (`event.subject`, a project or a task). A higher
  sequence is newer. Events raised by one change share its sequence. If you keep state per
  subject, drop events older than the newest one you've handled.
- **Retries.** A failed delivery is retried after 1, 5, 15 and 40 minutes. After the fifth attempt
  it is marked failed. A plugin missing from the deployment is retried the same way, and the log
  says it isn't available. `delivery.attempt` says which attempt this is.
  - With `delivery: { retries: "extended" }` in the manifest, there are three more retries after
    2, 6 and 15 hours: 8 attempts over about 24 hours. This is for plugins that call systems
    that can be down for a while.
- **Turned off after failures.** When 5 deliveries in a row end failed, the installation is turned
  off and the workspace's admins are told. Failures the core causes don't count: uninstalled,
  archived, or unavailable.
- **Redelivery.** Workspace admins see the delivery log for 30 days. They can redeliver any
  delivered or failed delivery. A redelivery sends the same event with the same `event.id`.
- **Your own changes.** Changes your plugin makes raise events like anyone else's. You receive
  them with `actor.userId` set to your robot member and `actor.via` set to `"plugin"`.

## Small payloads

Events carry IDs and the names of changed fields, never workspace content (constitution IV). An
event is at most 64 KB. Read anything else through the API.

For example, `task.completed` carries `taskId`, `columnId` and `category`. To get the task's
title, call the API with a `tasks:read` token. API paths take the task number, not the ID:
`event.subject.ref` is it (`ONB-12`; the project key for project events):

```ts
if (!event.subject.ref) return; // the task no longer exists
const { task } = await api.get(`/workspaces/${event.workspaceId}/tasks/${event.subject.ref}`);
```

The task may have changed again, or been archived, since the event was raised. The API gives you
its current state.

Every event has the same envelope: `id`, `name`, `version`, `occurredAt`, `sequence`,
`workspaceId`, `projectId`, `subject`, `actor` and `data`. `data` is the event's payload. The
reference lists each event's trigger, payload schema, example and scopes.

Events marked **reserved** in the reference are documented but don't fire yet. A manifest can't
subscribe to them.

## Scopes

A token can only do what its scopes allow. Everything else is refused. Ask for the fewest scopes
that work.

| Scope | Allows |
|---|---|
| `projects:read` | Read projects. |
| `tasks:read` | Read tasks. |
| `tasks:write` | Create, change, move and archive tasks. |
| `comments:read` | Read task timelines and comments. |
| `comments:write` | Write comments. |
| `labels:read` | Read labels. |
| `labels:write` | Change labels. |
| `members:read` | Read workspace members. |
| `storage` | Use the plugin's own storage. |
| `events:read` | Read the details of the events it receives (one call per event). |

The reference lists the exact API operations each scope opens. Each catalog event lists the
scopes needed to act on it. The manifest doesn't force you to ask for them, but without them you
can't read what the event is about.

## Limits

| Limit | Value |
|---|---|
| Timeout per call to the plugin | 10 s by default. Set `limits.timeoutMs`, at most 30 s. |
| API rate limit | 60 requests a minute per installation. Fixed by the core; not in the manifest. |
| Query budget | 6 database queries per API request by default. Set `limits.queryBudget`, at most 10. |
| Storage per installation | 1 MB of values (UTF-8 bytes) and 1,000 keys. |
| Storage key | At most 200 characters. |
| Storage value | A string of at most 65,536 characters (64 K). |

Past the rate limit, calls fail with `RATE_LIMITED` until the minute passes. Past the query
budget, a request fails with `QUERY_BUDGET_EXCEEDED`. Other plugins and people aren't affected.

## Settings and secrets

The manifest's `settings` describe the form an admin fills in when installing. Field types are
`text`, `url`, `secret`, `select` (with `options`) and `boolean`.

- Every call brings the settings in `settings`, by key. Booleans arrive as `true` or `false`, the
  rest as strings.
- An optional field the admin left empty is absent from `settings`. Give it a default:
  `const greeting = settings.greeting ?? "Hello"`.
- Secret fields are encrypted at rest. They arrive decrypted with each call.
- Use settings for the current call only. Never write them to storage, logs or error messages.
- **`url` fields** must hold a public `https` address. The core refuses unsafe ones when they're
  saved (`UNSAFE_URL`): localhost, private, link-local, metadata or reserved addresses.
- **Generated secrets:** a `secret` field with `generated: true` is made by the core
  (`whsec_…`), shown to the admin once, and can be regenerated. Admins never type it. Use it for
  signing, as the webhooks plugin does.

## Plugin storage

Each installation has its own key-value storage, through the API, with the `storage` scope. Other
plugins and installations can't see it.

- `api.storage.get(key)` returns the value, or `null` when the key isn't set.
- `api.storage.put(key, value)` sets a string value. Past the quota it throws `ApiCallError` with
  code `STORAGE_FULL`, and nothing is written. An empty or too-long key, or a too-long value,
  throws `VALIDATION_FAILED`.
- Keys and values are limited in characters; the 1 MB quota counts the values' bytes (UTF-8). Text
  outside ASCII uses more of the quota than its length suggests.
- `api.storage.delete(key)` removes a key.
- `api.storage.list(prefix?, cursor?)` returns `{ items: [{ key, updatedAt }], nextCursor }`. Pass
  `nextCursor` back for the next page; it is `null` on the last page.

Store JSON with `JSON.stringify` if you need structure. Storage is not a database: there are no
transactions, so two deliveries running at once can both read the old value.

## Scheduled tasks

- List cron expressions in the manifest's `schedules`. Times are UTC.
- The syntax has five fields: minute, hour, day of month, month and day of week. Each field takes
  `*`, numbers, lists (`1,15`), ranges (`1-5`) and steps (`*/15`). Names like `MON` aren't
  supported. Day of week is 0 to 6 from Sunday; 7 is Sunday too.
- As in standard cron, if both day of month and day of week are set (not `*`), either one matching
  is enough: `0 6 1 * 1` runs on the 1st and on every Monday.
- The core checks schedules once a minute. Each installation gets at most one run a minute, even
  if several schedules match or the core's cron fires twice. `run.cron` is the schedule that
  matched.
- `run.scheduledTime` is the matching minute in epoch milliseconds. Use it, not the clock, for
  anything date-based, so the result doesn't depend on when the run actually starts.

## Outbound hosts

List every external hostname the plugin calls in `outboundHosts`, without scheme or port (for
example `hooks.slack.com`). The list is reviewed with the plugin. Hosts of AI model providers
aren't allowed.

A plugin that calls the addresses admins enter, like webhooks, lists `"*"` instead. That needs a
`url` setting. Before each call, check the address with `checkOutboundUrl` from
`@ppm/plugin-kit`, and call with `redirect: "manual"`, because a followed redirect could lead
anywhere.

## Not allowed

- D1, R2, KV or secret bindings, and vars, in the plugin's `wrangler.jsonc`. Review refuses them,
  and the core is to get a test that checks every plugin's configuration (research R1).
- Calling the core any way except the API with the call's token.
- Storing tokens or secret settings.
- "Before" hooks that block or rewrite a change. Plugins only hear about changes after they're
  saved.
- UI code, custom field types, and calling AI model providers.
- Extension points the reference marks **planned**: inbound webhooks, actions and task
  decorations. They don't exist yet.
- Node built-ins (`node:` imports). The core's tests run plugins without Node compatibility.

## Patterns

**Do the work once.** Before a side effect that must not repeat (posting a message, calling a
webhook), check a storage key for the event ID, and set it after:

```ts
async onEvent({ event, api }) {
  const seen = `seen:${event.id}`;
  if (await api.storage.get(seen)) return;
  await doTheWork(event);
  await api.storage.put(seen, "1");
}
```

Seen-keys count toward the 1,000-key quota. Clear old ones in a scheduled run.

**Drop stale events.** If you keep state per subject, store the last `sequence` you handled for
it and ignore events with a lower one.

**Ignore your own changes.** When the plugin writes through the API, it receives the events that
write raises, with your robot as `actor.userId`. A plugin that reacts to its own writes can loop
forever. Every call names your robot as `installation.robotUserId`:

```ts
async onEvent({ event, installation }) {
  if (event.actor.userId === installation.robotUserId) return;
  // …
}
```

To skip changes made by any plugin, check `event.actor.via === "plugin"` instead.

**Fail loudly.** Throw when something goes wrong and the work should happen later. The core
retries. Return normally when retrying won't help (the task is gone, the setting is missing),
or the delivery fails five times for nothing.

**Read the latest state.** Use the event as a signal, then read the current state through the API.

## Testing

Plugins test in the Workers runtime with the fake harness in `@ppm/plugin-kit/harness`:

- `sampleEvent(name, overrides?)` builds a valid event from the catalog's example. `data`
  overrides merge over the example and are checked against the payload schema.
- `fakeApi()` is a fake core API for one installation:
  - `storage` is a `Map` holding plugin storage. Seed it or read it directly.
  - `respond(method, path, answer)` stubs a route. `path` is what you pass to `api.get` (without
    `/api`), or a full URL for an outbound host. `answer` is a value (sent as JSON), a `Response`
    (use `apiError(status, code)` for errors), or a function of the call.
  - `calls` records every request.
  - Unstubbed routes answer 404 `NOT_FOUND`, like the core.
- `deliver(plugin, event, { api, settings?, attempt? })` sends an event, as the core does.
- `runScheduled(plugin, { api, cron, scheduledTime?, settings? })` runs a schedule.
- `postToPlugin(plugin, path, body)` sends any body, for testing invalid input.

The harness passes the fake to the plugin through `env` (the `API_FETCH` key), so the Worker you
test is exactly the one you deploy. Production never sets that key.

## Worked example: the sample plugin

The sample counts completed tasks and new comments, and writes a daily summary.

**1. The manifest** (`plugins/sample/src/manifest.ts`):

```ts
export default definePlugin({
  id: "sample",
  name: "Sample",
  version: "1.0.0",
  description: "Counts completed tasks and new comments, and writes a daily summary. …",
  events: [
    { name: "task.completed", version: 1 },
    { name: "comment.created", version: 1 },
  ],
  scopes: ["tasks:read", "storage"],
  settings: [
    { key: "greeting", label: "Greeting", type: "text", required: false },
    { key: "token", label: "API token", type: "secret", required: false },
  ],
  schedules: ["0 6 * * *"],
  outboundHosts: [],
  limits: {},
});
```

- It subscribes to two events, both version 1.
- It asks for `storage` to keep its counts. `tasks:read` would let it read the completed task.
- The two settings show a plain and a secret field. The sample doesn't use them.
- One schedule runs every day at 06:00 UTC.
- It calls no external hosts, and keeps the default limits.
- `definePlugin` checks all of this and throws on a mistake, so a bad manifest fails at once.

**2. The Worker** (`plugins/sample/src/index.ts`):

```ts
export default createPlugin({
  async onEvent({ event, api }) {
    const current = await count(api.storage, event.name);
    await api.storage.put(countKey(event.name), String(current + 1));
  },

  async onScheduled({ run, api }) {
    const counts: Record<string, number> = {};
    for (const { name } of manifest.events) counts[name] = await count(api.storage, name);
    await api.storage.put(summaryKey(run.scheduledTime), JSON.stringify(counts));
  },
});
```

- `onEvent` reads `count:<event name>`, adds one and writes it back.
- If the API call fails, the handler throws, the plugin answers 500 and the core retries.
- The count is not idempotent: a repeated delivery counts twice. That's fine for a sample. A
  plugin whose effect must happen once uses the "Do the work once" pattern above.
- `onScheduled` reads one key per subscribed event and writes `summary:<YYYY-MM-DD>`. The date
  comes from `run.scheduledTime`, not the clock.
- Helpers live in `src/keys.ts`, because the Worker runtime treats `src/index.ts`'s exports as
  entrypoints.

**3. The tests** (`plugins/sample/test/plugin.test.ts`):

```ts
it("counts each event it receives, per event name", async () => {
  const api = fakeApi();
  await deliver(plugin, sampleEvent("task.completed", { id: "e1" }), { api });
  await deliver(plugin, sampleEvent("task.completed", { id: "e2" }), { api });
  expect(api.storage.get(countKey("task.completed"))).toBe("2");
});

it("writes the day's summary with the counts", async () => {
  const api = fakeApi();
  api.storage.set(countKey("task.completed"), "4");
  const scheduledTime = Date.UTC(2026, 10, 30, 6, 0);
  await runScheduled(plugin, { api, cron: "0 6 * * *", scheduledTime });
  expect(JSON.parse(api.storage.get("summary:2026-11-30") ?? "null")).toEqual({
    "task.completed": 4,
    "comment.created": 0,
  });
});
```

The tests also check that an API error gives a 500, that an invalid body gives a 400, and that an
unknown path gives a 404. Run them with `pnpm --filter @ppm/plugin-sample test`.

**4. Binding it.** The sample is bound in `apps/server/wrangler.jsonc` as `PLUGIN_SAMPLE`, listed in
`apps/server/src/plugins/registry.ts`, and bundled for the core's tests in
`apps/server/vitest.config.ts`. The template's README has the steps for a new plugin.
