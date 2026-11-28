# Email provider notes: Resend and Postmark (plain fetch)

Fetched 2026-11-29. Items marked (?) were not confirmed on an official page.

## Resend
Sources: https://resend.com/docs/api-reference/emails/send-email · /api-reference/errors · /api-reference/rate-limit · /dashboard/emails/add-unsubscribe-to-transactional-emails · /dashboard/emails/send-test-emails · /api-reference/domains/list-domains

- `POST https://api.resend.com/emails`, `Authorization: Bearer re_...`, `Content-Type: application/json`.
- Body: `from` (string, required; `"Name <a@dom.tld>"` works), `to` (string or string[], required, max 50), `subject` (required), `html`, `text` (optional; text auto-generated from html if omitted), `headers` (object `{name: value}`), `reply_to`, `cc`, `bcc`, `tags` [{name,value}], `attachments`, `template`.
- Unsubscribe: `headers: { "List-Unsubscribe": "<https://example.com/unsub?t=...>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }`. The docs example shows only `List-Unsubscribe`; the Post header is described in text as required for bulk, and the same `headers` object is assumed to carry it (?). The endpoint must accept POST and return 200/202, and the user must stop receiving mail within 48h. Gmail/Yahoo bulk threshold: >5,000/day.
- Idempotency: request header `Idempotency-Key` (string, max 256 chars, expires after 24h). Same key + different body returns 409 `invalid_idempotent_request`. Same key in flight returns 409 `concurrent_idempotent_requests`.
- Success: 200, `{"id":"49a3999c-0ce1-4ea6-ab68-afcd6dc2e794"}`.
- Error body shape: not shown on the docs page. Expect `{ "name": "...", "message": "...", "statusCode": n }` (? from memory; parse defensively, key off HTTP status and `name`).
- Errors (status / name):
  - Permanent: 400/401 `validation_error` (bad key; sending endpoints give 401 for missing/deleted/inactive key); 401 `missing_api_key`; 401/403 `restricted_api_key`; 403 `suspended_api_key`; 403 `validation_error` (from-domain not verified, or no verified domain so you can only send to your own address); 400 `validation_error` (invalid field, e.g. bad recipient); 422 `missing_required_field`/`invalid_parameter`.
  - Not retryable as-is: 409 `invalid_idempotent_request`, 400 `invalid_idempotency_key`.
  - Retry later: 429 `rate_limit_exceeded`, 409 `concurrent_idempotent_requests`/`resource_locked`, 500 `application_error`, 503 `service_unavailable`/`dns_lookup_failed`.
  - 429 `daily_quota_exceeded` (resets midnight UTC) and `monthly_quota_exceeded` are quota exhaustion, not throttling. Retrying in seconds is pointless, so treat them as "paused" and surface to the admin.
  - Suppressed/bounced recipients are NOT a synchronous API error. The send is accepted and the failure shows up later as a webhook/event (`suppressed`, `bounced`).
- Rate limit: 10 req/s per team (shared across keys), raisable via support. 429 responses carry `ratelimit-limit`, `ratelimit-remaining`, `ratelimit-reset`, `retry-after` (seconds).
- Validate key without sending: `GET https://api.resend.com/domains` (Bearer). Caveat: a send-only ("sending access") restricted key returns 401 `restricted_api_key` here. The docs state this on the errors page. So for a restricted key, a 401 `restricted_api_key` from GET /domains means the key is valid but send-only; 401/400 `validation_error` means invalid. Domain response includes `data[].name`, `status`, `capabilities.sending`, which also lets you check the sender domain is verified (full-access keys only).
- Test mode: no sandbox token. Send to `delivered@resend.dev`, `bounced@resend.dev`, `complained@resend.dev`, `suppressed@resend.dev` (labels like `delivered+x@resend.dev` work except for suppressed). Test sends still count against quota. Before a domain is verified, `from` can be `onboarding@resend.dev` but you can only send to your own account address.

## Postmark
Sources: https://postmarkapp.com/developer/api/email-api · /developer/api/overview · /developer/api/server-api · /developer/api/message-streams-api · https://postmarkapp.com/support/article/1299-how-to-include-a-list-unsubscribe-header · https://postmarkapp.com/support/article/1208-how-to-add-an-unsubscribe-link

