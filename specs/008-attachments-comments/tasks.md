---
description: "Task list for feature 008: attachments and rich comments"
---

# Tasks: Attachments and Rich Comments

**Input**: plan.md, spec.md, research.md (R1–R16), data-model.md, contracts/http-api.md,
quickstart.md.

**Tests:** required (constitution XI), unit and integration only (owner, 2026-11-30).
- Every endpoint gets an `expectBudget` test with literal paths and a warm-up call.
- New routes go into the scope map (`plugins/scopes.ts`), the isolation matrix and the living
  contract.
- New audit actions go into the completeness test.
- Spec Communication wording goes into the catalogues, so `pnpm i18n:check` passes.

**Order:** stories run in priority order (P1, then P2, then P3). US8 needs `aws4fetch`, which the
owner approved on 2026-12-01.

## Phase 1: Setup

- [x] T001 [P] Add the `ATTACHMENTS` R2 bucket (`ppm-attachments`) to
  `apps/server/wrangler.jsonc`, regenerate `worker-configuration.d.ts`, and add the bucket to the
  bucket list in `.github/workflows/deploy.yml`. Add `ATTACHMENTS` to the startup binding check
  in `apps/server/src/env.ts` (constitution: fail fast when a required binding is missing), with
  a test. The same gap for `AVATARS` and `BACKUPS` is older; it is reported, not fixed here. Add
  `aws4fetch` at an exact version to
  `apps/server/package.json`.
- [x] T002 [P] Glossary entries in `GLOSSARY.md`:
  - Attachment ("file" in the UI)
  - Dropbox link
  - Reply
  - Reaction
  - Resolved thread
  - Storage location

  Add "Attachments and rich comments (feature 008)" to
  `specs/001-setup-signin-workspaces/contracts/http-api.md`, copied from `contracts/http-api.md`.

## Phase 2: Foundational

- [x] T003 Migration `apps/server/migrations/0014_attachments.sql`:
  - new tables:
    - `attachment`, with its checks and indexes (data-model.md `attachment.kind`,
      `attachment.status`, `attachment.name`, `attachment.size`, `attachment.object_key`,
      `attachment.url`, `attachment.preview_type` (the four image types or null),
      `attachment.removed_at`/`removed_by`);
    - `workspace_file_usage` (`workspace_file_usage.bytes` ≥ 0);
    - `storage_location` (`storage_location.secret_key_enc` `like '$ba$%'`,
      `storage_location.last_error`/`last_error_at`);
    - `comment_reaction` (`comment_reaction.emoji` in `REACTIONS`, primary key);
  - `ALTER TABLE` columns:
    - `deployment_settings.max_file_bytes` (CHECK 1–104,857,600);
    - `deployment_settings.workspace_quota_bytes`;
    - `deployment_settings.storage_location_id`;
    - `comment.parent_id`, `comment.resolved_at`, `comment.resolved_by`;
  - rebuilds:
    - `notification_event` (`reason` adds `reply`).

  The audit-log rebuild for the storage actions is migration `0015_storage_audit.sql` in T022, so
  the audit coverage test holds at every phase.

  Then:
  - the codegen overrides and `pnpm db:types`;
  - the migration test `apps/server/test/repositories/migration-0014.test.ts`. It checks that
    0008's comment search triggers still fire after the `ALTER TABLE`, and covers the checks;
  - the earlier migration tests' table lists.
- [x] T004 [P] Shared constants and schemas in `packages/shared/src/attachments.ts` (data-model.md
  "Shared constants"):
  - `REACTIONS`, the limits, `PREVIEW_TYPES`, `DROPBOX_HOSTS`;
  - `isDropboxLink` (R13), `attachmentMarkdown(name, id)` and `ATTACHMENT_IMAGE_PATTERN`.

  Shared errors:
  - `FILE_TOO_LARGE` (413)
  - `STORAGE_QUOTA_EXCEEDED` (409)
  - `UPLOAD_MISMATCH` (409)
  - `UPLOAD_MISSING` (409)
  - `ATTACHMENT_CONTENT_GONE` (410)
  - `STORAGE_UNAVAILABLE` (503)
  - `STORAGE_TEST_FAILED` (422)
  - `NOT_A_DROPBOX_LINK` (422)

  Unit tests in `packages/shared/test/attachments.test.ts`.
