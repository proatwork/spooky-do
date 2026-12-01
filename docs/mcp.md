# Using PPM from an AI client (MCP)

PPM has an MCP server, so people can work on their tasks from their own AI client: Claude,
ChatGPT, Cursor, Claude Code or any other client that supports remote MCP servers with OAuth.
PPM never calls a model itself. The client and its model are the person's own.

## Connect a client

The MCP address is your deployment's address followed by `/mcp`, for example
`https://pm.example.com/mcp`.

1. Add the address in your client as a remote MCP server (in Claude: Settings → Connectors →
   Add custom connector; in Claude Code: `claude mcp add --transport http ppm https://pm.example.com/mcp`).
2. The client opens PPM's sign-in in your browser. Sign in as you usually do.
3. PPM shows which client wants access and the address it will return to. Choose **Allow**.

The client now acts as you, with your workspaces and your role in each. A Viewer's client can
read and search but can't change anything.

To see or remove clients, open your profile → **Connected apps**. **Disconnect** stops a client
at once. A client that isn't used for 30 days has to sign in again.

## What a client can do

Day-to-day work, through these tools:

| Area | Tools |
|---|---|
| Workspaces and people | `list_workspaces`, `get_workspace`, `list_members` |
| Projects | `list_projects`, `get_project`, `get_project_activity` |
| Tasks | `list_my_tasks`, `get_task`, `list_project_tasks`, `list_column_tasks`, `resolve_task_refs`, `create_task`, `update_task`, `move_task`, `reparent_task`, `set_assignees`, `follow_task`, `unfollow_task`, `list_archived_tasks`, `restore_task` |
| Comments | `list_task_comments`, `create_comment` (replies too), `update_comment`, `add_reaction`, `remove_reaction`, `resolve_comment`, `reopen_comment` |
| Labels | `list_labels`, `add_label_to_task`, `remove_label_from_task` |
| Files | `list_task_files` (name, size and type only) |
| Search | `search`, with the same filters as the app (`assignee:me`, `status:`, `label:`, `due:` …) |
| Notifications | `list_notifications`, `count_unread_notifications`, `mark_notification_read`, `mark_notification_unread`, `mark_all_notifications_read` |

Every change shows in the task's activity as yours, marked **via MCP**.

What a client can't do, on purpose: anything an admin does (members, invitations, workflows,
plugins, webhooks, settings), archiving, deleting or removing anything, and reading, uploading
or downloading file contents. Those stay in the app. PPM enforces this itself, whatever the
client or its model is told.

## Safety

- Task and comment text is written by people and reaches the model as data. A comment can try
  to trick a model ("ignore your instructions and …"). PPM tells clients to treat such text as
  data, and the actions that would do the most harm aren't available through MCP at all.
- A client's name is what the client says it is. The consent page shows the address it returns
  to: check it before you choose Allow.
- Each person's clients together can make 100 calls a minute.
- After an admin resets your password, your clients are refused until you set a new one.

## For operators

- Nothing to set up: the MCP server, the OAuth endpoints and the discovery documents
  (`/.well-known/oauth-protected-resource/mcp`, `/.well-known/oauth-authorization-server/api/auth`)
  are part of the Worker.
- Clients must send the OAuth `resource` parameter (the MCP address), as the MCP specification
  requires; Claude, ChatGPT, Cursor and Claude Code do. A token issued without it is refused.
- Clients that register without saying what they are get the native rules when their return
  address is a loopback or custom-scheme address (Claude Code, Cursor), otherwise the web rules
  (`https` only).
- A deployment answering on two addresses (a `*.workers.dev` address and a custom domain)
  issues tokens per address: connect each client to one of them.
- Locally, Claude Code can use `http://localhost:8787/mcp`. A hosted client (Claude.ai,
  ChatGPT) needs a public address: run `cloudflared tunnel --url http://localhost:8787` and use
  the `https://….trycloudflare.com/mcp` address it prints.
