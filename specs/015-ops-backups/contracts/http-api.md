# HTTP API: feature 015

These additions are copied into the living contract
([../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md))
under "Backups (feature 015)".

### Shapes

- **Backup:** `{ id, status: "running" | "complete" | "failed", trigger: "schedule" | "manual",
  startedAt, finishedAt, pieces, bytes, rows, error }`.

### Deployment admins

| Method and path | Request | Response | Errors | Budget |
|---|---|---|---|---|
| `GET /admin/backups` | — | `{ backups: [Backup] (newest 50), databaseBytes, databaseLimitBytes, lastCompleteAt }` | `FORBIDDEN` | 3 |
| `POST /admin/backups` | — | 202 `{ backup }` | `BACKUP_RUNNING` (409) | 3 |
| `GET /admin/backups/{backupId}/download` | — | `application/gzip` stream, `Content-Disposition: attachment` | `NOT_FOUND` (missing or not complete) | 2 |