- [x] T005 [P] `packages/shared/src/task-refs.ts` (R8): `TASK_REF_PATTERN`, `findTaskRefs(text)`
  (skips code), and `taskRefFromLink(url, origin)`. Tests in `packages/shared/test/task-refs.test.ts`.
- [x] T006 [P] The `AttachmentStore` port and the R2 adapter in `apps/server/src/ports/storage.ts`
  (R1):
  - put a stream with a length;
  - head;
  - ranged read;
  - delete.

  `storeFor(location)` goes in `apps/server/src/attachments/stores.ts`. Add GIF to
  `apps/server/src/lib/image-type.ts` (R16), and `lib/content-disposition.ts` (R4), each with
  unit tests.
- [x] T007 [P] Change actions (R10):
  - `attachment.added`, `attachment.removed`, `comment.resolved` and `comment.reopened` in
    `packages/shared/src/projects.ts`;
  - their sentences in `packages/shared/src/sentences.ts` and `apps/web/src/i18n/en.json`;
  - `LISTED` in `apps/server/src/repositories/timeline.ts`, which lists the attachment actions
    and hides the comment ones.

  Then the `reply` reason (R7):
  - `NOTIFICATION_REASONS` and `DIRECT_REASONS`;
  - `emailTypeFor`/`reasonsFor` (`reply` → `mention`);
  - the wording "{actor} replied to your comment";
  - the profile label "Mentions and replies".
- [x] T008 [P] Live message kinds `ATTACHMENT_ADDED`, `ATTACHMENT_REMOVED`, `COMMENT_REACTED` and
  `THREAD_RESOLVED` in `packages/shared/src/live.ts` (R14).

## Phase 3: US1 Attach files to a task (P1) 🎯 MVP

- [x] T009 [US1] `apps/server/src/repositories/attachments.ts`:
  - the upload context read (task live, comment owned and live, usage, quota, current location);
  - the guarded insert batch: the quota condition (`workspace_file_usage.bytes`), the usage
    update, `changeEventInsert('attachment.added')` with `{attachmentId, name, kind}`, and the
    read-back;
  - list the task's files with the comment IDs;
  - load one file for download;
  - remove: `attachment.removed_at`/`removed_by`, the usage release and the change event;
  - the retention candidates.