- `POST https://api.postmarkapp.com/email`, headers `X-Postmark-Server-Token: <server token>`, `Accept: application/json`, `Content-Type: application/json` (415 if the headers are missing). Header names are case-insensitive.
- Body (PascalCase): `From` (required, max 255; `"Name <a@dom.tld>"`; must be a confirmed Sender Signature or verified domain), `To` (required, comma-separated string, max 50 across To/Cc/Bcc), `Subject` (max 2000), `HtmlBody` / `TextBody` (at least one required), `Headers` (array of `{"Name":"...","Value":"..."}`), `MessageStream` (default `outbound`), `Tag`, `ReplyTo`, `TrackOpens`, `Metadata`.
- Unsubscribe: `"Headers":[{"Name":"List-Unsubscribe","Value":"<mailto:unsub@example.com>, <https://example.com/unsub?t=...>"},{"Name":"List-Unsubscribe-Post","Value":"List-Unsubscribe=One-Click"}]`. Postmark recommends giving both mailto and URL.
- Idempotency: not documented. No idempotency header. De-dupe on our side (e.g. a persisted per-digest sent marker).
- Success: 200, `{"To","SubmittedAt","MessageID":"0a129aee-...","ErrorCode":0,"Message":"OK"}`. MessageID is the id.
- Errors: JSON `{"ErrorCode":n,"Message":"..."}`, with the code also in the `X-PM-ApiErrorCode` response header. HTTP status codes: 401 (ErrorCode 10, bad or missing token), 413 payload too large (10 MB), 415 missing headers, 422 (most send errors, with ErrorCode), 429 rate limit, 500 Postmark error, 503 planned outage.
  - Permanent: 401/code 10; 422 code 300 (invalid email address, no recipients, missing body, limits); 422 code 406 (inactive recipient: hard bounce, spam complaint or manual suppression); 422 codes 412/413 (account pending approval or not approved, can only send to From's domain); 422 code 1235/1236 (stream missing or not sendable); 422 code 1480 (IP not allowed). Unconfirmed sender signature or From-domain error: the specific code is not in the overview table I could retrieve. Treat any 422 as permanent unless it's a known transient (?). Code 400 is a "From" signature error in older docs (?).
  - Temporary: 429, 500, 503, network errors.
- Rate limits: no numeric limit documented. Retry-After: not documented. Use your own exponential backoff and treat 429 as "slow down".
- Validate token without sending: `GET https://api.postmarkapp.com/server` with `X-Postmark-Server-Token` and `Accept: application/json` returns 200 with server info (`ID`, `Name`, ...). 401 means a bad token. It does not tell you whether the sender is confirmed.
- Message streams: `outbound` (default, type Transactional, no unsubscribe required, `UnsubscribeHandlingType: None`) vs `broadcasts` (type Broadcasts). Broadcast streams require unsubscribe management: `Postmark` (default; Postmark adds the one-click headers and link and you CANNOT set your own List-Unsubscribe) or `Custom` (you add the link and headers; requires Postmark support approval of the account). Stream IDs are chosen at creation, so `broadcasts` is only the default name. Unsubscribes and suppressions are per stream.
- Do digests need the broadcast stream? Not stated outright in what I retrieved. Postmark's stance, from the support articles and the search summary: transactional = one-to-one triggered mail, with bulk/marketing belonging on Broadcast. A per-user notification digest is triggered one-to-one, so `outbound` is defensible. If the admin treats it as a recurring subscription, use a Broadcasts stream with Postmark-managed unsubscribe, and our app must honor Postmark's suppression (webhook SubscriptionChange). Unconfirmed policy call (?): confirm with Postmark support or their ToS before shipping digests on `outbound`. Note: if we add our own List-Unsubscribe to a transactional send, Postmark passes it through.
- Test mode: set the token to `POSTMARK_API_TEST`. The request is validated but nothing is delivered (still returns a fake success). It does not check real account state such as sender confirmation (?).

## Cross-cutting recommendations
- Classify: network/5xx/429(rate) -> retry with backoff (honor Resend `retry-after`); 401/403/422/400 -> permanent, mark channel misconfigured; Resend daily/monthly 429 -> pause, don't hot-retry.
- Recipient-level failures (bounce, suppression, complaint) arrive via webhooks, except Postmark 406, which is synchronous.
- Resend gives native idempotency (24h). Postmark does not, so keep our own sent-ledger either way.
