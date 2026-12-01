# Research: Attachments and Rich Comments

Sources for the platform facts below are in [research-sources.md](research-sources.md), each marked
CONFIRMED or UNCONFIRMED.

## R1 Storage port and S3 signing

- **Decision:** a new `AttachmentStore` port in `apps/server/src/ports/storage.ts`. It has these
  methods:
  - `put(key, body, size, type)`;
  - `head(key)`, which returns the size or null;
  - `read(key, range?)`, which returns a stream;
  - `delete(key)`;
  - `presignPut(key, size, type, expiresIn)`, connected bucket only;
  - `probeCors(origin)`, connected bucket only.

  It has two adapters:
  - `r2AttachmentStore(env.ATTACHMENTS)`;
  - `s3AttachmentStore(config, fetch)`, which signs with `aws4fetch`'s `AwsClient` and uses
    path-style addresses (`{endpoint}/{bucket}/{key}`) for every provider.

  A small factory, `storeFor(location)`, picks the adapter from the attachment's `location_id`.
  Null means built-in.
- **Rationale:**
  - The constitution's port table names "R2 binding, or any S3-compatible API over `fetch`".
  - Cloudflare's own docs recommend `aws4fetch` in Workers.
  - Path-style addressing works on AWS, R2, B2, Wasabi and MinIO, so admins needn't know which
    style their provider wants.
  - The injected `fetch` lets the tests run the adapter against a fake S3.
- **Alternatives:**
  - `@aws-sdk/client-s3`: hundreds of KB, and it needs `nodejs_compat`.
  - Hand-written SigV4: about 100 lines of crypto we'd own. It is the fallback if the owner
    declines the package.
- **Caveat:** `aws4fetch`'s last release was 2024-08. SigV4 doesn't change, so its age matters
  little. Pin the exact version.

## R1b Testing the S3 adapter

- **Decision:** three layers.
  1. An in-process fake S3 on the injected `fetch` covers failures and edge cases in the normal
     test run: refused keys, missing objects, 500s, timeouts, CORS mismatches and size
     mismatches.
  2. A signing test reproduces AWS's published SigV4 presigned-URL example, with its fixed keys,
     date and expected signature.
  3. `pnpm test:s3` runs the whole direct-upload flow against Floci (owner, 2026-12-01):
     presign, PUT, the HEAD and ranged-GET completion check, the download and the delete. Floci
     is a local AWS emulator in Docker (`floci/floci`). The owner's container publishes port
     55000 (`-p 55000:4566`). The test reads `S3_TEST_ENDPOINT`, which defaults to
     `http://localhost:55000`, and is skipped with a message when Floci isn't reachable.
- **Rationale:**
  - The fake can't prove real S3 answers.
  - Floci doesn't check credentials or signatures. That is why layer 2 exists.
- **Checked 2026-12-01 against the owner's Floci:** bucket CORS works.
  - `PUT ?cors` is accepted.
  - A preflight from an allowed origin gets 200 with the matching `Access-Control-Allow-*`
    headers.
  - A preflight from another origin gets 403.

  So the CORS probe in "Test connection" is tested on Floci too.
- **Alternatives:** MinIO, which needs a heavier setup, and LocalStack, which now needs an
  account.

## R2 Built-in uploads through the Worker

- **Decision:**
  - `POST /api/workspaces/{id}/tasks/{ref}/attachments` takes the raw file as the body. The name
    comes in `?name=` and the comment in `?commentId=`. The route has its own `bodyLimit`, read
    from the deployment's per-file setting.
  - The setting is capped at `MAX_BUILTIN_FILE_BYTES = 100 MB`, the Workers request body limit
    on the Free and Pro plans.
  - Order of work:
    1. One context read: the task is live, the comment is the caller's and live, and the
       current usage and quota.
    2. Refuse early with `FILE_TOO_LARGE` or `STORAGE_QUOTA_EXCEEDED` from `content-length`.
    3. Stream the body to R2 under `att/{workspaceId}/{attachmentId}`. Sniff the first bytes as
       they pass.
    4. One `batch`:
       - a guarded insert (`… where usage.bytes + :size <= :quota` and the task is live);
       - the usage update;
       - `changeEventInsert('attachment.added')`;
       - a read-back.
    5. If the guarded insert wrote nothing, delete the object and answer with the reason.
