# HTTP API changes: feature 002

The living API contract is [../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md)
(constitution III: one contract). Feature 002 amends the rows below **in that file**, so the
query-budget coverage test, which reads it, keeps covering every endpoint. This file records what
changed and why.

## Changed endpoints

| Endpoint | Auth | Request | Response | Errors | D1 queries |
|---|---|---|---|---|---|
| `GET /me` | session | — | adds `user.appearance: { theme, accent }` | — | 3 (unchanged: the values come with the session lookup) |
| `PATCH /me` | session | `{ name?, position?, theme?, accent? }`. `theme` is one of `light`, `dark` or `auto`; `accent` is one of the 8 presets. | `{ user }`, now including `appearance` | `VALIDATION_FAILED` 422 for any other value | 2 (unchanged) |
| `GET /auth/get-session` | cookie | — | `user` now also carries `theme` and `accent` | — | 2 (unchanged) |

- **Ownership:** `PATCH /me` only ever changes the caller's own row (spec FR-023).
- **better-auth:** `POST /auth/update-user` ignores `theme` and `accent`, because they're
  `input: false` (a test checks this).

## Page responses (new Worker behaviour, not an `/api` endpoint)

| Request | Behaviour | D1 queries |
|---|---|---|
| Any non-`/api`, non-`/ws` path outside `/assets/*` | The Worker fetches the page from `ASSETS`. HTML responses are rewritten: `<title>` becomes `APP_NAME` and `<html>` gets `data-app-name="<APP_NAME>"`, with the value escaped. Other responses pass through unchanged. | 0 |
| `/assets/*` | Served by the asset server without the Worker (`run_worker_first` negative rule). | 0 |

## Unchanged

- `GET /setup/status`: still `{ state }` and 1 query. The product name comes from the HTML, not
  from this endpoint (research R6).
- No new error codes.