- [x] T010 [US1] Routes in `apps/server/src/routes/attachments.ts`:
  - `POST …/tasks/{ref}/attachments`: raw body, a per-route `bodyLimit` from
    `deployment_settings.max_file_bytes`, streaming put, sniffing while streaming (only the
    sniffed type goes into data-model.md `attachment.preview_type`, never the client's), the
    name cut to 255 characters keeping the extension (`attachment.name`), the object deleted
    when the insert loses (R2);
  - `GET …/tasks/{ref}/attachments`;
  - `GET …/attachments/{id}/content`: the R4 headers, ETag/304, 410 when the content is gone,
    503 when the store fails;
  - `DELETE …/attachments/{id}`: the uploader or an Admin.

  Each sends live messages. Register them in `apps/server/src/index.ts`, the scope map
  (`tasks:read` reads only) and the isolation matrix. Tests in
  `apps/server/test/routes/attachments.test.ts` cover:
  - roles: a Viewer reads, and someone outside gets `NOT_FOUND`;
  - archives;
  - the size limit and the quota;
  - the quota race: two concurrent uploads at the edge, with the object of the loser deleted;
  - the download headers for HTML, SVG, PNG and a polyglot;
  - removal;
  - budgets.
- [x] T011 [US1] Retention (R11): `purgeAttachments` in `apps/server/src/jobs/retention.ts`
  removes:
  - `pending` and unclaimed `draft` rows after 24 h;
  - removed rows after 35 days, deleting the object and then the row.

  It works in pages, and an unreachable store leaves its rows for the next run. Tests in
  `apps/server/test/jobs/attachment-retention.test.ts`. Also extend
  `apps/server/test/jobs/backup-rehearsal.test.ts` with attachments, a reply, a reaction and a
  resolved thread, so a backup and restore keeps them (FR-024).
- [x] T012 [US1] Web: `apps/web/src/lib/attachments.ts` (queries, uploads with per-file progress
  over XHR, remove) and `apps/web/src/components/tasks/FilesSection.tsx`:
  - "Files" and "In comments";
  - previews and rows;
  - "Attach files" and the drop zone, with an error per file and "Try again";
  - remove with confirmation;
  - "No files yet.";
  - "This file is no longer available." for a 410 (FR-024);
  - the usage line for Admins.

  Wire it into `TaskDetail.tsx` (drawer and full page). Add i18n keys, and jsdom tests in
  `apps/web/test/attachments.test.tsx`.

## Phase 4: US2 Images in comments and descriptions (P1)

- [ ] T013 [US2] Server:
  - files on comments (`?commentId=`);
  - composer `draft` uploads (`attachment.status` `draft`, no `comment_id`);
  - `POST …/comments` claims `attachmentIds` in its batch (`VALIDATION_FAILED` for drafts that
    aren't the caller's);
  - `deleteComment` removes the comment's files, with a usage release and one
    `attachment.removed` each.
  - A comment claims only drafts younger than the purge cutoff (`created_at >= now -
    ABANDONED_UPLOAD_MS`), so a late post fails cleanly instead of pointing at deleted content
    (US1 review).

  Comment shapes gain `attachmentIds`. Tests are in `apps/server/test/routes/comment-attachments.test.ts`.
- [ ] T014 [US2] `redactImages` in `packages/shared/src/sharing.ts`, applied wherever
  `apps/server/src/repositories/share.ts` redacts mentions (R15). Tests in
  `packages/shared/test/sharing.test.ts` and `apps/server/test/routes/share.test.ts`.
- [ ] T015 [US2] Web:
  - paste and drop into `MentionTextarea`/`CommentComposer.tsx` and the description editor
    (`InlineMarkdown`): upload, then put `![name](attachment:<id>)` at the cursor, with posting
    and saving disabled while uploads run;
  - the markdown-it image rule in `apps/web/src/components/ui/inline-markdown.tsx`: only
    `attachment:` IDs among the task's files render, otherwise "File removed"; other images
    render as links;
  - comment files listed under the comment.

  jsdom tests.

## Phase 5: US3 Reply to a comment (P2)

- [ ] T016 [US3] Server:
  - `createComment` takes `parentId`. A reply to a reply is stored with its top-level parent,
    and the parent must be on the same task (`comment.parent_id`, data-model.md). The reply
    clears the parent's `resolved_*`.
  - `comment.created` changes carry `parentAuthorId`.
  - In `taskTimeline`, top-level paging excludes replies, and one batch loads the replies and
    reactions for the page (budget 5).
  - The reply's link uses the parent's sequence as `through` (R6) in notification links.
  - The fan-out gives `reply` to the parent's author (R7).
  - SQLite can't add table checks through `ALTER TABLE`, so the repository enforces them (US1
    review): a parent is a live top-level comment of the same task and never the comment
    itself.
  - A deleted top-level comment keeps its placeholder at the head of its thread, with its
    replies (FR-018). Deleting a comment deletes its reactions.

  Tests: timeline shape, deep links, notifications, budgets.
