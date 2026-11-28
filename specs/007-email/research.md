# Research: Email Digests

Decisions for feature 007. Provider facts are in [provider-notes.md](./provider-notes.md), fetched
from the Resend and Postmark docs on 2026-11-29; items marked (?) there are confirmed by the
adapter tests' fixtures, not by the docs.

## R1. Provider adapters behind the existing email port

- **Decision:** `ports/email.ts` keeps `EmailSender` and gains `send(message) → { messageId }` plus
  a typed `EmailSendError { permanent: boolean; reason: string; retryAfterS?: number }`. Two
  adapters, `email/resend.ts` and `email/postmark.ts`, call the providers with `fetch` (no SDKs).
  `emailSenderFor(setup, secretsKey)` builds one from `email_setup`. Tests keep `setEmailSender`.
  `EmailMessage` gains `headers` and `idempotencyKey`.
- **Errors:** permanent = 400/401/403/422 (bad key, unverified sender, invalid or inactive
  recipient; Postmark codes 10, 300, 406); temporary = timeouts, 429, 5xx. Resend's 429
  `daily_quota_exceeded`/`monthly_quota_exceeded` count as temporary with the longest delay.
- **Postmark stream:** sends go to the `outbound` stream by default; the admin can name another
  stream (field `message_stream`, Postmark only). Postmark's managed broadcast streams inject their
  own unsubscribe headers; the docs and the admin hint say so.
- **Base URL override:** `EMAIL_API_BASE_URL` (a plain var, development and e2e only) points both
  adapters at a local fake provider (R14). Unset in production.
- **Alternatives:** provider SDKs (Node-oriented, larger, no benefit for one call each);
  Cloudflare email (forbidden by the constitution); SMTP over sockets (owner deferred it).

## R2. Email setup storage and the test-before-enable rule

- **Decision:** single-row `email_setup`, modelled on 001's `sign_in_provider`: encrypted key
  (`ports/secrets.ts`), `credentials_updated_at`, last test result, and the same CHECK that only
  allows `enabled = 1` after a passing test newer than the last credential change. Changing the
  provider, key or From address turns email off in the same write.
- **Test email:** sent synchronously from the request to the acting admin's address, logged as a
  `test` delivery. A refusal is shown with the provider's reason. Budget 4 plus the call.
- **Why not a key-validation call** (`GET /domains`, `GET /server`): it doesn't prove the From
  address is accepted, which is the common failure.

## R3. Scheduling digests: `digestDueAt` per person

- **Decision:** three [BA+] columns on `user`: `digestFrequency` (default `daily`), `timeZone`,
  `digestDueAt`. A partial index on `digestDueAt` for people with digests on makes "who is due"
  one indexed range read.
- `digestDueAt` = the next local 08:00 (Mondays for weekly) after now, computed by
  `nextDigestDue(frequency, timeZone, after)` in `packages/shared/src/digest-schedule.ts` with
  `Intl.DateTimeFormat` offsets (DST-safe: 08:00 is converted by iterating the zone offset twice;
  a nonexistent local time moves forward, a repeated one takes the first). No dependency: about
  40 lines, tested across DST changes in Europe, the US, Australia and a 30-minute-offset zone.
- Saving frequency or time zone recomputes it in the same write. Existing people start with null,
  meaning "compute at the next scan" (the scan sets it without sending), so the migration needs
  no time-zone math.
- **Alternatives:** a `digest_preference` table (an extra join on every scan, and rows for
  everyone anyway); computing due-ness on the fly for every user each scan (doesn't scale to the
  spec's 5,000 people).

## R4. Digest period and idempotency

- **Decision:** the period is `[due − 24 h, due)` or `[due − 7 d, due)` from the *scheduled* due
  time, and `period_key = frequency:localDate`. The scan claims a person by inserting a `pending`
  `email_delivery` row (unique `(user_id, period_key)`) and advancing `digestDueAt` in one batch,
  so repeated scans or concurrent consumers can't send twice (FR-022).
- A person who changes frequency mid-day gets the new schedule from the next due time; the unique
  key prevents a second digest for the same local date and frequency.

## R5. Jobs: a second queue, `ppm-email`

- **Decision:** a new queue `ppm-email` (DLQ `ppm-email-dlq`) with two message kinds:
  - `{ kind: "scan" }`: enqueued by the existing minute cron every 5th minute (cron only enqueues,
    constitution). The consumer claims up to 100 due people per message (R4), enqueues one
    `{ kind: "send", deliveryId }` each with `sendBatch`, and enqueues another `scan` if more are
    due. It also sets `email_setup.last_run_at`. Nothing is claimed while email is off (FR-012);
    their `digestDueAt` still advances so they don't get a backlog later (spec Edge Cases).
  - `{ kind: "send", deliveryId }`: builds the digest at that moment (R7). Empty → delete the
    pending row, no email. Email off → delete the row. Otherwise send; on success mark `sent`; on a
    permanent error mark `failed`; on a temporary one increment `attempts`, store the reason and
    `message.retry({ delaySeconds })` with `EMAIL_RETRY_DELAYS_S` (or `Retry-After`), until the 5th
    attempt fails, then `failed`.
- **Throughput:** consumer `max_batch_size: 10`, `max_concurrency: 2`; Resend allows 10 requests a
  second, so 5,000 digests take about 10 minutes at a conservative 8 a second, within the spec's
  15-minute lag. Postmark documents no limit; the same pacing applies.
- **Why a separate queue:** different retry policy and pacing from `ppm-events`, and a slow
  provider must not delay notifications.

## R6. Duplicate sends after a crash

- **Decision:** the delivery ID is sent as Resend's `Idempotency-Key` (24-hour window), so a retry
  after an accepted-but-unrecorded send is ignored by Resend. Postmark has no idempotency key: the
  `sent` mark is written immediately after the call, leaving a window of one failed write. Accepted
  and documented in the risks.

## R7. Building the digest

- **Decision:** `repositories/digests.ts` reuses 006's inbox query pieces (`visible`, the events
  and excerpt subqueries) with the period, unread, and email-type filters; it reads the newest 50
  plus a count of the rest in one statement, then the people and columns named, in 3 queries.