- **Rationale:**
  - A raw body streams without buffering the whole file in 128 MB of memory, and needs no
    multipart parser.
  - The guarded insert closes the quota race between two uploads.
  - The orphan delete keeps storage equal to the records.
- **CSRF:** `hono/csrf` checks raw bodies typed `text/plain` or without a type. Other types need
  a CORS preflight from another origin, which the API never grants. Either way, a cross-site
  upload fails.
- **Alternatives:** multipart form upload, which buffers or needs a streaming parser; and
  presigned PUT to R2's S3 endpoint, which needs R2 API tokens on top of the binding.

## R3 Direct uploads to a connected bucket

- **Decision:**
  1. `POST …/attachments/uploads {name, size, type, commentId?}` checks the context and that
     `size ≤ 5 GB`. It inserts a `pending` attachment row and returns a presigned PUT URL that
     expires in 15 minutes. `Content-Type` is a signed header (`allHeaders`).
  2. The browser PUTs the file, with progress from `XMLHttpRequest.upload`.
  3. `POST …/attachments/{id}/complete` checks the stored object:
     - `head(key)`: it must exist, with exactly the declared size;
     - `read(key, 0–15)` sniffs the image type.

     Then one `batch` sets the row `ready`, writes the change event and reads back. On a size
     mismatch, the server deletes the object and the row and answers `UPLOAD_MISMATCH`.
  4. `pending` rows older than 24 hours are deleted by retention (R11), together with any object
     they left.
- **Rationale:** whether S3 enforces a signed `content-length` is UNCONFIRMED, so the server
  checks the size after the upload instead of trusting the signature. Files up to 5 GB can't pass
  through the Worker's 100 MB request limit.
- **Unverified until a real bucket:**
  - preflight from the browser, which depends on the bucket's CORS;
  - B2's and Wasabi's answers to `HEAD` and ranged `GET`.

## R4 Downloads

- **Decision:** `GET /api/workspaces/{id}/attachments/{attachmentId}/content` streams from the
  file's store after the access check. The headers:
  - `Content-Type`:
    - the sniffed image type for previews;
    - otherwise `application/octet-stream`, never what the uploader claimed.
  - `Content-Disposition`:
    - `inline` for the four sniffed image types;
    - `attachment` for everything else;
    - both with `filename*=UTF-8''…`.
  - `Content-Security-Policy: default-src 'none'; sandbox`
  - `X-Content-Type-Options: nosniff`
  - `Cache-Control: private, no-cache` with an `ETag` (the attachment ID), so a removed file stops
    loading on the next view, and repeat views are a cheap 304.
  - `Cross-Origin-Resource-Policy: same-origin`

  A file whose content is gone answers `ATTACHMENT_CONTENT_GONE` (410). A removed file answers
  `NOT_FOUND`.
- **Rationale:** the app has no site-wide CSP. These per-response headers stop an uploaded HTML,
  SVG or polyglot file from running in the app's origin, even if someone opens its address
  directly.
- **Unverified:** streaming a multi-GB object from S3 through the Worker. The docs say responses
  have no size limit and waiting doesn't count as CPU time.

## R5 Images in text

- **Decision:**
  - Pasting or dropping an image uploads it as an attachment of the task (description) or of
    the comment being written (composer), and inserts `![name](attachment:<id>)` at the cursor.
    A composer upload before the comment exists is held as a `draft` attachment (no
    `comment_id`). Posting the comment claims it in the same batch.
  - The markdown-it image rule renders `attachment:<id>` only if the ID is among the task's
    files, loaded with the task. Otherwise it shows "File removed". Every other image source is
    rendered as a plain link.
  - Unclaimed drafts older than 24 hours are purged like pending uploads.