- [ ] T017 [US3] Web:
  - replies indented under their comment, with "Reply";
  - "Quote" from a selection and from the menu;
  - the "Comment deleted" placeholder heading a thread that still has replies;
  - the reply composer;
  - comment "Copy link" for replies (014), with the parent's sequence;
  - the inbox sentence.

  jsdom tests.

## Phase 6: US4 Task references show what they point to (P2)

- [ ] T018 [US4] `GET …/task-refs` in `apps/server/src/routes/task-refs.ts`, with at most 50
  references in one batch. It returns only visible live tasks. Add it to the scope map
  (`tasks:read`) and the matrix. Tests and budget.
- [ ] T019 [US4] Web: the chip rule in `apps/web/src/components/ui/markdown-rules.ts`, which
  skips code. Add a `useTaskRefs(text)` hook with react-query, render the chips in
  `MarkdownView`, and navigate in-app. jsdom tests.

## Phase 7: US8 Keep files in the company's own bucket (P2)

- [ ] T020 [US8] The S3 adapter in `apps/server/src/attachments/s3-store.ts` (R1) uses
  `aws4fetch` with path-style addresses, `presignPut` (signed `content-type`, 15 min) and
  `probeCors`. Tests run against an in-process fake S3 on an injected `fetch`, in
  `apps/server/test/attachments/s3-store.test.ts`, plus the AWS SigV4 example test (R1b). They
  cover:
  - signing headers;
  - presign parameters;
  - errors mapped to `STORAGE_UNAVAILABLE`;
  - the CORS probe outcomes.
- [ ] T021 [US8] Direct uploads (R3):
  - `POST …/attachments/uploads` creates a `pending` row (`attachment.location_id`);
  - `POST …/attachments/{id}/complete` runs the head and size check, the ranged sniff and the
    ready batch, and deletes on `UPLOAD_MISMATCH`.

  Downloads read from the file's own location. Tests cover the fake S3, abandoned uploads,
  mismatches and a pre-switch file still downloading.
- [ ] T021b [US8] `pnpm test:s3` (R1b): an integration test of the direct-upload flow against
  Floci at `S3_TEST_ENDPOINT` (default `http://localhost:55000`), skipped with a message when
  Floci isn't reachable. It includes the "Test connection" CORS probe, allowed and refused.
- [ ] T022 [US8] Migration `0015_storage_audit.sql` (the audit-log rebuild for
  `storage.location_changed` and `storage.limits_changed`), with its codegen override,
  `AUDIT_ACTIONS`, the 0009 test list, a migration test and the completeness test. Then the admin
  storage routes in `apps/server/src/routes/admin/storage.ts`:
  - `GET`;
  - `POST /test`, with the steps in R12, after `checkOutboundUrl` on data-model.md
    `storage_location.endpoint` (`https` only, `UNSAFE_URL` otherwise);
  - `PUT`, which tests again before saving, encrypts the secret
    (`storage_location.secret_key_enc`), retires the old location, writes the audit entries, and
    caps `deployment_settings.max_file_bytes`.

  Retention deletes retired locations that have no files. Failed bucket calls in T021 and here
  record `storage_location.last_error`/`last_error_at`, and a success clears them. Tests cover roles, a failing test
  refusing the save, and that the secret never appears in answers.
- [ ] T023 [US8] Web: `apps/web/src/routes/_app/admin/files.tsx` and an "Files" entry in
  `AdminNav`:
  - the location, the bucket form, "Test connection" with the failed step, "Save" (disabled until
    the test passes), the previous locations, and the limits;
  - the bucket's last error, with "The bucket refused the saved keys." for a refusal;
  - the audit sentences in `apps/web/src/lib/audit.ts`.

  In `lib/attachments.ts`, uploads choose the raw upload or the direct upload from the server's
  answer. jsdom tests.

## Phase 8: US9 Attach a Dropbox link (P2)

