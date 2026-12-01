# Feature Specification: Attachments and Rich Comments

**Feature Branch**: `008-attachments-comments`

**Created**: 2026-12-01

**Status**: Implemented (2026-12-01)

**Input**: User description: "Attachments and rich comments (roadmap row 008; constitution XIII 'Talking inside tasks', III files in R2, XIV attachment.added). Attachments: Members and Admins attach files to a task and to comments (upload button, drag and drop, paste); files go to R2 through the Worker (never D1), with a size limit per file and a per-workspace quota; images show inline previews, other files show name, size and type with a download; downloads only for people who can see the task, never public links; deleting an attachment; archived tasks, projects and workspaces are read-only; attachment.added and attachment.removed go live in the plugin catalog and webhooks (metadata and in-app link only). Pasted images in comments and task descriptions upload and embed. Rich comments: replies one level deep, quote-reply, reactions (a small emoji set), resolvable threads, task references like PROJ-42 and task links rendered with the task's title and status. Replies notify following the existing rules. Public share pages never show attachments or comments. Backups cover attachment metadata; file contents per research. Out of scope: comment search, file versioning, virus scanning unless research says otherwise, editing images."

## Clarifications

### Decisions made by the owner

- **Owner in the loop** (2026-12-01): unlike 007–015, the owner answers the open questions for
  this feature. Claude still records its own smaller decisions here.
- **No E2E for now** (2026-11-30): verification is by unit and integration tests only.
- **Slack and Teams are parked** (2026-12-01), so nothing here posts to chat.
- **Storage location** (2026-12-01): the deployment admin chooses one place for the whole
  deployment where uploaded files go: the built-in storage (R2, the default) or a connected
  S3-compatible bucket (for example AWS S3, Backblaze B2, Wasabi or MinIO).
- **Limits** (2026-12-01):
  - Built-in storage: 25 MB per file and 5 GB per workspace. The deployment admin can change
    both.
  - A connected bucket: files up to 5 GB, uploaded straight from the browser to the bucket. PPM
    sets no workspace quota there, because the bucket's owner pays for it.
- **Dropbox** (2026-12-01): people attach links to Dropbox files. The file stays in Dropbox, and
  Dropbox's own sharing settings decide who can open it. PPM keeps no copy and counts no quota for
  it.
- **Reactions** (2026-12-01): a fixed set of six: 👍 👎 😄 🎉 ❤️ 👀.
- **Resolving threads** (2026-12-01): any Member or Admin can resolve and reopen a thread.
- **S3 signing** (2026-12-01): the `aws4fetch` package may be added.
- **Constitution** (2026-12-01): amendment 2.2.1 approved. Attachments may go to a connected
  S3-compatible bucket.
- **No Dropbox picker** (2026-12-01): people paste Dropbox links. No Dropbox code runs in the app.
- **S3 testing with Floci** (2026-12-01): the connected-bucket flow is also tested against Floci,
  a local AWS emulator that runs in Docker (`floci/floci`, published on port 55000). It isn't
  installed on the machine. Whether it also runs in CI is still open.

### Decisions made while specifying (2026-12-01)

**Attachments**

- **Where files hang.** A file is attached to a task or to one comment. Files on a task's
  comments are listed with the comment. The task's "Files" section lists the task's own files and,
  below, "In comments" with the rest, so one place shows everything about the task.
- **Who can add and remove.** Members and Admins add files to tasks and to their own comments,
  while the task is live. The person who added a file and workspace Admins can remove it. Viewers
  see and download files but don't add or remove them, as with comments (004).
- **How to add.** The "Attach files" button, dragging files onto the task or the comment box, or
  pasting. Several files at once are fine, each with its own progress and error.
- **Pasted and dropped images in text.** Pasting or dropping an image into a comment or a task
  description uploads it and puts the image in the text at the cursor, as
  `![name](attachment link)`. The image is also listed with the task's or comment's files.
- **Images in text are attachments only.** Markdown images that point outside the app are shown as
  a plain link, never loaded. This stops tracking pixels and keeps every image behind the same
  access check.
- **What shows inline.** PNG, JPEG, GIF and WebP images show a preview, checked by their content,
  not their name. Every other file, SVG and HTML included, shows as a row with its icon, name,
  size and type, and only downloads. Downloads never open as a web page inside the app.
- **Downloads follow the task.** Only people who can see the task can download its files, through
  the app's own address while signed in. There are no public or shareable file links, and links
  in webhooks open the task, not the file.