- **Rationale:**
  - An `attachment:` address is independent of the workspace and the domain, so a moved
    deployment keeps working.
  - It is resolved only against files the reader can already see.
  - Remote images can't track readers.
- **Alternatives:** absolute `/api/…/content` URLs in the text. They break on domain moves, and a
  text could point at another workspace's file, even though the server refuses it.

## R6 Replies, reactions and resolved threads

- **Decision:**
  - `comment` gains `parent_id`, `resolved_at` and `resolved_by` by `ALTER TABLE ADD COLUMN`. A
    rebuild would drop 0008's `comment_fts` triggers.
  - A reply to a reply is stored with the top-level parent.
  - Timeline:
    - top-level paging is unchanged, and reply comment events are excluded from it;
    - one extra `batch` per page loads the replies of the page's comments (an `IN` of at most
      50) and all reactions of those comments and replies;
    - budget 4 → 5.
  - A reply's link highlights the reply and carries the parent's sequence as `through`, so the
    page that holds the parent is loaded.
  - Reactions go in a `comment_reaction` table, keyed by comment, user and emoji. They have no
    change event: they're not in the plugin catalog and they don't notify, so the outbox gains
    nothing from them. Live gets `COMMENT_REACTED`.
  - Resolve and reopen write the hidden change actions `comment.resolved` and
    `comment.reopened`. Like `comment.edited`, these aren't listed. A reply clears `resolved_*`
    in its batch.
- **Rationale:** the new columns are nullable, so `ALTER TABLE` adds them without touching
  existing rows or triggers. The parent's sequence fixes reply deep links (006 notifications,
  014 copy link).

## R7 Reply notifications

- **Decision:**
  - New direct reason `reply`.
  - `comment.created` changes gain `parentAuthorId`. `directAndFollows` gives the parent author
    `reply` unless they're the actor.
  - `notification_event` is rebuilt for the CHECK.
  - Email: `emailTypeFor('reply') = 'mention'`, and the profile label becomes "Mentions and
    replies". That avoids rebuilding `notification_email_setting`.
- **Rationale:** the spec wants a direct notice. Reusing the mention email choice keeps one
  setting for "someone spoke to me".

## R8 Task chips

- **Decision:**
  - `packages/shared/src/task-refs.ts` holds
    `TASK_REF_PATTERN = /\b[A-Z][A-Z0-9]{1,5}-[1-9]\d{0,6}\b/`, which follows
    `PROJECT_KEY_PATTERN`. It also parses this deployment's task links
    (`/workspace/{id}/t/{ref}`).
  - A markdown-it inline rule wraps references outside code as chip placeholders.
  - `GET /api/workspaces/{id}/task-refs?refs=ONB-7,ONB-9` takes at most 50 references and
    returns the visible live ones with number, title, status name and category, in one batch.
    The web app runs one query per text, cached by react-query.
- **Rationale:** one lookup per text keeps a long thread at a few requests. Unknown references
  stay text.

## R9 Plugin events and webhooks

- **Decision:**
  - `attachment.added` and `attachment.removed` become `fires`, fired by anyone, with data
    `{taskId, attachmentId, commentId}`. `commentId` is new and allowed, because the events never
    fired.
  - `comment.created` data gains `parentId`. This is an additive field, so the version is
    unchanged.
  - Event details gain `attachment: {id, kind, name, size, type}`, gated by `tasks:read`. There
    is no new scope, so existing installations aren't asked to approve again (GUIDE lifecycle
    step 5).
  - The webhooks payload gains the same block, with no URL, and the manifest subscribes to both
    events.
- **Rationale:** a file's name, size and type are as sensitive as task fields, so `tasks:read`
  is the right gate.

## R10 Change actions and activity