- [ ] T024 [US9] `POST …/attachments/links` (R13) checks the link with `isDropboxLink`
  (`attachment.url`, `attachment.kind` `dropbox`, `attachment.size` null) and uses the name or
  the last path segment. It has no quota and writes the change event. Decide here whether
  plugins reading `GET …/attachments` (`tasks:read`) may see a Dropbox row's `url`: FR-030 keeps
  it out of events and payloads, so the likely answer is to leave it out for plugin callers (US1
  review). Tests check that the link
  is returned to members and never to public pages.
- [ ] T025 [US9] Web: "Add Dropbox link" with link and name fields (the name is filled from the
  link), and a row with a link icon, "Dropbox link", "Open link" and the explanation. jsdom
  tests.

## Phase 9: US5 Reactions (P3)

- [ ] T026 [US5] `PUT`/`DELETE …/comments/{id}/reactions/{emoji}` (`comment_reaction.emoji` in
  `REACTIONS`). Members and Admins only, refused on archived tasks. Send the live message
  without a change event. Tests and budgets.
- [ ] T027 [US5] Web: the reaction bar, "Add reaction" with the six, toggling, and a tooltip with
  names. jsdom tests.

## Phase 10: US6 Resolve a thread (P3)

- [ ] T028 [US6] `PUT`/`DELETE …/comments/{id}/resolved` (`comment.resolved_at`/`resolved_by`)
  refuses replies, writes the hidden change events and sends the live message. It sets `resolved_at` and `resolved_by`
  together and clears them together (no table check can, see T016). Tests check that
  a reply reopens the thread, and the budgets.
- [ ] T029 [US6] Web: the folded line "{actor} resolved a thread by {author}" with the reply
  count, and "Show" and "Reopen". jsdom tests.

## Phase 11: US7 Integrations hear about files (P3)

- [ ] T030 [US7] Plugin events:
  - `attachment.added` and `attachment.removed` set to `fires` in
    `packages/shared/src/plugin-events.ts`, with data `{taskId, attachmentId, commentId}`;
  - `deriveEvents` cases;
  - `comment.created` gains `parentId`;
  - event details gain `attachment` (`tasks:read`) in the shared schema, the repository and
    `plugins/event-details.ts`, with summaries;
  - regenerate `docs/plugins/REFERENCE.md`.

  Tests check the IDs-only data and that the details never carry the Dropbox address.
- [ ] T031 [US7] Webhooks plugin: an `attachment` block in `plugins/webhooks/src/payload.ts` and
  `build.ts`, both events in `manifest.ts`, and the README. Plugin tests.

## Phase 12: Polish

- [ ] T032 Docs:
  - `docs/self-hosting.md`: Files, the built-in limits, connecting a bucket with a CORS example,
    and backups of a connected bucket;
  - `docs/plugins/GUIDE.md`: attachment events and details;
  - `MANUAL.md` if commands changed;
  - `docs/webhooks.md`: the "File attached" payload.
- [ ] T033 Full gates:
  - check, typecheck, build;
  - `openapi:check`, `i18n:check`, `plugins:docs:check`, `db:types --verify`;
  - `upgrade:test`, `test:scripts`;
  - every suite.

  Then the reviewers. Record decisions made while building in the spec.

## Dependencies

- T003 blocks every story. T004–T008 can run in parallel after T003.
- US1 (T009–T012) blocks US2, US7, US8 and US9, which all need attachments.
- US3 (T016) comes before US5 and US6, because they share the timeline batch.
- US4 needs only T005.

## Parallel examples

- After T003: T004, T005, T006, T007 and T008 together.
- After US1: US4 (T018–T019) next to US2 (T013–T015).
- After US3: US5 next to US6.

## Implementation strategy

- **MVP:** US1. Files on tasks in built-in storage, with safe downloads.
- **Then:** images in text, replies, chips, the connected bucket, Dropbox links, reactions,
  resolving and integrations, one commit per phase.