- **Removing a file** asks first ("{name} will be removed for everyone.") and takes it out at
  once everywhere. An image of it in a text shows "File removed". The task's activity records
  "Ana attached design.pdf" and "Ana removed design.pdf".
- **Deleting a comment** also removes the files on it.
- **Archived** tasks, projects and workspaces keep their files readable and downloadable, but
  nobody can add or remove any.
- **A removed file's content is kept for 35 days**, then deleted for good, in the built-in
  storage and in a connected bucket alike. That matches the 35 days of daily backups (015), so
  restoring a recent backup finds its files. Restoring an older backup can bring back a file
  record whose content is gone. It shows "This file is no longer available."
- **Backups (015)** hold the file records (name, size, who added it, where it's stored), not the
  contents.
  - Built-in storage keeps contents in their own bucket, which Cloudflare stores redundantly.
  - A connected bucket's contents are its owner's to back up.
  - The self-hosting guide says both, and how to copy a bucket for an off-site copy.
- **No virus scanning.** Files are stored and handed back unchanged, always as downloads. They are
  never run, or shown as pages. The UI doesn't claim files are safe.

**Storage location**

- **One current location per deployment.** In Admin → Files, the deployment admin sees which
  location is in use and how much it holds.
  - To connect a bucket, they enter its endpoint, region, bucket name and access keys. The
    secret key is encrypted, like the email settings (007).
  - "Test connection" writes, reads and deletes a small test file. It also checks that the bucket
    accepts uploads from the app's address (CORS), and says which step failed.
  - Only a bucket that passes the test can be saved.
- **Switching location doesn't move files.** Every file remembers where it is stored. New uploads
  go to the new location, and older files are still read from where they are. A replaced bucket
  connection is kept, read-only, until no file is stored there any more. The page lists it as
  "Previous location: {count} files".
- **Connected-bucket uploads go straight from the browser**, with a short-lived upload permit for
  one file the server has accepted. The upload isn't complete until the server has checked the
  stored file's size, and its type for previews. A file the browser never finishes leaves no
  record. It is cleaned up within a day.
- **Downloads always go through the app**, from either location, after the access check, so no
  bucket address or permit ever reaches the browser for a download.
- **Who sees what:** only deployment admins see or change the location settings. Workspace Admins
  see their workspace's usage of built-in storage against its quota.

**Dropbox links**

- **"Add Dropbox link"** sits next to "Attach files" for Members and Admins, on tasks and on their
  own comments.
  - They paste a Dropbox link. The name is filled in from the link's last part, and they can
    change it.
  - Only links on Dropbox's own addresses are accepted.
- **A Dropbox link shows as a file row** with a plain link icon, its name, the label "Dropbox
  link" and "Open link". PPM doesn't know its size. It uses no Dropbox logo: Dropbox's
  brand rules allow approved logos only. PPM never fetches the file. Whether a reader can open it
  depends on Dropbox's sharing settings, and the row says so: "Dropbox decides who can open this
  file."
- **Dropbox links follow the same rules as files** for who can add and remove them, for archived
  tasks, activity and events. They don't count toward any quota.

**Rich comments**

- **Replies one level deep.** "Reply" on a top-level comment opens a reply box under it. A reply
  to a reply goes to the same thread, under the same top-level comment. Replies show indented,
  oldest first. The timeline's order and paging (004) stay by top-level comment.
- **Quote-reply.** Selecting text in a comment shows "Quote"; it opens the reply box with the
  selection as a Markdown quote (`> …`). "Quote" in a comment's menu quotes the whole comment.
- **Reactions** come from the owner's six. Each reaction shows its count, and hovering over it or
  focusing it lists who reacted. Clicking your own reaction removes it. Members and Admins react; Viewers see reactions.
  Reactions don't notify anyone and don't appear in activity.
- **Resolving a thread** is open to any Member or Admin. "Resolve" on a top-level comment folds it and its replies into one line ("Ana
  resolved a thread by Bo · 3 replies"). "Show" unfolds it, and "Reopen" brings it back. A new
  reply reopens it. Resolving isn't notified; it shows in the thread itself.
- **Task references.** `ONB-12` in a comment or description, and a link to a task in this
  workspace, show as a chip with the task's number, title and status. A reference to a task the
  reader can't see, or that doesn't exist, stays plain text. Code blocks and inline code are left
  alone.
- **Deleted comments with replies** keep their "Comment deleted" placeholder at the head of the
  thread, so the replies still make sense.

**Notifications and integrations**

- **A reply notifies the author of the top-level comment directly** ("Bo replied to your
  comment", under ONB-12 in the inbox), as a mention does, unless they wrote the reply. Everyone else hears about a reply
  as about any comment: the people following the task get the usual update (006).
- **Plugins and webhooks.** `attachment.added` and `attachment.removed` stop being reserved. They
  carry IDs only, like every event. The webhook payload adds the file's name, size and type and the
  link to the task, never the content, a download link or the Dropbox link (constitution XIV).
  `comment.created` gains `parentId`
  (null for a top-level comment). Plugins read a file's name, size and type through the event's
  details with `tasks:read`, which they need for the task anyway. There is no new scope, so
  existing webhooks don't need their scopes approved again. No plugin can read a file's
  content.
- **Public share pages (014)** never show files. An attached image in a shared description shows
  as "Image" in plain text.
- **Live.** New files, removals, replies, reactions and resolved threads appear for others
  viewing the task within 5 seconds, through the project's live channel (004).

### Decisions made while building (2026-12-01)

- **Sizes use decimal units** (25 MB = 25,000,000 bytes), as the app shows them everywhere
  (`formatBytes`, feature 015). The built-in cap is 100,000,000 bytes, under the Workers request
  limit.
- **The file list carries the per-file limit** (`maxFileBytes`), so the app refuses a larger file
  before sending it (US1 scenario 4). Members don't need the deployment settings for that.
- **Read budgets count the session and access checks** every request pays, as the comment
  budgets do: listing files and downloading are 3, and looking up task references is 3.
- **The storage audit actions get their own migration** (`0015`, with the storage routes), so
  the audit coverage test holds at every phase.
- **The email choice "Mentions" becomes "Mentions and replies"**, since replies go with it. The
  in-app settings sentence from 006 stays as it was.
- **A comment's files come only from its author**: uploading to someone else's comment is
  `FORBIDDEN`, and a comment holds at most 20 files.
- **Comment-box uploads are drafts** (`?draft=true`). A draft is recorded in activity only when
  the posted comment claims it, so an abandoned paste leaves no "attached" line. Claiming is all
  or nothing: one draft that is gone, someone else's, on another task or older than 24 hours
  refuses the whole comment, and the text comes back into the box.
- **The comment box takes any file**, by paste, drop or its own "Attach files" button. Images go
  into the text; other files are listed under the box and become the comment's files.
- **A pasted image goes in at the cursor; a dropped one at the end of the text**, on its own
  line, because a drop says nothing about the cursor.
- **Public pages show other images as their alt text**, and an attached image as "Image".
- **A mentioned thread author is told once**, as a mention, not also as a reply.
- **Replies aren't shown ahead of the server**, unlike top-level comments: the thread reloads with
  the reply a moment later, in its place among the replies.
- **Replying to a deleted thread is refused** (`NOT_FOUND`): its placeholder keeps its replies but
  takes no new ones.
- **Archived tasks don't get chips.** Task references resolve to live tasks only, so a reference to
  an archived task, or to one in an archived project, stays plain text.
- **A link to a task the reader can't see stays the link as written**; a link to another
  workspace's task is never a chip.
- **Drafts work with a connected bucket too**: the comment box completes its direct uploads with
  `?draft=true`, and the comment claims them as with built-in storage.
- **"Test connection" probes CORS from the app's own address** (the request's origin), since that's
  where browsers upload from. The deployment has no separate app address setting.
- **A bucket's last error keeps its kind** (`auth: …` or `unavailable: …`), so Admin -> Files can
  say "The bucket refused the saved keys." apart from an outage.
- **Changing the location re-enters the secret**: saved keys are never shown, so a bucket is tested
  and saved with the secret typed again. The limits save on their own.
- **Plugins don't see where a Dropbox link points** (T024's open question): a plugin token reading
  a task's files gets `url: null`, as FR-030 keeps the address out of events and payloads.
- **Reactions are listed in the order they were first chosen**, and each one's people by ID, so
  the order doesn't depend on the database. Viewers see who reacted by hovering or focusing.
- **A resolved thread unfolds with "Show" and folds again with "Hide"**; "Reopen" is on the folded
  line and in the comment's menu. Resolving and reopening aren't shown ahead of the server.
- **A Dropbox link is named after its file only when the link names one** (`/scl/fi/{id}/{name}`,
  `/s/{id}/{name}`). Folder and other links are named "file" unless the person types a name, so
  no ID or key from the link reaches events or payloads (FR-030).
- **File events are scoped like the file**: without `tasks:read`, a plugin's event details have
  no `attachment` and the summary doesn't name the file.
- **"Add Dropbox link" is in the task's Files section.** The API also takes a link on the
  caller's own comment (`commentId`), but the comment box offers only "Attach files" for now:
  a link drafted before its comment exists would need draft links, which nothing else needs.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Attach files to a task (Priority: P1) 🎯 MVP

Ana adds the signed contract (PDF) and two screenshots to ONB-12 by dragging them onto the task.
Each shows progress, then appears in the task's Files: the screenshots as previews, the PDF as a
row with its size. Raj, a Viewer, opens the task and downloads the PDF. Ana later removes a
screenshot she added by mistake.

**Why this priority**: work comes with files. Without them people keep using email and chat.

**Independent Test**: upload files to a task through the API as a Member, list and download them
as a Viewer, check that someone outside the workspace gets `NOT_FOUND`, then remove one as its
uploader and check it's gone.

**Acceptance Scenarios**:

1. **Given** a live task, **When** a Member drags three files onto it, **Then** each uploads with
   its own progress and appears in "Files", newest first.
2. **Given** an uploaded PNG, **Then** it shows as a preview. **Given** a PDF or an SVG, **Then** it
   shows as a row with name, size and type, and only downloads.
3. **Given** a Viewer, **Then** they can open previews and download files, but see no "Attach
   files" or "Remove".
4. **Given** a file over the size limit, **Then** it's refused before uploading with "{name} is
   too large. Files can be up to {limit}." Other files in the same drop still upload.
5. **Given** the workspace's quota would be passed, **Then** the upload is refused with "This
   workspace has used its {quota} of file storage. Remove files or ask your deployment admin for
   more."
6. **Given** the uploader or an Admin removes a file and confirms, **Then** it's gone for everyone
   within 5 seconds, and activity says "{actor} removed {name}".
7. **Given** an archived task, project or workspace, **Then** files stay downloadable and nobody
   can add or remove any (`TASK_ARCHIVED`, `PROJECT_ARCHIVED`, `WORKSPACE_ARCHIVED`).
8. **Given** a file's download address, **When** someone signed out or outside the workspace
   opens it, **Then** they get the sign-in page or `NOT_FOUND`, never the file.

---

### User Story 2 - Images in comments and descriptions (Priority: P1)

Bo pastes a screenshot into a comment and writes "the button is cut off here". The image appears
in the comment where he pasted it. In the task description, Ana drops a diagram between two
paragraphs.

**Why this priority**: "look at this" with a screenshot is the most common file in a task
discussion.

**Independent Test**: paste an image into the comment box and the description editor, post, and
check the image renders in place for another member and is listed with the files.

**Acceptance Scenarios**:

1. **Given** the comment box, **When** a Member pastes an image, **Then** it uploads, and
   `![image.png](…)` is put at the cursor. Posting is disabled until uploads finish.
2. **Given** the posted comment, **Then** the image shows in place, and the file is listed with
   the comment.
3. **Given** the same in a task description, **Then** the image shows in the description and is
   listed in the task's Files.
4. **Given** a Markdown image that points outside the app, **Then** it shows as a link and isn't
   loaded.
5. **Given** an embedded image whose file was removed, **Then** the text shows "File removed" in
   its place.
6. **Given** a comment with files is deleted, **Then** its files are removed too.

---

### User Story 3 - Reply to a comment (Priority: P2)

Raj asks a question in a long task. Ana selects one sentence of it, chooses "Quote", and answers
in a reply under it. Raj is told directly that Ana replied.

**Why this priority**: flat threads mix several conversations. Replies keep each answer next to
its question.

**Independent Test**: reply to a top-level comment and to a reply through the API, list the
timeline, and check both replies sit under the top-level comment, oldest first, and that the
top-level author has a direct notification.

**Acceptance Scenarios**:

1. **Given** a top-level comment, **When** a Member chooses "Reply" and posts, **Then** the reply
   shows indented under it.
2. **Given** a reply, **When** someone replies to it, **Then** the new reply goes under the same
   top-level comment.
3. **Given** a selection in a comment, **When** the reader chooses "Quote", **Then** the reply box
   opens with the selection quoted.
4. **Given** a reply by someone else, **Then** the top-level comment's author gets "{actor}
   replied to your comment", grouped under the task in the inbox, even if they unfollowed it.
5. **Given** a top-level comment with replies is deleted, **Then** its place shows "Comment
   deleted" and the replies stay under it.

---

### User Story 4 - Task references show what they point to (Priority: P2)

In a comment Bo writes "blocked by ONB-7". Readers see ONB-7 as a chip with its title "Set up SSO"
and its status "In progress", and can open it.

**Why this priority**: a bare number makes everyone open another task to know what it is.

**Independent Test**: render a comment and a description mentioning a visible task, a task in
another workspace, a missing number and a number in inline code, and check only the first becomes
a chip.

**Acceptance Scenarios**:

1. **Given** `ONB-7` or a link to ONB-7 in a comment or description, **Then** it shows the
   number, title and status, and opens the task.
2. **Given** a number the reader can't see or that doesn't exist, **Then** it stays plain text.
3. **Given** the referenced task changes status, **Then** the chip shows the new status on the
   next load.

---

### User Story 5 - Reactions (Priority: P3)

Instead of writing "thanks!", Ana reacts 👍 to Bo's comment.

**Why this priority**: small acknowledgements keep threads short.

**Independent Test**: add and remove reactions through the API and check counts and the list of
people.

**Acceptance Scenarios**:

1. **Given** a comment, **When** a Member chooses a reaction, **Then** it shows with a count of 1,
   and the same person choosing it again removes it.
2. **Given** a reaction, **When** someone hovers or focuses it, **Then** it lists who reacted.
3. **Given** a reaction, **Then** nobody is notified and activity doesn't change.

---

### User Story 6 - Resolve a thread (Priority: P3)

The question about the button is settled. Ana chooses "Resolve" and the thread folds into one
line, so the task page shows what's still open.

**Why this priority**: long tasks collect finished discussions.

**Independent Test**: resolve and reopen a thread through the API, check the timeline marks it,
then reply to it and check it reopens.

**Acceptance Scenarios**:

1. **Given** a top-level comment, **When** a Member chooses "Resolve", **Then** it and its
   replies fold into "{actor} resolved a thread by {author} · {count} replies".
2. **Given** a resolved thread, **When** someone chooses "Show", **Then** it unfolds; "Reopen"
   brings it back.
3. **Given** a resolved thread gets a reply, **Then** it reopens.

---

### User Story 7 - Integrations hear about files (Priority: P3)

A webhook subscribed to "File attached" posts to the team's receiver whenever a file is added,
with its name, size and a link to the task.

**Why this priority**: the constitution's webhook triggers include it, and it was reserved until
files existed.

**Independent Test**: install a plugin subscribed to `attachment.added`, upload a file, and check
the delivery carries only IDs and the webhook payload adds name, size, type and the task link.

**Acceptance Scenarios**:

1. **Given** a plugin subscribed to `attachment.added`, **When** a file is attached, **Then** it
   receives one event with the task and file IDs.
2. **Given** a webhook subscribed to "File attached", **Then** its payload carries the file's
   name, size and type and the task's link, never the content or a download address.
3. **Given** a file is removed, **Then** `attachment.removed` is sent.

---

### User Story 8 - Keep files in the company's own bucket (Priority: P2)

Lena, the deployment admin, must keep files in the company's S3 bucket. In Admin → Files she
chooses "Connect a bucket", enters the endpoint, region, bucket and keys, and runs "Test
connection". It passes, she saves, and from then on new uploads go to that bucket. Files uploaded
before stay readable where they were. A designer uploads a 2 GB video, which the built-in storage
would refuse.

**Why this priority**: some companies may only keep files in storage they control.

**Independent Test**: point the setting at a local S3-compatible test double. Save it, upload
through the direct-upload flow, download through the app, and check that a file uploaded before
the switch still downloads. Check that a failing test refuses to save.

**Acceptance Scenarios**:

1. **Given** a new deployment, **Then** Admin → Files shows "Built-in storage" as the location.
2. **Given** bucket details, **When** the deployment admin chooses "Test connection", **Then** it
   reports "Connection works." or which step failed: "Couldn't write a test file", "Couldn't read
   it back", "Couldn't delete it", or "The bucket doesn't accept uploads from {origin}. Set up CORS
   as the guide shows."
3. **Given** the test hasn't passed, **Then** "Save" stays disabled.
4. **Given** the bucket is saved, **Then** new uploads go to it, up to 5 GB each, with no workspace
   quota, and earlier files still download.
5. **Given** a direct upload the browser abandons, **Then** no file appears, and the stored
   leftovers are removed within a day.
6. **Given** anyone but a deployment admin, **Then** they can't see or change the location
   settings (`FORBIDDEN`).
7. **Given** the location is switched back to built-in storage, **Then** the bucket is listed as
   "Previous location: {count} files", stays read-only, and disappears once none of its files
   remain.

---

### User Story 9 - Attach a Dropbox link (Priority: P2)

The brand guidelines live in Dropbox. Ana chooses "Add Dropbox link" on ONB-12 and pastes the
link. It appears among the task's files as a Dropbox link. Bo opens it in Dropbox.

**Why this priority**: teams already keep big or shared files in Dropbox, and copying them into
PPM would split the truth.

**Independent Test**: add a Dropbox link through the API, list it with the files, check that a
link to another host is refused, and check that webhook payloads leave the link out.

**Acceptance Scenarios**:

1. **Given** a live task, **When** a Member pastes a Dropbox link, **Then** it shows as a row with
   a link icon, the file's name, "Dropbox link" and "Open link".
2. **Given** a link that isn't on Dropbox's addresses, **Then** it's refused with "That isn't a
   Dropbox link."
3. **Given** a pasted link, **Then** the name field shows the link's file name, and the Member
   can change it before adding.
4. **Given** a Dropbox link, **Then** removing it, archived tasks, activity and events behave as
   for files, and no quota is used.

---

### Edge Cases

- **The connected bucket is unreachable** when someone downloads or uploads: "Files can't be
  reached right now. Try again in a few minutes." Deployment admins see the bucket's error in
  Admin → Files.
- **The bucket's keys are revoked**: the same error, and Admin → Files shows "The bucket refused
  the saved keys."
- **A direct upload larger than the browser announced**: it's refused when completed, and the
  stored object is deleted.

- **Upload fails halfway** (network): the file shows "Upload failed" with "Try again"; nothing is
  stored, and the quota isn't used.
- **The task is archived while uploading**: the upload is refused with `TASK_ARCHIVED`.
- **A file with no name or a very long name**: names longer than 255 characters are cut to 255,
  keeping the extension; an empty name becomes "file".
- **Same file twice**: both are kept as separate files.
- **A file named `invoice.pdf` that is really an HTML page**: it is shown and downloaded as a
  file, never opened as a page.
- **An image that claims to be PNG but isn't**: no preview, shown as a row.
- **Closing the task while uploads run**: unfinished uploads stop, and nothing is attached.
- **Removing a file that is quoted in a reply's text**: the reply shows "File removed".
- **Reactions on a deleted comment** are deleted with it, so the placeholder shows none.
- **Reply to a comment on an archived task**: refused, as every comment is.
- **A thread resolved by someone who later leaves the workspace**: the line keeps their name.
- **Task reference to itself** (`ONB-12` inside ONB-12): shows as a chip like any other.

## Requirements *(mandatory)*

### Functional Requirements

**Attachments**

- **FR-001**: Members and Admins MUST be able to attach files to a live task and to their own
  comments: by button, drag and drop, and paste.
- **FR-002**: Files MUST be stored outside the database, and their content MUST never appear in
  any API answer except the download itself.
- **FR-003**: In built-in storage, a file MUST be refused above the per-file limit (25 MB by
  default), and an upload MUST be refused when it would pass the workspace's quota (5 GB by
  default). The deployment admin MUST be able to change both. In a connected bucket, files MUST be
  accepted up to 5 GB, and no workspace quota applies.
