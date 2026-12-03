# Manual

How to run, test and configure PPM locally. For deploying to Cloudflare, see
[docs/self-hosting.md](docs/self-hosting.md).

## Requirements

- Node 24 or later.
- pnpm 12 (`corepack enable` picks up the version pinned in `package.json`). pnpm 8 won't work.

## First run

```bash
pnpm install
cp apps/server/.dev.vars.example apps/server/.dev.vars   # then fill it in (below)
pnpm db:migrate:local
pnpm dev                                                 # builds the web app, starts wrangler dev
```

Open the URL Wrangler prints and claim the deployment with your `SETUP_CODE`.

## Secrets (`apps/server/.dev.vars`)

| Name | Required | Value |
|---|---|---|
| `AUTH_SECRET` | yes | Signs sessions. `openssl rand -base64 32` |
| `SECRETS_KEY` | yes | Encrypts saved sign-in provider secrets. `openssl rand -base64 32` |
| `SETUP_CODE` | to claim only | The one-time code for claiming a fresh deployment. See [docs/setup-code.md](docs/setup-code.md) |

The Worker refuses to start without the required ones. Never commit `.dev.vars`.

## Product name (`APP_NAME`)

The UI and the browser tab say "PPM" unless `APP_NAME` is set. Locally, either edit
`"vars": { "APP_NAME": "…" }` in `apps/server/wrangler.jsonc` and restart `pnpm dev`, or add
`APP_NAME=Acme Projects` to `apps/server/.dev.vars`. It must be 1 to 40 characters. It changes the
tab title, the signed-out page header and every `{{appName}}` in the translation catalogue, and
nothing else: code, packages and the `ppm.appearance` browser key keep the PPM name.

## Scripts (run from the repo root)

| Command | What it does |
|---|---|
| `pnpm dev` | Builds the web app and serves everything through `wrangler dev` |
| `pnpm build` | Builds the web app into `apps/web/dist` |
| `pnpm check` | Lint and format check (Biome) |
| `pnpm format` | Fixes formatting and safe lint issues |
| `pnpm typecheck` | Typechecks every package |
| `pnpm test` | Unit and Worker-runtime tests for every package |
| `pnpm test:e2e` | Browser tests in Chromium, Firefox and WebKit against `wrangler dev` |
| `pnpm openapi:check` | Fails if the API's OpenAPI document changed without a snapshot update |
| `pnpm mcp:check` | Fails if the generated MCP tools (`apps/server/src/mcp/tools.gen.ts`) differ from what the OpenAPI document and the route map produce, or an open route has no tool or description |
| `pnpm plugins:docs` | Regenerates `docs/plugins/REFERENCE.md` and `docs/plugins/schemas/` from the code |
| `pnpm plugins:docs:check` | Fails if the plugin reference differs from what the code generates (CI) |
| `pnpm i18n:check` | Fails on missing translation keys or spec-wording drift |
| `pnpm db:migrate:local` | Applies D1 migrations to the local database |
| `pnpm db:types` | Regenerates the Kysely database types from the migrations (`--verify` only checks) |
| `pnpm e2e:claim-race` | Two simultaneous claims against `wrangler dev`: one must win, one must get 409 |
| `pnpm backup:verify <file.sql.gz>` | Loads a downloaded backup into local SQLite and checks integrity, foreign keys and row counts (docs/self-hosting.md, "Restore a backup") |
| `pnpm upgrade:test [ref]` | Checks released migrations are unchanged since `ref` (default: the nearest `v*` tag, else the merge-base with `main`) and that every migration applies over seed data (`scripts/upgrade-seed.sql`) |
| `pnpm test:scripts` | Tests the operator scripts above (Node's test runner) |
| `pnpm test:s3` | The connected-bucket flow (presigned upload, completion check, download, delete, CORS probe) against Floci at `S3_TEST_ENDPOINT` (default `http://localhost:55000`; start it with `docker run -p 55000:4566 floci/floci`). Skipped when Floci isn't running |

Server-only scripts, run with `pnpm --filter @ppm/server <script>`:

| Script | What it does |
|---|---|
| `test:coverage` | Server tests with coverage thresholds for `auth/` and `permissions/` |
| `openapi:update` | Accepts an intended OpenAPI change by updating the snapshot |
| `mcp:generate` | Regenerates the MCP tools from `openapi.json` and `src/mcp/access.ts`; run it after `openapi:update` when an open route changes |

## Notifications locally (feature 006)

`pnpm dev` runs the `ppm-events` Queue consumer inside `wrangler dev`, so notifications appear
without extra processes. Cron Triggers don't fire on their own locally. To run them by hand, start
the server with `--test-scheduled` and call:

```bash
cd apps/server && npx wrangler dev --test-scheduled
curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"      # outbox sweep
curl "http://localhost:8787/__scheduled?cron=17+3+*+*+*"     # 30-day retention
```

## Email digests locally (feature 007)

Without a real provider, run the e2e fake provider and point the adapters at it. It accepts
Resend's `POST /emails` and keeps what it was sent:

```bash
node apps/web/e2e/fake-email.ts                                # port 8799
cd apps/server && npx wrangler dev --test-scheduled --var EMAIL_API_BASE_URL:http://localhost:8799
curl "http://localhost:8799/captured?to=you@example.com"      # what was sent to you
```

Set up email in Settings → Deployment → Email with provider Resend and any key. A digest scan runs on the minute
cron's every fifth minute; `time` is in milliseconds, so this runs one now:

```bash
curl "http://localhost:8787/cdn-cgi/handler/scheduled?cron=*+*+*+*+*&time=$(( $(date +%s) / 300 * 300000 ))"
```

`EMAIL_API_BASE_URL` is for development and tests only; leave it unset in production.

## Workflow changes locally (feature 009)

Removing a column, changing a column's category, detaching or linking a project move tasks in
the background on the `ppm-workflow` queue, which `wrangler dev` runs locally. The pending work
is the `column_move` table; while it has rows, the board shows the old columns as "Moving tasks
to …". If a move seems stuck, the minute cron wakes the worker for moves older than a minute:

```bash
curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"
cd apps/server && npx wrangler d1 execute DB --local --command "select * from column_move"
```

## Plugins locally (feature 011)

`pnpm dev` runs the core and every plugin Worker in one `wrangler dev` (`-c wrangler.jsonc -c
../../plugins/sample/wrangler.jsonc`), so the core's service bindings reach them and the
`ppm-plugins` queue runs locally. Install the sample plugin from Settings → Workspace → Plugins, complete a
task, and its delivery log shows the delivery. Retries and scheduled runs are woken by the minute
cron; the sample's daily run is at 06:00 UTC:

```bash
curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"                       # due retries
curl "http://localhost:8787/cdn-cgi/handler/scheduled?cron=*+*+*+*+*&time=$(date -u -j -f %FT%T 2026-12-01T06:00:00 +%s)000"
cd apps/server && npx wrangler d1 execute DB --local --command "select event, status, attempts, last_answer from plugin_delivery order by created_at desc limit 10"
```

A plugin's own tests: `pnpm --filter @ppm/plugin-sample test` (Workers runtime, fake event
harness). To write a plugin, start from `plugins/sample/README.md` and `docs/plugins/GUIDE.md`.

