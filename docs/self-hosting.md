# Self-hosting

PPM runs as one Cloudflare Worker in your company's own Cloudflare account. One deployment serves
one company.

## Requirements

- A Cloudflare account on the **Workers Paid** plan. The free plan's 10 ms of CPU per request is
  too little for password hashing and sign-in.
- Node 24 or later and pnpm 12, for building and deploying.

## Resources

`apps/server/wrangler.jsonc` declares everything the Worker needs:

| Binding | What it is |
|---|---|
| `DB` | The D1 database. It holds all data of record. |
| `AVATARS` | An R2 bucket for avatar images. |
| `USER_CHANNEL` | A Durable Object namespace for live access updates. It holds no data. |
| `AUTH_RATE_LIMITER` | A Workers Rate Limiting binding: a coarse flood guard on sign-in routes. |
| `ASSETS` | The web app, built into `apps/web/dist`. |
| `PROJECT_HUB` | A Durable Object namespace for live project updates. It holds no data. |
| `EVENTS` | The `ppm-events` Queue: after every change, it wakes the job that turns changes into notifications (feature 006). Failed runs go to the `ppm-events-dlq` dead-letter queue. |
| `EMAIL_QUEUE` | The `ppm-email` Queue: digest scans and one message per digest email (feature 007). Messages that keep failing go to the `ppm-email-dlq` dead-letter queue. |
| `WORKFLOW_QUEUE` | The `ppm-workflow` Queue: moves tasks in batches after a column is removed, a column's category changes or a project's workflow changes, and tells open boards about template changes (feature 009). Failed runs go to the `ppm-workflow-dlq` dead-letter queue. |
| `PLUGIN_QUEUE` | The `ppm-plugins` Queue: wakes the job that sends events and scheduled runs to plugins (feature 011). Retries are kept on each delivery, not in the queue. Failed wake-ups go to the `ppm-plugins-dlq` dead-letter queue. |
| `PLUGIN_RATE_LIMITER` | A Workers Rate Limiting binding: 60 API calls a minute per plugin installation. |
| `PLUGIN_SAMPLE` | A service binding to the `ppm-plugin-sample` Worker (`plugins/sample`). Each plugin the deployment offers is one such binding; remove a binding to stop offering that plugin. |
| `PLUGIN_WEBHOOKS` | A service binding to the `ppm-plugin-webhooks` Worker (`plugins/webhooks`): outbound webhooks (feature 012). |
| `SHARE_RATE_LIMITER` | A Workers Rate Limiting binding: 120 requests a minute per IP address on public project links (feature 014). |
| `BACKUPS` | The `ppm-backups` R2 bucket: daily database backups (feature 015). |
| `ATTACHMENTS` | The `ppm-attachments` R2 bucket: files attached to tasks and comments, when they're kept in built-in storage (feature 008). The Worker refuses to start without it. |
| `BACKUP_QUEUE` | The `ppm-backups` Queue: one message per backup step (feature 015). A step that keeps failing marks the backup failed itself; the `ppm-backups-dlq` dead-letter queue catches anything else. |

Two Cron Triggers run on the Worker: every minute, a sweep re-wakes the notification job if a
change has waited more than 30 seconds or a workflow change has waited more than a minute, and
every fifth minute it also starts a digest scan;
daily at 03:17 UTC, notifications and delivery log entries older than 30 days are deleted. Queues
and Cron Triggers are included in the Workers Paid plan.

Wrangler creates missing resources on the first deploy, **except the queues**: create them once,
before the first deploy (see below). Before deploying, change `database_name`
and `bucket_name` if those names are already taken in your account.

## Secrets

Set these with `wrangler secret put <NAME>`, from `apps/server`:

| Secret | Required | What it is |
|---|---|---|
| `AUTH_SECRET` | yes | Signs sessions. Use 32 random bytes, for example `openssl rand -base64 32`. |
| `SECRETS_KEY` | yes | Encrypts saved sign-in provider secrets in D1. Use 32 random bytes. |
| `SETUP_CODE` | only to claim | The one-time code that claims a fresh deployment. See [setup-code.md](setup-code.md). |

The Worker refuses to start without the required secrets. Google and Microsoft sign-in, and later
email, are configured inside the app, not as secrets.

## Product name (`APP_NAME`)

