# SpookyDo

Lean, self-hosted project management on Cloudflare Workers and D1, with an MCP server built in so
your AI client can work your tasks.

*Spooky action at a distance, with a paper trail.*

Your company runs it in its own Cloudflare account. All data stays there, and there's no per-seat
price. It aims to be calm and plain: a tool that stays out of the way of the work, and that new
colleagues can use without a walkthrough.

## Work with your AI client

SpookyDo has an MCP server. Connect Claude, ChatGPT, Cursor, Claude Code, Codex or any client
that supports remote MCP servers with OAuth, and ask it things like "what's on my plate?" or
"move TEST-8 to In Progress and tell the team why".

- **It acts as you.** The client signs in through your browser and gets your workspaces and your
  role in each. A Viewer's client can read but not change anything.
- **Every change is on the record.** The activity log shows each change as yours, marked
  **via MCP**.
- **The risky actions aren't there.** No admin work, no archiving, no deleting and no file
  contents through MCP. The server enforces this, whatever the model is told.
- **You stay in control.** Settings → My account → Connected apps lists every client. Disconnect stops one at
  once.
- **SpookyDo never calls a model itself.** The client and its model are yours.

Connect Claude Code in one line:

```bash
claude mcp add --transport http spookydo https://pm.example.com/mcp
```

Details, the full tool list and the safety notes: [docs/mcp.md](docs/mcp.md).

## Features

- **Workspaces, projects and boards.** Drag tasks between columns, with subtasks, assignees, due
  dates and task lists in descriptions.
- **Comments.** Replies, reactions, mentions, task references, and threads you can resolve.
- **Files.** Attach to tasks and comments, kept in Cloudflare R2 or in your own S3-compatible
  bucket.
- **Notifications.** An inbox, a My Tasks view, and email digests.
- **Labels and workflow templates.** Reuse the same columns across projects.
- **Search** with filters such as `assignee:me`, `status:`, `label:` and `due:`.
- **Plugins and outbound webhooks**, with a generated, machine-checked reference.
- **Public links** to share a read-only project outside the company.
- **Sign-in** with a password, Google or Microsoft. You can limit it to your company's email
  domains.
- **Operations.** Daily database backups to R2 and a tested restore path.
- **Accessible.** WCAG 2.2 AA, usable from the keyboard, light and dark themes.

## How it runs

One Cloudflare Worker serves the API and the web app. D1 holds all data of record, R2 holds files,
avatars and backups, Queues do the background work, and Durable Objects push live updates.
One deployment serves one company.

You need a Cloudflare account on the **Workers Paid** plan. The free plan's CPU limit is too low
for password hashing.

## Run it locally

You need Node 24 or later and pnpm 12.

```bash
pnpm install
cp apps/server/.dev.vars.example apps/server/.dev.vars   # then fill it in, see MANUAL.md
pnpm db:migrate:local
pnpm dev
```

Open the address Wrangler prints (usually `http://localhost:8787`) and claim the deployment with
your `SETUP_CODE`.

## Deploy

Follow [docs/self-hosting.md](docs/self-hosting.md). It lists the Cloudflare resources and
secrets, and the first-deploy commands. The `deploy` GitHub workflow runs the same steps.

To show your company's name instead of the default, set `APP_NAME`.

## Documentation

| Doc | What's in it |
|---|---|
| [MANUAL.md](MANUAL.md) | Run, test and configure locally, and every script |
| [docs/self-hosting.md](docs/self-hosting.md) | Deploy, upgrade, sign-in providers, email, files, backups and restore |
| [docs/mcp.md](docs/mcp.md) | Connect an AI client |
| [docs/webhooks.md](docs/webhooks.md) | Outbound webhooks |
| [docs/plugins/GUIDE.md](docs/plugins/GUIDE.md) | Write a plugin |
| [docs/setup-code.md](docs/setup-code.md) | Claim a new deployment |
| [specs/](specs/) | The specification, plan and tasks for each feature |

## Development

```bash
pnpm check        # lint and format (Biome)
pnpm typecheck
pnpm test         # unit tests and tests in the Workers runtime
```

`pnpm openapi:check`, `pnpm mcp:check`, `pnpm plugins:docs:check` and `pnpm i18n:check` catch
drift in the generated API document, MCP tools, plugin reference and translations. MANUAL.md lists
the rest.

## Acknowledgements

SpookyDo takes its inspiration from [Kaneo](https://github.com/usekaneo/kaneo), an open-source,
MIT-licensed project management tool. Its calm, simple design shaped the look of the board and
task pages, and its MCP server shaped ours. SpookyDo is a separate project and is not affiliated
with Kaneo.

## License

[AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html). If you change SpookyDo and let people
use it over a network, you must offer them your source code.