## Webhooks locally (feature 012)

`pnpm dev` also runs the webhooks plugin. Add a webhook in Settings → Workspace → Plugins → Webhooks. The
address must be public `https`: localhost and private addresses are refused. To receive on your
machine, run a Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:3000`) and use the
`https://….trycloudflare.com` address it prints. "Send test event" answers at once. Real events
go out on the next drain, and the minute cron (above) wakes retries.

```bash
pnpm --filter @ppm/plugin-webhooks test                                    # harness tests
pnpm --filter @ppm/server exec vitest run test/plugins/webhooks.test.ts    # end to end via the core
```

Receivers verify signatures as `docs/webhooks.md` shows.

## MCP locally (feature 013)

`pnpm dev` serves the MCP endpoint at `http://localhost:8787/mcp`. Connect Claude Code with
`claude mcp add --transport http ppm http://localhost:8787/mcp`, then `/mcp` → ppm →
Authenticate; sign in as a workspace member and choose Allow. Hosted clients need a tunnel
(`cloudflared tunnel --url http://localhost:8787`). See `docs/mcp.md`.

- An API route is open to AI clients only when `apps/server/src/mcp/access.ts` names its tool;
  every route must be classified there (a test fails otherwise). An open route needs a
  `description` in its `createRoute`, written for models.
- After changing an open route: `pnpm --filter @ppm/server openapi:update`, then
  `pnpm --filter @ppm/server mcp:generate`.

```bash
pnpm --filter @ppm/server exec vitest run test/mcp/    # OAuth flow, principal, tools, budgets
```

## Before the first e2e run

```bash
pnpm --filter @ppm/web exec playwright install
```

Each e2e run starts from a fresh database in `apps/server/.wrangler/e2e` and its own secrets, so
it doesn't need `.dev.vars`.

## Changing the database

1. Add a new file in `apps/server/migrations/`. Never edit a migration that has shipped.
2. `pnpm db:migrate:local`
3. `pnpm db:types` (never hand-edit the generated types).

## Before committing

Husky (`.husky/`, set up by `pnpm install`) runs two hooks:

- **pre-commit:** `pnpm check`, `pnpm typecheck` and `pnpm i18n:check`.
- **pre-push:** the Kysely types, OpenAPI and plugin reference drift checks, then `pnpm test`
  (about 2 minutes).

The hooks run with the `node` and `pnpm` on your shell's `PATH`, which must be Node 24 or later.
CI runs the same checks again, with coverage thresholds. To run them yourself:

```bash
pnpm check && pnpm typecheck && pnpm i18n:check && pnpm openapi:check && pnpm test
```
