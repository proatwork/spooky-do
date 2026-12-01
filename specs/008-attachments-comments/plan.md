# Implementation Plan: Attachments and Rich Comments

**Branch**: `008-attachments-comments` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

## Summary

Five pieces:

1. **Files on tasks and comments.** One `attachment` table (data-model.md) behind a new
   `AttachmentStore` port with two adapters: built-in R2 (a new `ATTACHMENTS` bucket) and a
   connected S3-compatible bucket over `fetch` (research R1). Built-in uploads stream through the
   Worker (R2). Connected-bucket uploads go straight from the browser with a presigned PUT, and
   the server checks the stored object before the file appears (R3). Every download goes
   through the Worker with locked-down headers (R4). Images in text are written as
   `attachment:<id>` and only those render (R5).
2. **Dropbox links**: a second attachment kind that holds a Dropbox address and no content
   (R13).
3. **Rich comments.** The `comment` table gains `parent_id`, `resolved_at` and `resolved_by`
   through `ALTER TABLE` (R6). A new `comment_reaction` table holds reactions. Replies load per
   timeline page in one extra batch (R6). A reply gets a direct `reply` notification (R7).
4. **Task chips.** A markdown-it rule turns `ONB-7` and task links into chips, filled from one
   batched lookup per text (R8).
5. **Integrations.** `attachment.added` and `attachment.removed` start firing. `comment.created`
   gains `parentId`. The webhooks payload gains an `attachment` block (R9).

The deployment admin chooses the storage location, the limits and the Dropbox app key in a new
Admin → Files page (R12).

## Technical Context

- **Dependencies:** one new server dependency, **`aws4fetch`** (MIT, about 2.5 KB gzipped,
  recommended by Cloudflare's R2 docs), for S3 request signing and presigned URLs. **This needs
  the owner's approval.** Without it, `lib/sigv4.ts` is about 100 hand-written lines on
  WebCrypto (research R1). Nothing new on the web side: Dropbox's picker is Dropbox's own script,
  loaded at runtime.
- **Storage:**
  - D1 migration `0014_attachments.sql` (data-model.md). It is numbered after 0013 because
    migration numbers follow release order, not feature numbers.
  - New R2 bucket `ppm-attachments` (binding `ATTACHMENTS`).
  - Optionally, one connected S3-compatible bucket.
- **Platform:** the built-in per-file limit is capped at 100 MB, the Workers request body limit
  on the Free and Pro plans (R2).
- **Testing:**
  - Vitest in workerd for:
    - routes, quotas and isolation;
    - download headers;
    - migration 0014;
    - budgets and retention;
    - events and webhooks;
    - the S3 adapter against an in-process fake S3 on an injected `fetch`.
  - Vitest in jsdom for:
    - the Files section, uploads, paste and drop;
    - replies, quotes, reactions and resolving;
    - chips and Admin → Files.
  - No E2E (owner).
- **Constraints:**
  - The query budgets are in the spec.
  - No file content in any API answer except a download.
  - No address of a connected bucket in any download.

## Constitution Check

| # | Principle | Status | How |
|---|---|---|---|
| I | Workers | ✅ | Object storage behind a port, with an R2 adapter and an S3-over-`fetch` adapter, as the port table allows |
| II | One D1 | ⚠️ → amend | Files never in D1 ✅. "Attachments … go to R2" needs a PATCH amendment that names connected S3-compatible buckets (below) |
| III | One contract | ✅ | Every new route goes into OpenAPI, the scope map and the living contract |
| IV | Plugins | ✅ | Attachment events go through the outbox in the same batch as the change. IDs only. Catalog un-reserved, reference regenerated |
| V | Reference | ✅ | `plugins:docs` regenerates REFERENCE.md. GUIDE gains the attachment details |
| VI | Isolation | ✅ | Every attachment row carries `workspace_id`. Downloads check the workspace and the task. Isolation-matrix entries |
| VII | Security | ✅ | See the headers in R4, magic-byte sniffing, the encrypted bucket secret, audit entries for storage changes, no public file links. Uploads pass CSRF (R2) |
| X | Budgets | ✅ | Spec table. Timeline goes from 4 to 5, with replies and reactions in one batch |
| XI | Tests | ✅ | As above. Real-provider behaviour listed as unverified (quickstart) |
| XIII | Communication | ✅ | Every "Talking inside tasks" bullet now holds, except drafts that survive closing the page, which isn't in 008's scope. Spec wording maps to catalogue keys |
| XIV | Webhooks | ✅ | "File attached" fires. Payloads carry metadata and the task link, never content or a download or Dropbox address |
| XVII | Reuse | ✅ | Secrets port, `sniffImageType`, change events, outbox, live channel, retention job, markdown-it rules. `aws4fetch` instead of hand-written signing |

### Proposed amendment (PATCH 2.0.2, owner to approve)

Principle II, second bullet:

> Files MUST NOT be stored in D1. Attachments, avatars, exports and backups go to R2.
> Attachments MAY instead go to an S3-compatible bucket that the deployment admin connects.

### Custom modules

| Module | Why hand-written | research.md |
|---|---|---|
| `apps/server/src/lib/content-disposition.ts` | About 15 lines of RFC 6266/5987 `filename*` encoding. Hono has no helper for it | R4 |
| `packages/shared/src/task-refs.ts` | Our own project-key pattern and link shape | R8 |
| `apps/web/src/components/ui/markdown-rules.ts` (chips, attachment images) | Same pattern as the mention rule | R5, R8 |

### Complexity Tracking

| Exception | Why | Rejected alternative |
|---|---|---|
| `notification_event` rebuilt | SQLite can't change a CHECK, and `reply` is a new reason | Sending replies as `mention`: the inbox would say "mentioned you" for a reply |
| `audit_log_entry` rebuilt again | Two storage actions | No audit for storage changes: nobody could tell who moved the company's files elsewhere |
| A second storage adapter | Owner decision (connected bucket) | — |

## Phases

The work that needs `aws4fetch` comes last, so phases 1–6 don't wait for its approval.

1. **Setup:** glossary, living contract, `ATTACHMENTS` binding and worker types, `deploy.yml`
   bucket list.
2. **Foundation:**
   - migration `0014` and codegen;
   - the `AttachmentStore` port with the R2 adapter;
   - shared constants: reactions, limits, task-ref pattern;
   - change actions and their sentences;
   - the `reply` reason;
   - the audit actions.
3. **US1 files on tasks (built-in storage):**
   - server: upload, list, download, remove, quota, events, retention;
   - web: the Files section with button, drop and progress. **MVP.**
4. **US2 images in text:**
   - paste and drop into the composer and the description;
   - the `attachment:` image rule, "File removed";
   - files on comments, and deleting a comment removes its files;
   - redaction on public pages.
5. **US3–US6 rich comments:** replies and reply links, Quote, the `reply` notification,
   reactions, resolve and reopen, task chips.
6. **US7 integrations:** un-reserve the events, event details, the webhooks payload, REFERENCE.md.
7. **US8 connected bucket:**
   - `aws4fetch` and the S3 adapter;
   - direct uploads and the completion check;
   - Admin → Files: location, test, limits and previous locations;
   - storage audit entries.
8. **US9 Dropbox links:** the link route and validation, the picker loader, the app-key setting.
9. **Polish:**
   - OpenAPI and plugin docs;
   - MANUAL, self-hosting (Files, connected bucket CORS, backups of a connected bucket);
   - full gates and reviewers.
