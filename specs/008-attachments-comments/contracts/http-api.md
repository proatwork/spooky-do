# HTTP API: feature 008

These additions are copied into the living contract
([../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md))
under "Attachments and rich comments (feature 008)".

### Shapes

- **Attachment:**
  - Fields: `{ id, kind: "file" | "dropbox", name, type, previewType, size, commentId, createdBy,
    createdAt, url }`.
  - `url` is the Dropbox address for `dropbox`, and null for `file`.
  - The content is at `/api/workspaces/{id}/attachments/{attachmentId}/content`.
- **TaskFiles:** `{ files: Attachment[], maxFileBytes, usage: { used, quota } | null }`.
  - Every live, ready attachment of the task, its comments included, newest first.
  - `maxFileBytes` is the largest file the current location takes, so the app refuses a larger
    one before sending it.
  - `usage` is the workspace's built-in usage. It is shown to Admins only, and is null otherwise.
- **Comment** (004, extended): gains:
  - `parentId`;
  - `resolved: { by, at } | null`;
  - `reactions: [{ emoji, userIds }]`;
  - `attachmentIds`.
- **TimelineEntry** (004, extended): a comment entry gains `replies: TimelineEntry[]`, oldest
  first. Replies never appear as top-level entries.
- **TaskRef:** `{ ref, title, status: { name, category } }`.
- **StorageSettings:**
  - Fields: `{ location: { kind: "builtin" } | { kind: "s3", id, endpoint, region, bucket,
    accessKeyId, testedAt }, previous: [{ id, endpoint, bucket, files }], maxFileBytes,
    workspaceQuotaBytes }`.
  - It never carries the secret key.

### Files (Members and Admins write; Viewers read)

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /workspaces/{id}/tasks/{ref}/attachments` | viewer | — | `TaskFiles` | `NOT_FOUND` | 3 |
| `POST /workspaces/{id}/tasks/{ref}/attachments?name=&commentId=&draft=` | member | raw file body (built-in location); `draft=true` for a comment-box upload before the comment exists | `Attachment` (201) | `FILE_TOO_LARGE` (413), `STORAGE_QUOTA_EXCEEDED`, `TASK_ARCHIVED`, `PROJECT_ARCHIVED`, `WORKSPACE_ARCHIVED`, `FORBIDDEN` (someone else's comment), `STORAGE_UNAVAILABLE` | 5 |
| `POST /workspaces/{id}/tasks/{ref}/attachments/uploads` | member | `{ name, size, type, commentId? }` (connected bucket) | `{ attachment, uploadUrl, headers, expiresAt }` | as above, `FILE_TOO_LARGE` above 5 GB | 4 |
| `POST /workspaces/{id}/attachments/{attachmentId}/complete` | member (uploader) | — | `Attachment` | `UPLOAD_MISMATCH`, `UPLOAD_MISSING`, `NOT_FOUND` | 5 |
| `POST /workspaces/{id}/tasks/{ref}/attachments/links` | member | `{ url, name?, commentId? }` | `Attachment` (201) | `NOT_A_DROPBOX_LINK`, archive errors | 4 |
| `GET /workspaces/{id}/attachments/{attachmentId}/content` | viewer | — | the file, with the R4 headers, or 304 | `NOT_FOUND`, `ATTACHMENT_CONTENT_GONE` (410), `STORAGE_UNAVAILABLE` (503) | 3 |
| `DELETE /workspaces/{id}/attachments/{attachmentId}` | uploader or admin | — | 204 | `FORBIDDEN`, archive errors | 5 |

`attachment.added` and `attachment.removed` are written in the same batch as the change.

### Comments (004, extended)

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `POST /workspaces/{id}/tasks/{ref}/comments` | member | gains `parentId?` and `attachmentIds?` (drafts to claim) | `Comment` | `NOT_FOUND` (parent), `VALIDATION_FAILED` (draft not yours) | 4 |
| `PUT /workspaces/{id}/comments/{commentId}/reactions/{emoji}` | member | — | `{ reactions }` | `VALIDATION_FAILED` (emoji not in the set), archive errors | 3 |
| `DELETE /workspaces/{id}/comments/{commentId}/reactions/{emoji}` | member | — | `{ reactions }` | — | 3 |
| `PUT /workspaces/{id}/comments/{commentId}/resolved` | member | — | `Comment` | `VALIDATION_FAILED` (a reply), archive errors | 3 |
| `DELETE /workspaces/{id}/comments/{commentId}/resolved` | member | — | `Comment` | — | 3 |
| `GET /workspaces/{id}/tasks/{ref}/timeline` | viewer | unchanged | entries with `replies` | — | 5 |
| `GET /workspaces/{id}/task-refs?refs=A-1,B-2` | viewer | at most 50 refs | `{ refs: TaskRef[] }` | `VALIDATION_FAILED` | 3 |

Deleting a comment (004) also removes its files: each gets `attachment.removed`.

### Admin → Files (deployment admins)

| Method and path | Role | Request | Response | Errors | Budget |
|---|---|---|---|---|---|
| `GET /admin/storage` | deployment admin | — | `StorageSettings` | `FORBIDDEN` | 3 |
| `POST /admin/storage/test` | deployment admin | `{ endpoint, region, bucket, accessKeyId, secretAccessKey }` | `{ ok: true }` or `{ ok: false, step: "write" \| "read" \| "delete" \| "cors" \| "auth", message }` | `UNSAFE_URL` | 1 |
| `PUT /admin/storage` | deployment admin | `{ location: "builtin" } \| { location: "s3", …bucket fields }`, `maxFileBytes`, `workspaceQuotaBytes` | `StorageSettings` | `STORAGE_TEST_FAILED`, `VALIDATION_FAILED` (limit above 100 MB) | 3 |

Plugin tokens are refused on every route above except the reads in the scope map:
- `tasks:read` covers the attachments list and the task refs;
- `comments:read` covers the timeline.

No plugin route returns file content.

### Plugin catalog changes

- `attachment.added` and `attachment.removed`: `fires`, with data `{ taskId, attachmentId,
  commentId }`.
- `comment.created`: data gains `parentId`.
- Event details gain `attachment: { id, kind, name, size, type }` (`tasks:read`).
- The webhooks payload gains the same `attachment` block.
