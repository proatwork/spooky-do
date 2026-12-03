# SpookyDo

*Self-hosted project management on Cloudflare Workers and D1, with a built-in MCP server so your
AI client can work on your tasks.*

<p align="center">
  <img src="docs/images/board.png" width="720" alt="The SpookyDo board in dark mode, with To Do, In Progress and Done columns">
</p>

You plan work on boards and lists, talk it over in comments, attach files, get notified when
something changes, and search across all of it. Your AI client can read and update your tasks
through the MCP server, and the activity log records each of its changes under your name.

SpookyDo is free and open source. You run it in your own Cloudflare account, so your data stays
there, and there is no subscription or per-seat price. I tried to keep it calm and plain, so that
someone new can use it without a walkthrough.

It's a personal project that I built as a portfolio piece, based on the design and ideas of
[Kaneo](https://github.com/usekaneo/kaneo) (see [Acknowledgements](#acknowledgements)).

## Work with your AI client

Connect Claude, ChatGPT, Cursor, Claude Code, Codex or any client that supports remote MCP
servers with OAuth, then ask it things like "what's on my plate?" or "move TEST-8 to In Progress
and tell the team why".

- The client acts as you. It signs in through your browser and gets your workspaces and your role
  in each, so a Viewer's client can read but can't change anything.
- The activity log shows each change as yours, marked **via MCP**.
- Admin work, archiving, deleting and file contents aren't available through MCP. The server
  enforces this, whatever the model is told.
- Settings → My account → Connected apps lists every client, and **Disconnect** cuts one off
  straight away.
- SpookyDo never calls a model itself. The client and its model are yours.

To connect Claude Code:

```bash
claude mcp add --transport http spookydo https://pm.example.com/mcp
```

### How the client signs in

The client signs in with OAuth, so you don't copy any API keys:

1. Add `https://<your-address>/mcp` to the client as a remote MCP server.
2. The client opens SpookyDo's sign-in page in your browser. Sign in as usual.
3. A consent page shows which client is asking and the address it will return to. Check the
   address, then choose **Allow**.

Each token is issued for that one MCP address, and the client has to name the address when it
signs in (the OAuth `resource` parameter). Claude, ChatGPT, Cursor and Claude Code all do. A
client that goes unused for 30 days has to sign in again, and if an admin resets your password,
your clients are refused until you set a new one. All your clients together can make 100 calls a
minute.

[docs/mcp.md](docs/mcp.md) has the full tool list and the safety notes.

## Features

- Workspaces, projects and boards. Drag tasks between columns; tasks have subtasks, assignees,
  due dates and checklists in their descriptions.
- Comments with replies, reactions, mentions and task references. You can resolve a thread.
- File attachments on tasks and comments, stored in Cloudflare R2 or your own S3-compatible
  bucket.
- An inbox, a My Tasks view and email digests.
- Labels, and workflow templates that reuse the same columns across projects.
- Search with filters such as `assignee:me`, `status:`, `label:` and `due:`.
- Plugins and outbound webhooks, with a generated reference that CI checks.
- Public read-only links to a project.
- Sign-in with a password, Google or Microsoft, optionally limited to the email domains you
  choose.
- Daily database backups to R2, and a tested way to restore them.
- WCAG 2.2 AA accessibility, full keyboard use, and light and dark themes.

## How it runs

One Cloudflare Worker serves the API and the web app. D1 holds all data of record, R2 holds files,
avatars and backups, Queues do the background work, and Durable Objects push live updates.
Each deployment is a separate instance with its own data.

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

To show a different name instead of SpookyDo, set `APP_NAME`.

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