- **Decision:** new `CHANGE_ACTIONS`:
  - `attachment.added` and `attachment.removed`, with changes `{attachmentId, name, kind}`. The
    name is kept so the sentence survives the record's purge. They are listed in the timeline.
  - `comment.resolved` and `comment.reopened`, which are hidden.

  Followers aren't notified of files (no update reason).
- **Rationale:** the sentences are exhaustive by type, so the compiler finds every place that
  needs wording.

## R11 Retention

- **Decision:** `runRetention` gains `purgeAttachments`, in pages of 100:
  - `pending` and unclaimed `draft` rows older than 24 hours: delete the object, then the row;
  - removed rows older than 35 days: delete the object, then the row.

  If a store is unreachable, the row stays for the next night. Failures are counted in the log,
  and one bad bucket doesn't stop the run.
- **Rationale:** 35 days matches backup retention (015).

## R12 Storage settings and Admin → Files

- **Decision:**
  - `deployment_settings` gains:
    - `max_file_bytes` (25 MB by default, capped at 100 MB);
    - `workspace_quota_bytes` (5 GB by default);
    - `storage_location_id` (null means built-in).
  - `storage_location` rows hold the S3 connections. The secret is encrypted with the secrets
    port (`$ba$` check).
  - `POST /api/admin/storage/test` runs these steps and returns the first failing one:
    1. put a 16-byte object;
    2. read it back;
    3. delete it;
    4. `OPTIONS` with `Origin: <app origin>`, `Access-Control-Request-Method: PUT` and
       `Access-Control-Request-Headers: content-type`, which must return a matching
       `Access-Control-Allow-Origin`.
  - `PUT /api/admin/storage` saves only after re-running that test on the server. Saving a new
    bucket marks the old one `retired`. A retired location with no files left is deleted by
    retention.
  - Audit actions: `storage.location_changed` and `storage.limits_changed`.
- **Unverified:** the server-side OPTIONS probe against real providers. Preflight is
  unauthenticated, so it should work.

## R13 Dropbox links

- **Decision:**
  - `POST …/attachments/links {url, name?, commentId?}` accepts only `https` links on
    `www.dropbox.com` or `dropbox.com` with a path under `/s/`, `/scl/fi/`, `/scl/fo/` or
    `/sh/`.
  - The name is what the person typed, or else the decoded last path segment.
  - The `url` is stored. It is returned to signed-in readers, and never to events, webhooks or
    public pages.
  - No Dropbox picker (owner, 2026-12-01). No Dropbox code runs in the app, and there's no app
    key setting.
- **Rationale:**
  - Dropbox has no auth-free metadata endpoint, so PPM can't learn a pasted link's size.
  - Shared ("preview") links don't expire. Dropbox's sharing settings decide who can open them.
- **Alternatives:** Dropbox's Chooser, which gives the name and size. The owner declined it,
  because it runs Dropbox's script in the signed-in app.
- **Branding:** a neutral link icon and the text "Dropbox link". No Dropbox logo without approved
  artwork.

## R14 Live updates

- **Decision:** new `ProjectLiveMessage` kinds, each carrying `ref`:
  - `ATTACHMENT_ADDED`;
  - `ATTACHMENT_REMOVED`;
  - `COMMENT_REACTED`;
  - `THREAD_RESOLVED`.

  The web app already refreshes the task's queries for any message with a `ref`.

## R15 Public pages

- **Decision:** `redactImages` sits next to `redactMentions` in `packages/shared/src/sharing.ts`:
  - `![…](attachment:…)` becomes `Image`;
  - any other image becomes its alt text.

  It is applied server-side at the same call sites. Chips aren't resolved on public pages, so
  `ONB-7` stays text.

## R16 Images and GIF

- **Decision:** `sniffImageType` gains GIF (`GIF87a`/`GIF89a`). There are no thumbnails: the
  original is shown, scaled by CSS, with `loading="lazy"`.
- **Rationale:** resizing would need Cloudflare Images, a paid add-on. At the 25 MB default, the
  originals are fine for a task page.
