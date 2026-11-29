# HTTP API: feature 007

The living API contract is [../../001-setup-signin-workspaces/contracts/http-api.md](../../001-setup-signin-workspaces/contracts/http-api.md)
(constitution III). **The first implementation task copies the sections below into it** under a
new "Email digests (feature 007)" heading, so the budget coverage test asks for a budget test for
each new endpoint before it's built. Base path, authentication, CSRF and the error shape are as in
001, except where noted.

## Shapes

**EmailSetup:** `{ configured, provider: "resend" | "postmark" | null, hasKey, fromName,
fromAddress, messageStream, appUrl, enabled, lastTest: { at, ok, message } | null, testNeeded, lastRunAt,
recentFailures }`. The key is never returned (FR-002). `testNeeded` is `true` when no test has
passed since the last change to provider, key or From address. `recentFailures` counts the
failed deliveries newer than the newest sent one, among the latest 20 (FR-033).

**DigestSettings:** `{ frequency: "off" | "daily" | "weekly", timeZone: string | null,
nextDigestAt: number | null, emailAvailable: boolean }`. `nextDigestAt` is null when digests are
off or email isn't on (FR-012, FR-013).

**NotificationSettings** (006, extended): `{ comment, status, priority, due_date, archived, email:
{ mention, assignment, comment, status, priority, due_date, archived } }`. The in-app fields are
unchanged; `email` is new.

**Delivery:** `{ id, recipient, kind: "digest" | "test", status: "pending" | "sent" | "failed",
attempts, provider, providerMessageId, error, entryCount, createdAt, updatedAt }`.

## Email setup (deployment admins)

| Method and path | Body | Answer | Budget |
|---|---|---|---|
| `GET /api/admin/email` | | `EmailSetup` | 3 |
| `PUT /api/admin/email` | `{ provider, apiKey?, fromName, fromAddress, appUrl, messageStream? }` | `EmailSetup` | 4 |
| `POST /api/admin/email/test` | | `{ ok, message, recipient, setup: EmailSetup }`; `EMAIL_NOT_SET_UP` (409) before the first save | 4 + provider call |
| `POST /api/admin/email/enable` | | `EmailSetup` | 4 |
| `POST /api/admin/email/disable` | | `EmailSetup` | 4 |
| `GET /api/admin/email/deliveries?status=&cursor=` | | `{ items: Delivery[], nextCursor }` | 3 |

- `apiKey` is required on the first save and optional after; when given, it replaces the stored
  key. Changing `provider`, `apiKey` or `fromAddress` makes `testNeeded` true and, if email was
  on, turns it off in the same write (FR-004), with an audit entry.
- `appUrl` must be an origin (`https://host[:port]`, or `http://localhost…`); anything else is
  `VALIDATION_FAILED` on `appUrl`.
- `enable` without a passing test is `EMAIL_TEST_NEEDED` (409).
- `test` sends to the acting admin's own address and logs a `test` delivery. A provider refusal
  is a 200 with `ok: false` and the provider's reason, not an error. A failed test of a setup that
  is on leaves it on and its test record unchanged (as 001's sign-in providers do); a test whose
  credentials changed while it was sending counts for nothing.
- Every write records an audit entry (FR-006). Non-deployment-admins get `FORBIDDEN` (FR-007).

## Digest settings (each person)

| Method and path | Body | Answer | Budget |
|---|---|---|---|
| `GET /api/me/digest` | | `DigestSettings` | 3 |
| `PUT /api/me/digest` | `{ frequency?, timeZone? }` | `DigestSettings` | 3 |
| `GET /api/me/notification-settings` | | `NotificationSettings` (extended) | 3 |
| `PUT /api/me/notification-settings` | `{ [type]: boolean, email?: { [type]: boolean } }` | `NotificationSettings` | 3 |

- `timeZone` must be a name `Intl` accepts; otherwise `VALIDATION_FAILED` on `timeZone`.
- Saving recomputes the next due time (research R3).

## Unsubscribe (no session)

| Method and path | Body | Answer | Budget |
|---|---|---|---|
| `GET /api/unsubscribe/{token}` | | `{ valid, appName }` | 1 |
| `POST /api/unsubscribe/{token}` | form `List-Unsubscribe=One-Click`, or empty | `204`; `404 NOT_FOUND` when the token isn't valid | 2 |

- Exempt from the session and the CSRF origin check: mail providers post from their own servers
  (RFC 8058). Rate-limited like sign-in.
- `GET` only checks the token, for the page; it changes nothing (FR-025).
- The answer never names the person (FR-026).