- **FR-004**: PNG, JPEG, GIF and WebP files, recognised by their content, MUST show a preview.
  Every other file MUST show its name, size and type and only download.
- **FR-005**: Downloads MUST be allowed only to signed-in people who can see the task, and MUST
  always be sent as downloads that the browser can't run or show as a page.
- **FR-006**: The person who added a file and workspace Admins MUST be able to remove it, after a
  confirmation. Removal MUST take effect at once for everyone.
- **FR-007**: Deleting a comment MUST remove its files.
- **FR-008**: Archived tasks, projects and workspaces MUST keep files downloadable and MUST refuse
  adding and removing them.
- **FR-009**: Adding and removing a file MUST each be recorded as a change on the task, shown in
  activity as a sentence.
- **FR-010**: A removed file's content MUST be deleted for good 35 days after removal.
- **FR-011**: Pasting or dropping an image into a comment or description MUST upload it and put a
  Markdown image of it at the cursor. Posting or saving MUST wait for uploads to finish.
- **FR-012**: Markdown images MUST render only when they point at a live file of the same task:
  the task's own files or its comments' files. Other images MUST show as links and not load.

**Rich comments**

- **FR-013**: Members and Admins MUST be able to reply to a comment. Replies MUST be one level
  deep: a reply to a reply joins the same top-level comment.