The name people see in the browser tab, on the sign-in page and in the app is "PPM" unless you
set `APP_NAME`. It's a plain variable, not a secret. Set it in `apps/server/wrangler.jsonc`:

```jsonc
"vars": { "APP_NAME": "Acme Projects" }
```

Then deploy again. It must be 1 to 40 characters after trimming, or the Worker refuses to start.
The Worker writes the name into every page it serves, so link previews in Slack or Teams show it
too, and it costs no database query.

Set it in `wrangler.jsonc`, not in the Cloudflare dashboard: `wrangler deploy` replaces dashboard
variables with the ones in the file unless you add `"keep_vars": true`.

### Content Security Policy

There's no Content Security Policy today. If you add one, allow the small inline script in
`apps/web/index.html` (it paints the person's theme before the page loads) by its hash, for
example `script-src 'self' 'sha256-…'`. Recompute the hash whenever that script changes.

## First deploy

```bash
pnpm install
pnpm build                                              # builds the web app
cd apps/server
wrangler secret put AUTH_SECRET
wrangler secret put SECRETS_KEY
wrangler secret put SETUP_CODE
wrangler queues create ppm-events                       # once per account
wrangler queues create ppm-events-dlq                   # once per account
wrangler queues create ppm-email                        # once per account
wrangler queues create ppm-email-dlq                    # once per account
wrangler queues create ppm-workflow                     # once per account
wrangler queues create ppm-workflow-dlq                 # once per account
wrangler queues create ppm-plugins                      # once per account
wrangler queues create ppm-plugins-dlq                  # once per account
wrangler queues create ppm-backups                      # once per account
wrangler queues create ppm-backups-dlq                  # once per account
wrangler r2 bucket create ppm-avatars                   # once per account
wrangler r2 bucket create ppm-backups                   # once per account
wrangler r2 bucket create ppm-attachments               # once per account
(cd ../../plugins/sample && wrangler deploy)            # every plugin, before the core
(cd ../../plugins/webhooks && wrangler deploy)
wrangler d1 migrations apply DB --remote                # always before deploying
wrangler deploy
```

Open the deployment's URL, enter the setup code and create the first admin account.

The repository's `deploy` workflow (`.github/workflows/deploy.yml`) does the same steps: it creates
any queue or R2 bucket that's missing, deploys the plugin Workers, applies the migrations, then deploys the core. It needs the repository secrets `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID`. It deploys only a commit on `main` that the `ci` workflow has passed on; it
runs no tests itself.

## Plugins (feature 011)

Plugins come with the deployment: each one in `plugins/<name>/` is its own Worker, bound to the
core in `apps/server/wrangler.jsonc` under `services`. Workspace admins install them from
Settings → Workspace → Plugins. Plugin Workers have no database, storage or secret bindings; they act only
through the API with a short-lived token.

- **Deploy order:** a plugin's Worker must exist before the core that binds it.
- **Stop offering a plugin:** remove its binding and registry entry, then deploy. Installations
  stay, marked unavailable, until a workspace admin uninstalls them.
- ‼️ **Check once after the first deploy:** plugins call the API at the address the installing
  admin used. A Worker fetching another Worker in the same Cloudflare account by URL can be
  refused depending on how the core is routed (a custom domain works; some `workers.dev` and
  same-zone route setups don't). Install the sample plugin, complete a task, and check its
  delivery log shows "Delivered". If it shows failures, serve the core on a custom domain. The
  webhooks plugin reads each event's details the same way, so a webhook's real events (not its
  test event, which skips that read) fail the same way.

## Webhooks (feature 012)

Webhooks are the `webhooks` plugin: workspace admins add them in Settings → Workspace → Plugins → Webhooks,
up to 20 per workspace. Receivers are documented in [webhooks.md](webhooks.md).

- **Addresses** must be public `https`. The deployment refuses localhost, private, link-local,
  metadata and other reserved addresses, in any notation, when a webhook is saved and again
  before each request.
- **Internal receivers:** Workers can't reach a private network. Give the receiver a public
  address, or put it behind a Cloudflare Tunnel and use the tunnel's hostname.
- **Turned off after failures:** after 5 failed deliveries in a row (each retried for about 24
  hours) a webhook turns itself off. The workspace's admins are emailed when email is set up
  (Settings → Deployment → Email), and the Plugins page says why either way.

## Public links (feature 014)

A workspace admin can turn on a public link for a project in Project settings → Public link.
Anyone with the link sees that project's live tasks read-only, without signing in, at
`/share/<token>`. It's off for every project until an admin turns it on.

- **What it shows:** the project's name and description, its statuses, and each task's number,
  title, priority, due date, labels, subtask progress, description and subtasks.
- **What it never shows:** people (no names, emails or pictures; mentions read `@…`), comments,
  activity, archived tasks and other projects.
- **Turning it off or creating a new link** stops the old address at once. So does archiving
  the project or the workspace.
- **Storage:** the database keeps only a SHA-256 hash of each token and a copy encrypted with
  `SECRETS_KEY`. A copy of the database holds no working links. Rotating `SECRETS_KEY` without
  keeping the old key means admins have to create new links.
- **Headers:** public pages and their API answers are sent with `Cache-Control: no-store`,
  `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer`.
- **Rate limit:** `SHARE_RATE_LIMITER` allows 120 requests a minute per IP address.
- **Audit:** turning a link on or off and creating a new one are in the workspace's audit log.

## Upgrades

**Upgrading to feature 008 (files):** create the attachments bucket once before deploying. The
Worker refuses to start without it:

```bash
cd apps/server
wrangler r2 bucket create ppm-attachments
```

Migration `0014` adds the file tables. Migration `0015` rebuilds the audit log to accept the
Settings → Deployment → Files actions, copying every row.

**Upgrading to feature 015 (backups):** create the backup queues and bucket once before deploying:

```bash
cd apps/server
wrangler queues create ppm-backups
wrangler queues create ppm-backups-dlq
wrangler r2 bucket create ppm-backups
```

Migrations `0012` and `0013` add the backup records. The first backup runs at the next 03:17 UTC.

**Upgrading to feature 012 (webhooks):** deploy the webhooks plugin once before deploying the
core, which binds it:

```bash
(cd plugins/webhooks && wrangler deploy)
```

Migration `0010` lets a plugin have several installations per workspace, adds the on/off state,
and rebuilds `plugin_delivery` and the audit log, copying every row. The plugin routes keyed by
plugin ID moved to `/api/workspaces/{id}/installations/{installationId}/…`.

**Upgrading to feature 011 (plugins):** create the plugin queues and deploy the sample plugin once
before deploying the core:

```bash
cd apps/server
wrangler queues create ppm-plugins
wrangler queues create ppm-plugins-dlq
(cd ../../plugins/sample && wrangler deploy)
```

Migration `0009` adds the plugin tables and rebuilds the audit log to accept plugin actions; no
plugin is installed anywhere until a workspace admin installs one.

**Upgrading to feature 006 (notifications):** create the queues once before deploying, or the
deploy fails:

```bash
cd apps/server
wrangler queues create ppm-events
wrangler queues create ppm-events-dlq
```

Migration `0005` marks all existing history as already delivered, so nobody is notified about
changes made before the upgrade, and makes creators and assignees of open tasks follow them.

**Upgrading to feature 010 (search):** migration `0008` builds the search index for existing tasks
and comments; nothing else to do. ‼️ `wrangler d1 export` doesn't export the index's FTS5 virtual
tables (`task_fts`, `comment_fts`). A database restored from an export has no search index until it
is rebuilt from `task` and `comment` (feature 015's restore does this).

**Upgrading to feature 009 (labels and workflows):** create the workflow queues once before
deploying:

```bash
cd apps/server
wrangler queues create ppm-workflow
wrangler queues create ppm-workflow-dlq
```

Migration `0007` keeps every project on its current columns; the Starter workflow becomes the
company default.

**Upgrading to feature 007 (email digests):** create the email queues once before deploying:

```bash
cd apps/server
wrangler queues create ppm-email
wrangler queues create ppm-email-dlq
```

Migration `0006` turns daily digests on for everyone, but nothing is sent until a deployment admin
sets up email (below). Each person's time zone is saved the next time they open the app; until
then their digest follows UTC.

Apply migrations before deploying the new Worker, every time:

```bash
cd apps/server
wrangler d1 migrations apply DB --remote
wrangler deploy
```

## Google and Microsoft sign-in

In the app, open **Settings → Deployment → Sign-in** as a deployment admin.

1. Create an OAuth client in the provider's console with this redirect URI:
   `https://<your-domain>/api/auth/callback/google` (or `.../callback/microsoft`).
2. Paste the client ID and secret. The secret is never shown again after saving.
3. Click **Test**. It signs in through the same redirect URI, so a passing test proves the URI is
   registered.
4. Click **Enable**. No redeploy is needed; every Worker instance picks it up within 30 seconds.

**Microsoft tenant ID.** Enter your company's Entra tenant ID. A Microsoft email counts as verified
only when the person signs in from that tenant, because anyone can put a company address on an
account in their own tenant. Accounts from other tenants and personal accounts can still accept
invitations, but they can't join automatically, be linked to an existing account automatically, or
pass "Require company email domains".

## Email digests

People get a daily or weekly email of their unread notifications at 08:00 in their time zone.
The app sends them through an HTTP email API; Cloudflare's own email isn't used.

1. Create an account with [Resend](https://resend.com) or [Postmark](https://postmarkapp.com) and
   verify the domain or address you'll send from. Unverified senders are refused.
2. In the app, open **Settings → Deployment → Email** as a deployment admin. Pick the provider, paste its API key
   (Resend: an API key with sending access; Postmark: the server's API token), enter the From name
   and address, and check the deployment's address. Links in emails start with it.
3. Click **Send test email**. It goes to your own address. If the provider refuses, the page
   shows its reason.
4. Click **Turn on**. Changing the provider, key or From address turns email off until a new test
   passes.

**Postmark message streams.** Digests go out on the `outbound` (transactional) stream unless you
name another. Postmark's broadcast streams add their own unsubscribe link and headers.

**Unsubscribe.** Every digest carries one-click unsubscribe headers (RFC 8058) and a link to a page
with one button. `/api/unsubscribe/*` accepts posts from mail providers' servers, so it is exempt
from the same-origin check; the signed link is the proof.

**Delivery log.** Settings → Deployment → Email lists every email sent in the last 30 days, with the provider's
reference or its reason for refusing. Temporary failures are retried up to 5 times over about an
hour.

## Files (feature 008)

People attach files to tasks and comments, and paste images into comments and descriptions.
Files are stored outside the database; D1 holds only their records (name, size, who added them,
where they're kept). Every download goes through the Worker after the access check, as a
download that can't run in the app's origin. There's no virus scanning: files are stored and
handed back unchanged.

### Built-in storage

By default files go to the `ATTACHMENTS` bucket, through the Worker:
- **Largest file:** 25 MB, at most 100 MB (the Workers request limit on the Free and Pro plans).
- **Storage per workspace:** 5 GB. Workspace Admins see their usage under a task's Files.

Deployment admins change both in **Settings → Deployment → Files** (sizes are decimal: 25 MB = 25,000,000
bytes).

### A connected bucket

A company that must keep files in its own storage connects an S3-compatible bucket (AWS S3,
Cloudflare R2's S3 API, Backblaze B2, Wasabi, MinIO, …) in **Settings → Deployment → Files**:

1. Create a bucket and an access key that can read, write and delete objects in it.
2. Allow uploads from the app's address in the bucket's CORS rules. Browsers upload straight to
   the bucket with a 15-minute permit, so the bucket must accept `PUT` with a `content-type`
   header from your app's origin. For AWS S3 (and most others):

   ```json
   [
     {
       "AllowedOrigins": ["https://ppm.example.com"],
       "AllowedMethods": ["PUT"],
       "AllowedHeaders": ["content-type"],
       "MaxAgeSeconds": 3000
     }
   ]
   ```

   Downloads never go to the bucket from the browser, so `GET` isn't needed.
3. In Settings → Deployment → Files choose "Connect a bucket", enter the endpoint (`https://…`, without the
   bucket), region, bucket, access key ID and secret access key, and choose **Test connection**.
   It writes, reads back and deletes a 16-byte file, then checks the CORS rule from the app's
   address, and names the step that failed. **Save** works only after a passing test; the
   server tests again before saving. The secret is encrypted with `SECRETS_KEY` and never shown
   again.

From then on new uploads go to the bucket, up to 5 GB each, with no per-workspace quota (the
bucket's owner pays for it). Files never move: earlier files keep downloading from where they
were stored. A replaced bucket stays listed, read-only, as "Previous location: N files" until
none of its files remain; retention then forgets it. If the bucket refuses the keys or can't be
reached, people see "Files can't be reached right now", and Settings → Deployment → Files shows the bucket's last
error.

Test the flow locally against Floci (`docker run -p 55000:4566 floci/floci`) with
`pnpm test:s3`; it's skipped when Floci isn't running.

### Dropbox links

People can also attach a link to a file in Dropbox. PPM keeps the link and a name only: it never
fetches the file, and Dropbox's sharing settings decide who can open it. Links are never sent to
plugins, webhooks or public pages.

## Retention

Notifications are kept for 30 days after their last update, read or not, and delivery log
entries for 30 days after they were written; the daily Cron Trigger deletes older ones. It also
deletes expired sign-in sessions and verification codes, and lockout counters older than a day.
Files: uploads that were never finished and comment-box drafts never posted go after a day, and a
removed file's content is deleted 35 days after its removal (matching the backups below), in
built-in storage and in a connected bucket alike. A store that can't be reached keeps its rows for
the next night.
Tasks, comments and their history (the `change_event` table, which is also the event outbox and
the activity feed) are never deleted; Settings → Deployment → Backups shows the database's size so its growth
stays visible.

## Backups

Two layers protect the data:

- **D1 Time Travel** restores the database in place to any point in the last 30 days:
  `wrangler d1 time-travel restore DB --timestamp <ISO time>`. Use it for "undo yesterday".
- **Daily backups to R2** (feature 015) keep older copies. At 03:17 UTC, after retention, the
  Worker writes the whole database as SQL to the `ppm-backups` bucket. It keeps the last 35
  daily backups and the first backup of each month for a year. Settings → Deployment → Backups lists them,
  shows the database size, starts one with "Back up now" and downloads one as a single
  `.sql.gz` file. A failed backup emails the deployment admins when email is set up, and every
  Admin page warns when no backup has completed for two days.

What a backup holds and leaves out:

- Every table's rows, written table by table over a few minutes, so it isn't an instant
  snapshot. Rows that lost their parent while it ran are dropped on restore.
- **Not** sign-in sessions, verification codes or lockout counters: a leaked backup can't sign
  anyone in, and everyone signs in again after a restore. Not the list of backups itself.
- Passwords as hashes, and plugin and email secrets encrypted with `SECRETS_KEY`. Restore with
  the same `SECRETS_KEY`, or those settings have to be entered again.
- Not avatars: they stay in the `ppm-avatars` bucket.
- Every file's record, not its content (feature 008). Built-in files stay in the
  `ppm-attachments` bucket, which Cloudflare stores redundantly; a removed file's content is kept
  35 days, so restoring a recent backup finds its files. A record whose content is gone shows
  "This file is no longer available." A connected bucket's contents are its owner's to back up.

Backups contain every workspace's data. Keep downloads as carefully as the database. To keep a
copy off Cloudflare, sync the bucket with any S3-compatible tool (R2 has an S3 API); do the same
with `ppm-attachments` for the files.

### Restore a backup

1. Download the backup from Settings → Deployment → Backups, then check it:
   `pnpm backup:verify ~/Downloads/ppm-backup-<date>-<id>.sql.gz`. It loads the file into a
   local SQLite database and prints each table's rows, then "Backup is valid." or the problems.
2. Create an empty database and load the file into it:

   ```bash
   cd apps/server
   wrangler d1 create ppm-restored
   gunzip -c ~/Downloads/ppm-backup-<date>-<id>.sql.gz > restore.sql
   wrangler d1 execute ppm-restored --remote --file restore.sql
   ```

3. Put the new database's `database_id` in `apps/server/wrangler.jsonc` (the `DB` binding),
   then deploy. The backup includes the list of applied migrations, so the deploy applies only
   newer ones.
4. Everyone signs in again.

### Restore drill

Restores are rehearsed automatically on every CI run (a backup of seeded data is wiped and
restored, and every table and search are compared). Once a quarter, also rehearse with real
data: restore the latest backup into a scratch database (`ppm-drill`) as above, compare a few
row counts with Settings → Deployment → Backups, then delete the scratch database
(`wrangler d1 delete ppm-drill`).
