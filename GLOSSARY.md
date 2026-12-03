# Glossary

The UI, API, docs and plugin reference use these terms word for word (constitution XIII).

| Term | Meaning | Internal name |
|---|---|---|
| **Deployment** | One company's single installation of the product, on its own Cloudflare account. It is either unclaimed or claimed. | `deployment_state` |
| **Setup code** | A one-time secret (`SETUP_CODE`) the operator sets when deploying. Entering it claims an unclaimed deployment. The product never shows or logs it. | `SETUP_CODE` |
| **Deployment admin** | A person with Admin rights in every workspace, who also manages sign-in, company domains and users. | `user.role = 'deployment_admin'` |
| **Workspace** | A team or department inside the company, such as Engineering or HR. | better-auth `organization` |
| **Member** | A person who belongs to a workspace, with one role: Admin, Member or Viewer. Also the name of the middle role. | better-auth `member` |
| **Admin** (workspace) | Manages a workspace's members, roles, invitations and auto-join setting. | `member.role = 'admin'` |
| **Viewer** | Sees everything in a workspace but can't create, edit or comment. | `member.role = 'viewer'` |
| **Invitation** | A link that lets one person join a workspace with a role. It is pending, accepted, expired or **revoked**. | `invitation`; "revoked" is stored as `canceled` |
| **Company domain** | An email domain the deployment admin sets as the company's own, such as `acme.com`. | `deployment_settings.company_domains` |
| **Auto-join** | A workspace setting that adds people from the company domains on their first sign-in, with a default role. | `organization.auto_join_enabled` |
| **Domain enforcement** | The deployment-wide "Require company email domains" setting. | `deployment_settings.require_company_domains` |
| **Deactivated** | An account that can't sign in. Accounts are never deleted. | `user.banned = 1` |
| **Appearance** | How the app looks for one person: their theme and accent. It follows them to every device they sign in to. | `user.theme`, `user.accent`; `localStorage["ppm.appearance"]` |
| **Theme** | Light, Dark or Auto. Auto follows the device's light or dark setting. | `user.theme` (`light`, `dark`, `auto`); `<html data-theme>` |
| **Accent** | The colour of primary buttons, links, the current selection and focus rings, chosen from 8 tested presets. Never red. | `user.accent`; `<html data-accent>` |
| **Settings** | The area for everything that isn't daily work, opened from the Settings link at the bottom of the sidebar. Its menu has up to three headings: My account, the workspace, and Deployment. | `/settings/…`; `SettingsNav` |
| **My account** | The Settings heading for one person's own account: their details, appearance, password and connected accounts and apps. | `/settings/account` |
| **Workspace settings** | The Settings heading for one workspace ("Workspace · {name}"): General, Members, Labels, Workflows, Plugins and Audit log. Everyone in the workspace sees it; General and Audit log are for its Admins. Also the switcher menu item that opens it. | `/settings/workspace/{id}/…` |
| **Deployment** (Settings heading) | The Settings heading only deployment admins see: workspaces, company workflows, users, sign-in, email, files, backups, domains and the deployment's audit log. | `/settings/deployment/…` |
| **Project** | A body of work inside a workspace, such as "Onboarding". It has a name and a key, and holds tasks. | `project` |
| **Project key** | Two to six capital letters or digits, starting with a letter, such as `ONB`. It prefixes the project's task numbers and never changes. | `project.key` |
| **Task** | One piece of work in a project, with a title, status, assignees, priority and due date. | `task` |
| **Task number** | A task's permanent reference: the project key and a number, such as `ONB-42`. Never reused. | `task.number`; `ref` in the API |
| **Task drawer** | The panel that opens from the right over a project's board, list or Activity when someone opens a task there. It shows the whole task; the view stays behind it. | `?task={KEY-n}` on the view's address; `TaskDrawer` |
| **Full page** (of a task) | The task's own page, at its task link. It shows the same task as the drawer, with its properties in a panel on the right. | `/workspace/{id}/t/{KEY-n}` |
| **Subtask** | A task under another task, in the same project. It's a full task. Tasks nest up to 5 levels. | `task.parent_id` |
| **Column** | One step of a project's workflow, such as To Do or Done. A task's status is its column. | `workflow_column` |
| **Status category** | What a column means for progress: backlog, todo, in progress, done or cancelled. | `workflow_column.category` |
| **Workflow** (template) | An ordered list of columns that projects use. A project linked to a workflow follows every change to it. Every deployment starts with the Starter workflow. | `workflow_template` |
| **Company template** | A workflow deployment admins manage, usable in every workspace. One is the company default. | `workflow_template` with `workspace_id` null; `deployment_settings.default_template_id` |
| **Workspace template** | A workflow a workspace's admins manage, usable only in that workspace. One can be the workspace default. | `workflow_template.workspace_id`; `workspace_workflow.default_template_id` |
| **Detached project** | A project with its own columns instead of a linked workflow. Workspaces can turn detaching off. | `workflow_template.project_id`; `workspace_workflow.allow_detach` |
| **Priority** | None, Low, Medium, High or Urgent. | `task.priority` |
| **Label** | A coloured tag such as "Bug" that anyone can put on tasks. Labels belong to the workspace, so every project shares them. | `label`, `task_label` |
| **Assignee** | A workspace member a task is assigned to. A task can have several. | `task_assignee` |
| **Archive** (task or project) | Taking a task (with its subtasks) or a project out of view without deleting it. It can be restored. | `task.archived_at`, `project.archived_at` |
| **Comment** | A message a Member or Admin writes on a task, in Markdown. Its author can edit or delete it; a deleted comment leaves "Comment deleted" in its place and its text is gone. | `comment` |
| **Mention** | A reference to a workspace member inside a comment, written by typing "@" and picking the person. It shows their current name. | `comment_mention`; `@[name](mention:userId)` in the text |
| **Timeline** | A task's story on its page: its comments and recorded changes, oldest first. | `change_event` rows of the task |
| **Activity** (of a project) | The project's recent changes and comments across its tasks, newest first. | `change_event` rows of the project |
| **Follow** (a task) | To hear about a task's comments and changes to its status, priority, due date or archive state. Creators, assignees, commenters and people mentioned follow automatically; anyone who can see the task can follow or unfollow it. | `task_follow` |
| **Notification** | What one person is told about one task: a mention, an assignment, or changes to a task they follow. Changes close together merge into one. Kept for 30 days. | `notification`, `notification_event` |
| **Inbox** | A person's list of notifications across their workspaces, grouped by task, newest first. The bell shows how many are unread. | `/inbox` |
| **My tasks** | A workspace's open tasks and subtasks assigned to you, grouped by project. | `/workspace/{id}/my-tasks` |
| **Digest** | A daily or weekly email listing a person's unread notifications from its period, in the inbox's words. Each person chooses Off, Daily or Weekly. | `user.digestFrequency`, `user.digestDueAt` |
| **Email setup** | The deployment's one email configuration: provider (Resend or Postmark), API key, From name and address, the deployment's address, and whether email is on. | `email_setup` |
| **Delivery log** | Each email attempt (digest or test) with its recipient, status and the provider's reference or reason. Kept for 30 days. | `email_delivery` |
| **Search** | Finding tasks across the workspaces you belong to, from anywhere with `mod+K` or `/`, by words, a task number or filters. | `GET /api/search`; `task_fts`, `comment_fts` |
| **Filter** | Part of a search that narrows by a property, such as `assignee:me` or `label:bug`. A `-` in front excludes. Each common filter is also a chip. | `packages/shared/src/search.ts` |
| **Query** | What someone typed into search or a project's filter box: words plus filters. It's kept in the page's address, so a link reproduces it. | `?q=` |
| **Plugin** | An add-on that comes with the deployment, runs as its own Worker and acts only through the API, with the permissions it asks for. Workspace admins install it per workspace. | `plugins/<name>/`; `apps/server/src/plugins/registry.ts` |
| **Installation** | A plugin installed in one workspace: its own member (shown as "{plugin} (Plugin)"), its approved permissions, its settings, the events and projects it covers, and whether it's on or turned off. Some plugins can be added more than once; all of a plugin's installations in a workspace share its member. | `plugin_installation` |
| **Event** (plugins) | A named, versioned notice of a change that plugins can listen to, such as `task.completed`. Reserved events are documented but not sent yet. | `EVENT_CATALOG` in `packages/shared/src/plugin-events.ts` |
| **Delivery** | One event sent to one installation, with its status (Delivered, Retrying, Failed), attempts and the plugin's answer. Kept for 30 days and can be redelivered. A test delivery is an example event an admin sent by hand. | `plugin_delivery` |
| **Scope** | One permission a plugin asks for, such as "Read tasks". Shown to admins as words, never as the code. | `PLUGIN_SCOPES`; `tasks:read` |
| **Webhook** | An address in another system that gets this workspace's changes as signed HTTP requests. One webhook is one installation of the Webhooks plugin, with a name, an `https` address, its events and projects. | `plugins/webhooks/`; `docs/webhooks.md` |
| **Signing secret** | The key a webhook signs its requests with, so the receiver can tell they're genuine. Made by the app and shown once; it can be regenerated. | `whsec_…`; `PPM-Signature` |
| **Public link** | A secret address that lets anyone see one project's tasks read-only, without signing in. Off until a workspace admin turns it on; it shows no people, comments or activity. Replacing it or turning it off stops the old address at once. | `project.public_token_hash`; `/share/{token}` |
| **Backup** | A copy of the whole database as SQL in the deployment's R2 bucket, written every night and on request. It leaves out sign-in sessions. The last 35 days and one a month for a year are kept. | `backup`; `ppm-backups` |
| **Attachment** | A file added to a task or to one comment, shown as a "file" in the UI. Only people who can see the task can download it. Images show a preview; everything else only downloads. A removed file's content is deleted for good after 35 days. | `attachment`; `ppm-attachments` |
| **AI client** | An AI app a person uses with PPM through MCP, such as Claude, ChatGPT or Cursor. It registers itself and gets nothing until the person allows it; then it acts as that person, with their roles, for day-to-day work only. Its changes read "via MCP". | `oauthClient`; `/mcp` |
| **Connected app** | An AI client a person has allowed. Listed in the profile under "Connected apps"; disconnecting it ends its access at once. | `oauthConsent`; `/api/me/mcp-clients` |
| **Dropbox link** | An attachment that points to a file in Dropbox. PPM keeps the address and a name, never the file; Dropbox's sharing settings decide who can open it. | `attachment.kind = 'dropbox'` |
| **Storage location** | Where new uploads go, chosen by the deployment admin: the built-in storage or a connected S3-compatible bucket. Each file stays readable where it was stored. | `deployment_settings.storage_location_id`; `storage_location` |
| **Reply** | A comment under a top-level comment. Replies are one level deep: a reply to a reply joins the same thread. | `comment.parent_id` |
| **Reaction** | One of six emoji a member puts on a comment: 👍 👎 😄 🎉 ❤️ 👀. Reactions don't notify anyone. | `comment_reaction` |
| **Resolved thread** | A top-level comment and its replies folded into one line once the discussion is settled. Any Member or Admin can resolve or reopen it; a new reply reopens it. | `comment.resolved_at` |