- **FR-014**: "Quote" MUST open a reply with the selection, or the whole comment, as a Markdown
  quote.
- **FR-015**: Members and Admins MUST be able to add and remove their own reactions from the set
  in Clarifications. Each reaction MUST show its count and who reacted.
- **FR-016**: A top-level comment's thread MUST be resolvable and reopenable by the people in
  Clarifications. A resolved thread MUST fold, and a new reply MUST reopen it.
- **FR-017**: Task numbers and task links in comments and descriptions MUST show the task's
  number, title and status when the reader can see the task, and stay plain text otherwise. Code
  MUST be left alone.
- **FR-018**: A deleted comment with replies MUST keep its placeholder at the head of its thread.

**Notifications and integrations**

- **FR-019**: A reply MUST notify the top-level comment's author directly, unless they wrote it.
  Followers MUST be notified of replies as of any comment.
- **FR-020**: `attachment.added` and `attachment.removed` MUST be delivered to subscribed plugins
  and webhooks, IDs only in the event, and name, size, type and task link in the webhook payload.
- **FR-021**: `comment.created` MUST carry `parentId`.
- **FR-022**: Public share pages MUST never show or link files.
- **FR-023**: New files, removals, replies, reactions and resolved threads MUST reach others
  viewing the task within 5 seconds.