- An entry qualifies when any covered event's reason maps to a type the person has on for email
  (reason → type: `mention → mention`, `assigned|unassigned → assignment`, `restored → archived`,
  others by name).

## R8. One sentence builder for the inbox and the digest

- **Decision:** move the timeline and notification sentence builders (`sentencesFor`, `viaFor`,
  `excerptText`, `eventSentence`, `describeNotification`) from `apps/web/src/lib/` into
  `packages/shared/src/sentences.ts`, typed with a minimal `Translate` function instead of
  i18next's `TFunction`. The web app re-exports them unchanged, so 004–006 tests keep passing.
- **Catalogue:** the server renders digests with a second i18next instance loaded from the web
  catalogue (`apps/web/src/i18n/en.json`, imported at build time), so the digest's wording is the
  inbox's by construction (FR-016). Email-only strings (subject, footer) live in the server
  catalogue under `email.digest.*`. A test asserts every key the shared builders use exists in the
  web catalogue, since `i18n:check` only scans `apps/web/src`.
- **Alternatives:** duplicate sentences on the server (drifts from the inbox); move all sentence
  keys into a shared catalogue (breaks the web's generated key types).

## R9. Rendering the email

- **Decision:** plain functions produce the text and HTML parts (`email/digest.ts`), with one
  `escapeHtml` helper moved from `email/invitation.ts` into `email/html.ts`. Inline styles only,
  a single-column table layout, system fonts, no images, colours from the light theme with AA
  contrast. Links are absolute: `appUrl + /workspace/{id}/t/{ref}?highlight=…&through=…`.
- **Why no template library:** two small templates; constitution XVII allows small custom code
  when no library adds value; MJML and React Email bring Node-only or heavy dependencies.

## R10. Unsubscribe tokens

- **Decision:** token = `base64url(userId) + "." + base64url(HMAC-SHA256(key, "digest-unsubscribe:" +
  userId))`, the key derived from `AUTH_SECRET` with HKDF (WebCrypto). Tokens don't expire
  (FR-026) and are checked in constant time.
- Headers: `List-Unsubscribe: <{appUrl}/api/unsubscribe/{token}>` and `List-Unsubscribe-Post:
  List-Unsubscribe=One-Click` (RFC 8058). The body links to `{appUrl}/unsubscribe/{token}`, a page
  that posts to the same endpoint only when its button is pressed.
- `/api/unsubscribe/*` is exempt from the CSRF origin check (mail providers post from their own
  servers) and uses the sign-in rate limiter.
- **Privacy:** user IDs are random and meaningless outside the deployment; the page names only
  the deployment.

## R11. Email settings per type

- **Decision:** a new table `notification_email_setting` (a row means "off"), parallel to 006's
  `notification_setting`, rather than altering that table's primary key. The 006 endpoints gain an
  `email` object (additive). Mentions and assignments can be turned off for email (spec
  Clarifications) but stay always on in the app.

## R12. Delivery log and retention

- **Decision:** `email_delivery` doubles as the send ledger (R4) and the log (FR-030). The daily
  cleanup (`17 3 * * *`, 006) also deletes rows older than 30 days in chunks of 500.
- **Constitution:** MINOR amendment to 2.2.0: XIII "Retention" gains "delivery logs are kept for
  30 days"; the Sync Impact Report records it.

## R13. Audit actions

- **Decision:** `0006` rebuilds `audit_log_entry` to add `email.*` actions and the `email` target
  type (SQLite can't alter a CHECK): create the new table, copy rows, drop, rename, recreate the
  two indexes, under `PRAGMA defer_foreign_keys = on`. A migration test checks counts and values.

## R14. Testing

- **Server (workerd):** adapters against `fetchMock` fixtures for success, each permanent and
  temporary error, and Retry-After; schedule math across DST; the scan claim under two concurrent
  consumers; send retries and the final failure; email turned off mid-run; empty digests;
  membership and type filters; unsubscribe tokens (valid, tampered, other user); budgets and the
  isolation matrix for every endpoint; retention.
- **Web (jsdom):** Admin → Email states, the digest section, the extended settings table, the
  unsubscribe page.
- **E2E:** a tiny fake provider (`apps/web/e2e/fake-email.ts`, Node `http`) started with the e2e
  web server, speaking Resend's `POST /emails`, with `EMAIL_API_BASE_URL` pointing at it. The tests
  set up email in Admin, trigger a scan through `--test-scheduled`, read the captured email, follow
  its link and its unsubscribe link. Axe on the new screens; keyboard flows.
