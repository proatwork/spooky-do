# Webhooks plugin

The built-in outbound webhooks (feature 012, constitution XIV). It sends a workspace's changes
to the addresses its admins enter, as signed HTTP requests.

**One webhook is one installation.** The manifest declares `instances: { max: 20, itemName:
"webhook" }`, so admins add as many as 20 webhooks per workspace. Each one has its own name,
address, events, projects, signing secret and delivery log. All of them act as one robot member,
"Webhooks (Plugin)".

- **Receivers:** read [docs/webhooks.md](../../docs/webhooks.md). It covers the headers, how to
  check the signature, retries and which addresses work.
- **Plugin authors:** [docs/plugins/GUIDE.md](../../docs/plugins/GUIDE.md).
- **The payload schema:** generated from `src/payload.ts` into
  [docs/plugins/REFERENCE.md](../../docs/plugins/REFERENCE.md#webhook-payload).

## What it does with each event

1. **Read the details.** It makes one API read, `GET /api/plugin/events/{event.id}` with
   `events:read`, which gives the names, an English summary and the link. A test event skips this
   read, and the payload carries the catalog example with `"test": true`.
2. **Handle a missing subject.** If the read answers 404 (the subject is gone), the payload goes
   out with IDs only. A rate limit or outage throws, so the core retries.
3. **Build and sign.** It builds the version 1 payload, cutting a comment body at 2,000
   characters, and signs `"{t}.{body}"` with HMAC-SHA256.
4. **Check the address.** It checks the address with `checkOutboundUrl`, the SSRF guard. The core
   ran the same check when the address was saved.
5. **Send.** It POSTs with `redirect: "manual"` and a 10-second timeout. Any non-2xx answer
   throws, and the core retries. A 2xx returns a note ("The receiver answered 200.") for the
   delivery log.

The core retries with the extended policy (`delivery: { retries: "extended" }`): 8 attempts over
about 24 hours. After 5 failed deliveries in a row it turns the webhook off and emails the admins.

## Files

| File | What it is |
|---|---|
| `src/manifest.ts` | Seven events (feature 008 added `attachment.added` and `attachment.removed`), the `events:read`, `projects:read`, `tasks:read` and `comments:read` scopes, a `url` setting, a generated `secret`, `"*"` as outbound host, instances, extended retries and limits (20 s, budget 8). |
| `src/payload.ts` | The payload schema, the example and the header names. The reference is generated from these. |
| `src/build.ts` | The payload builder, the fallback summary, code-point-safe cutting and signing. |
| `src/index.ts` | The Worker. |
| `test/plugin.test.ts` | Harness tests: payloads, the signature, the cut comment, the IDs-only fallback, receiver failures, unsafe addresses, test events. |

## Tests

```sh
pnpm --filter @ppm/plugin-webhooks test        # harness, in the Workers runtime
pnpm --filter @ppm/plugin-webhooks typecheck
pnpm --filter @ppm/server exec vitest run test/plugins/webhooks.test.ts   # end to end through the core
```

## Binding

- **Service binding:** `PLUGIN_WEBHOOKS` → `ppm-plugin-webhooks` in `apps/server/wrangler.jsonc`.
- **Registry:** listed in `apps/server/src/plugins/registry.ts`.
- **Core tests:** bundled for them in `apps/server/vitest.config.ts`.
- **Local dev:** runs with the core through `apps/server/scripts/dev.ts`.
- **Deploy:** deployed before the core by `.github/workflows/deploy.yml`.