- **FR-024**: Backups MUST include every file record. Restoring one whose content is gone MUST
  show "This file is no longer available." instead of failing.

**Storage location**

- **FR-025**: Deployment admins, and only they, MUST be able to choose built-in storage or a
  connected S3-compatible bucket as the deployment's location for new uploads. A bucket MUST pass
  "Test connection" (write, read, delete and CORS) before it can be saved. Its secret key MUST be
  stored encrypted and never shown again.
- **FR-026**: Every file MUST be read from the location it was stored in. A replaced bucket
  connection MUST stay usable for reading and removal until it holds no files.
- **FR-027**: Uploads to a connected bucket MUST go straight from the browser, with a permit for
  one accepted file that expires within 15 minutes. The file MUST NOT appear until the server has
  checked its stored size and type. Abandoned uploads MUST be cleaned up within a day.
- **FR-028**: Downloads MUST always go through the app, after the access check, from either
  location.

**Dropbox links**

- **FR-029**: Members and Admins MUST be able to attach a link to a Dropbox file on a task or on
  their own comment, by pasting it. Links outside Dropbox's addresses MUST be refused. No Dropbox
  code MUST run in the app.
- **FR-030**: PPM MUST NOT fetch, copy or preview a Dropbox file. The link MUST NOT appear in
  events, webhook payloads or public pages.

