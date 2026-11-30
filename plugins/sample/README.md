# Sample plugin

The template for new plugins, and a working example (feature 011).

It does three things:

- It subscribes to `task.completed` and `comment.created`.
- Each event adds one to a count in plugin storage, under `count:<event name>`.
- Every day at 06:00 UTC it writes `summary:<YYYY-MM-DD>` with the counts as JSON.

Read [docs/plugins/GUIDE.md](../../docs/plugins/GUIDE.md) first. The exact event catalog, manifest
schema, scopes and request bodies are in [docs/plugins/REFERENCE.md](../../docs/plugins/REFERENCE.md).

## Files

| File | What it is |
|---|---|
| `src/manifest.ts` | The manifest: ID, events, scopes, settings, schedules, outbound hosts, limits. |
| `src/index.ts` | The Worker: `createPlugin({ onEvent, onScheduled })`. |
| `src/keys.ts` | The storage keys. Keep helpers out of `src/index.ts`: its exports are the Worker's. |
| `test/plugin.test.ts` | Tests in the Workers runtime, with the fake harness. |
| `wrangler.jsonc` | The Worker's configuration. No bindings and no vars. |
| `vitest.config.ts` | Runs the tests in the Workers runtime. |

## Make a new plugin from this template

1. Copy the folder: `cp -R plugins/sample plugins/<name>`. Delete `node_modules` in the copy.
2. In `package.json`, set `"name": "@ppm/plugin-<name>"`.
3. In `wrangler.jsonc`, set `"name": "ppm-plugin-<name>"`. Don't add D1, R2, KV, secrets or vars
   (constitution IV).
4. In `src/manifest.ts`, set `id`, `name`, `version` and `description`. Then list your events,
   the fewest scopes that work, your settings, schedules and outbound hosts.
5. Write `onEvent` (and `onScheduled` if you have schedules) in `src/index.ts`.
6. Rewrite the tests in `test/`. Send events with `deliver`, runs with `runScheduled`, and stub
   the API with `fakeApi().respond(...)`.
7. Run `pnpm install` at the root, then:

   ```sh
   pnpm --filter @ppm/plugin-<name> test
   pnpm --filter @ppm/plugin-<name> typecheck
   ```

## Bind it to the core

The core only knows plugins it binds. Make all three changes, or the core's tests fail:

1. **Service binding.** In `apps/server/wrangler.jsonc`, add to `services`:

   ```jsonc
   { "binding": "PLUGIN_<NAME>", "service": "ppm-plugin-<name>" }
   ```

2. **Registry.** In `apps/server/src/plugins/registry.ts`, import the manifest and add an entry:

   ```ts
   import myPlugin from "@ppm/plugin-<name>/manifest";
   // …
   { binding: "PLUGIN_<NAME>", manifest: myPlugin },
   ```

   Add `"@ppm/plugin-<name>": "workspace:*"` to `apps/server/package.json` dependencies.

3. **Test runtime.** In `apps/server/vitest.config.ts`, add the plugin to `PLUGINS`:

   ```ts
   { name: "ppm-plugin-<name>", entry: "../../plugins/<name>/src/index.ts" },
   ```

   The core's tests bundle it with esbuild (`platform: "neutral"`) and run it as a real Worker.
   So use web APIs only: no `node:` imports.

## Run and deploy

- Locally, run the core and the plugin together from `apps/server`:
  `wrangler dev -c wrangler.jsonc -c ../../plugins/<name>/wrangler.jsonc`.
- Deploy every plugin Worker **before** the core, so each service binding has a Worker behind it.