### Key Entities

- **Attachment**: a file on a task or on one comment: name, type, size, who added it and when,
  where its content is kept, and when it was removed.
- **Reply**: a comment with a top-level comment as its parent.
- **Reaction**: a person, a comment and one emoji from the set.
- **Thread state**: whether a top-level comment's thread is resolved, by whom and when.
- **Workspace file usage**: the bytes the workspace's live files take in built-in storage,
  compared with its quota.
- **Storage location**: built-in storage or a connected bucket: endpoint, region, bucket, access
  key ID, encrypted secret key, whether it's the current location, and when it was tested.
- **Dropbox link**: an attachment that holds a Dropbox address and a name, and no content.

## Performance and Query Budget *(constitution Principle X)*

Defined size: 003's project sizes (10,000 tasks a project), with up to 200 files and 500 comments
on one task.

- A file of the largest allowed size uploads and appears for others within the time the network
  takes plus 2 seconds.
- Opening a task shows its files and the first page of its timeline, with replies and reactions,
  within 1 second.
- Database queries per request, counting the session and access checks every request pays:

| Request | Budget |
|---|---|
| Upload a file | 5 |
| Download a file | 3 |
| List a task's files | 3 |
| Remove a file | 5 |
| Timeline page with replies, reactions and thread states | 5 |
| Add or remove a reaction | 3 |
| Resolve or reopen a thread | 3 |
| Look up task references (one batch per text) | 3 |
| Start a direct upload (connected bucket) | 4 |
| Complete a direct upload | 5 |
| Add a Dropbox link | 4 |
| Read or save the storage location (deployment admins) | 3 |

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| Section | Everyone who sees the task | Task page | "Files", "In comments" |
| Add | Members, Admins | Button | "Attach files" |
| Drop | Members, Admins | Drop zone | "Drop files to attach them" |
| Uploading | The uploader | File row | "Uploading {name}…" |
| Upload failed | The uploader | File row | "Upload failed", "Try again" |
| Too large | The uploader | File row | "{name} is too large. Files can be up to {limit}." |
| Quota | The uploader | File row | "This workspace has used its {quota} of file storage. Remove files or ask your deployment admin for more." |
| Remove | Uploader, Admins | Menu | "Remove" |
| Remove (confirm) | Uploader, Admins | Confirmation | "{name} will be removed for everyone." |
| Removed image | Readers | In the text | "File removed" |
| Content gone | Readers | File row | "This file is no longer available." |
| Download | Everyone who sees the task | File row | "Download" |
| Empty | Everyone who sees the task | Files section | "No files yet." |
| Activity | Everyone who sees the task | Timeline | "{actor} attached {name}", "{actor} removed {name}" |
| Reply | Members, Admins | Comment action | "Reply" |
| Quote | Members, Admins | Selection and menu | "Quote" |
| Replied | Top-level comment's author | Inbox, email per settings (with mentions) | "{actor} replied to your comment" |
| Resolve | Members, Admins | Comment action | "Resolve", "Reopen" |
| Resolved | Everyone who sees the task | Folded thread | "{actor} resolved a thread by {author}", "Show" |
| Reactions | Everyone who sees the task | Reaction button tooltip | "{names} reacted with {emoji}" |
| Add reaction | Members, Admins | Button | "Add reaction" |
| Public description image | Link holders | Public page | "Image" |
| Settings | Deployment admins | Admin → Files | "Largest file", "Storage per workspace" |
| Usage | Workspace Admins | Files section | "{used} of {quota} used" |
| Location | Deployment admins | Admin → Files | "Built-in storage", "Connect a bucket", "Endpoint", "Region", "Bucket", "Access key ID", "Secret access key" |
| Test | Deployment admins | Admin → Files | "Test connection", "Connection works." |
| Test failed | Deployment admins | Admin → Files | "Couldn't write a test file", "Couldn't read it back", "Couldn't delete it", "The bucket doesn't accept uploads from {origin}. Set up CORS as the guide shows." |
| Keys refused | Deployment admins | Admin → Files | "The bucket refused the saved keys." |
| Old bucket | Deployment admins | Admin → Files | "Previous location: {count} files" |
| Storage down | Everyone using files | File row | "Files can't be reached right now. Try again in a few minutes." |
| Dropbox | Members, Admins | Button and form | "Add Dropbox link", "Dropbox link", "Name" |
| Not Dropbox | Members, Admins | Form | "That isn't a Dropbox link." |
| Dropbox row | Everyone who sees the task | File row | "Dropbox link", "Open link", "Dropbox decides who can open this file." |

All other wording follows `GLOSSARY.md`. New terms: Attachment (shown as "file"), Reply, Reaction,
Resolved thread.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A member attaches a file or a screenshot to a task in one action (drag, drop or
  paste), and others see it within 5 seconds.
- **SC-002**: No file is ever downloadable by someone outside the task's workspace, signed out,
  or through a public link (automated isolation tests).
- **SC-003**: No uploaded file is ever shown by the browser as a page or runs as a script in the
  app (automated header and type tests).
- **SC-004**: In a task with 50 comments, a reader can tell which discussions are still open
  without scrolling past resolved ones.
- **SC-005**: A reply's top-level author is told directly, every time, unless they wrote it.

## Assumptions

- **Builds on** 004's comments and timeline, 005's task page and drawer, 006's notifications and
  follows, 011–012's plugin catalog and webhooks, 014's public pages, and 015's backups.
- **No project-level restrictions exist yet**, so "can see the task" means "belongs to the
  workspace".
- **Uploads to built-in storage go through the Worker**, and uploads to a connected bucket go
  directly to it (constitution platform constraints). The 25 MB default stays well under the
  Worker's 100 MB request limit on the Free and Pro plans.
- **Constitution II** says attachments go to R2. Constitution I already allows "any
  S3-compatible API" behind the storage port. Amendment 2.2.1 (approved) names connected buckets
  for attachments.
- **The app has no content security policy yet.** Adding one is a separate hardening item.
- **Comment search, file versions, image editing and virus scanning** are out of scope.
- **MCP (013)** isn't built, so files and replies aren't reachable through MCP yet.
