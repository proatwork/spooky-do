# Implementation Plan: Email Digests

**Branch**: `007-email` | **Date**: 2026-11-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/007-email/spec.md`

## Summary

Feature 007 sends each person a daily or weekly email digest of their unread notifications,
through Resend or Postmark set up by a deployment admin.

- **Scheduling:** each person has a stored time zone and a precomputed next due time
  (`digestDueAt`). The existing minute cron enqueues a scan every 5 minutes; the scan claims due
  people by inserting a pending delivery row, unique per person and period, and advancing their
  due time in one batch (research R3, R4).
- **Sending:** a new queue, `ppm-email`, carries one message per digest. The consumer builds the
  digest at send time from 006's notifications, renders text and HTML, and sends through a
  provider adapter; temporary failures retry with growing delays, permanent ones fail at once
  (R1, R5, R7, R9).
- **Same words as the inbox:** the sentence builders move into `packages/shared`, and the server
  renders with the web catalogue (R8).
- **Setup and log:** Admin → Email stores an encrypted key, requires a passing test before email
  can be turned on, and shows the delivery log, kept 30 days (R2, R12).
- **Unsubscribe:** signed, non-expiring tokens; RFC 8058 one-click headers plus a confirmation page
  (R10).
- **No new dependencies.** New platform resources: the `ppm-email` queue and its DLQ.

## Decisions Recorded (2026-11-29)

- **Per-type email choice** in a new `notification_email_setting` table (R11).
- **Sentence builders shared**; the server reads the web catalogue (R8).
- **Postmark has no idempotency key**: a crash between send and record can duplicate one email
  (R6), accepted.
- **Audit table rebuilt** to add `email.*` actions (R13).
- **Constitution MINOR 2.2.0:** delivery logs are kept for 30 days (R12).

## Technical Context

**Language/Version**: TypeScript 7.0, as in 001–006.

**Primary Dependencies**: as in 006. No new packages; providers are called with `fetch`.

**Storage**: D1. Migration `0006_email.sql` adds `email_setup`, `notification_email_setting`,
`email_delivery`, three `user` columns, and rebuilds `audit_log_entry`
([data-model.md](./data-model.md)).

**Jobs**: Queue `ppm-email` (producer `EMAIL_QUEUE`, consumer in the same Worker, DLQ
`ppm-email-dlq`); the existing `* * * * *` cron enqueues a scan every 5th minute; the existing
daily cron adds delivery-log retention.

**Testing**: Vitest in workerd with `fetchMock` for provider calls; Vitest in jsdom; Playwright in
three browsers with a local fake provider; axe (R14).

**Target Platform**: Cloudflare Workers (Paid plan); current Chromium, Firefox and Safari.

**Project Type**: web application; one Worker serves the SPA, API, both queue consumers and the
scheduled handler.

**Performance Goals**: 5,000 digests due at the same 08:00 sent by 08:15; settings optimistic at
0.1 s; endpoint budgets per the spec.

**Constraints**: provider rate limits (Resend 10 requests/s); per-endpoint D1 budgets asserted by
tests; no addresses, keys or digest contents in logs (FR-034); WCAG 2.2 AA.

**Scale/Scope**: 11 new endpoints, 2 extended; 1 new Admin page, 1 profile section, 1 settings
column, 1 public page; 2 email templates.

## Constitution Check

*GATE: passed before Phase 0 and re-checked after Phase 1 against constitution 2.1.0.*

| # | Principle | Status | How this plan complies |
|---|---|---|---|
| I | Built for Workers | ✅ | `fetch` to HTTP email APIs (the table's "HTTP email API" row); Queue for sends; the cron only enqueues; no Node-only libraries |
| II | One D1 database | ✅ | Forward-only `0006`; claims in one `batch()`; retention in bounded chunks |
| III | One API contract | ✅ | Routes copied into 001's living contract first; OpenAPI snapshot updated |
| IV | Plugins and event hooks | N/A | Digests read notifications; no new change actions |
| V | Plugin reference | N/A | No new events |
| VI | Workspace isolation | ✅ | Digests apply 006's membership filter; settings scoped to the caller; setup and log deployment-admin only; all in the isolation matrix |
| VII | Identity | ✅ | Deactivated people get nothing; account emails untouched (owner) |
| VIII | Data model first | ✅ | CHECKs on providers, frequencies, types, statuses; the enable-after-test CHECK |
| IX | AI through MCP | Deferred | Every action is an endpoint (013) |
| X | Scale within one database | ✅ | Indexed due-time scan; claims of 100; budgets per endpoint |
| XI | Tests are part of done | ✅ | R14, including the scan → queue → send path, retries, DST, and an e2e through a fake provider |
| XII | Task hierarchy | N/A | |
| XIII | Communication | ✅ | Implements "Daily or weekly digests" and per-type email choice; every Communication row is a catalogue key; glossary gains Digest, Email setup, Delivery log; delivery-log retention set |
| XIV | Webhooks | N/A | 012 |
| XVII | Reuse before building | ✅ | Reuses the email port, secrets, audit, Admin forms, 006's inbox query and sentences; custom modules below |
| Platform | Email | ✅ | No Cloudflare email; configured in the app; encrypted credentials; "Send test email" |

**Gate result: PASS.**

### Custom modules (constitution XVII)

| Module | Size | Justification |
|---|---|---|
| `email/resend.ts`, `email/postmark.ts` | about 60 lines each | One `fetch` and an error map each; SDKs add nothing |
| `packages/shared/src/digest-schedule.ts` | about 40 lines | Next local 08:00 with `Intl`; a date library for one function isn't worth a dependency |
| `email/digest.ts` | about 120 lines | The two parts of one email |
| `jobs/digests.ts` | about 150 lines | Scan and send handlers |
| `lib/unsubscribe-token.ts` | about 30 lines | HMAC with WebCrypto |

## Project Structure

### Documentation (this feature)

```text
specs/007-email/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R14
├── provider-notes.md    # Resend and Postmark facts with sources
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── http-api.md      # copied into 001's living contract
│   └── ui-contract.md
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (files this feature touches)

```text
packages/shared/src/
├── email.ts                     # providers, frequencies, types, limits (new)
├── digest-schedule.ts           # nextDigestDue, periodKey (new)
└── sentences.ts                 # moved from apps/web/src/lib/timeline.ts and notifications.ts (new)

apps/server/
├── wrangler.jsonc               # ppm-email queue + DLQ
├── migrations/0006_email.sql    # (new)
├── src/db/types.ts              # regenerated
├── src/ports/email.ts           # send result, errors, headers, emailSenderFor
├── src/email/{resend,postmark,digest,html}.ts   # (new; html.ts takes escapeHtml from invitation.ts)
├── src/jobs/handlers.ts         # route ppm-email batches; scan every 5th minute; delivery retention
├── src/jobs/digests.ts          # scan and send (new)
├── src/repositories/{email-setup,deliveries,digests,digest-settings}.ts   # (new)
├── src/repositories/notifications.ts   # email settings in get/update
├── src/lib/unsubscribe-token.ts # (new)
├── src/routes/admin/email.ts    # (new)
├── src/routes/me.ts             # /api/me/digest
├── src/routes/notifications.ts  # email settings
├── src/routes/unsubscribe.ts    # (new)
├── src/index.ts                 # CSRF exemption, rate limit, routes
├── src/i18n/en.json             # email.digest.*
└── test/                        # adapters, schedule, scan/send, unsubscribe, budgets, isolation, migration

apps/web/
├── src/lib/{timeline,notifications}.ts  # re-export shared sentences
├── src/lib/email.ts             # admin and digest queries (new)
├── src/routes/_app/admin/email.tsx      # (new)
├── src/routes/unsubscribe/$token.tsx    # (new)
├── src/routes/_app/profile.tsx  # digest section
├── src/components/notifications/NotificationSettings.tsx   # email column
├── src/components/shell/…        # Admin nav entry; time-zone save on first load
├── src/i18n/en.json
└── e2e/{fake-email.ts,email.spec.ts}, playwright.config.ts (fake provider, EMAIL_API_BASE_URL)

docs/self-hosting.md, MANUAL.md, GLOSSARY.md, .specify/memory/constitution.md (2.2.0),
.github/workflows/deploy.yml (create the queues before deploy)
```

**Structure Decision**: the same monorepo and Worker; no new packages or Workers.

## Phases (handed to `/speckit-tasks`)

1. **Setup:** contracts into 001's living docs; wrangler queue; constitution 2.2.0; glossary.
2. **Foundation:** shared constants and schedule math; migration `0006` with the audit rebuild and
   types; shared sentences moved and re-exported; the port, adapters and fake-provider fixtures;
   catalogue keys.
3. **US2 setup (P1):** admin endpoints, test email, enable/disable, audit; Admin → Email page.
4. **US1 digests (P1):** scan, send, retries, digest query and rendering, cron and queue wiring.
   **US1 + US2 are the MVP.**
5. **US3 settings (P2):** digest endpoint, time zone, email column; profile and settings UI.
6. **US4 unsubscribe (P2):** tokens, endpoint, page, headers.
7. **US5 delivery log (P3):** log endpoint and table; retention.
8. **Polish:** isolation matrix and budgets; axe; keyboard e2e; docs, MANUAL, deploy workflow;
   quickstart; full gates; reviewers.

## Risks

| Risk | Mitigation |
|---|---|
| Two digests for one period | Unique `(user_id, period_key)` claim (R4); concurrent-scan test |
| A provider outage drops digests | Retries over about an hour, then `failed` in the log with the reason |
| Rate limits stretch the 08:00 run | Pacing under Resend's 10/s; 429 honours `Retry-After`; a scale test at 5,000 |
| DST bugs send at 07:00 or twice | Schedule tests across zones and transitions |
| Digest wording drifts from the inbox | One shared builder and catalogue (R8); a test compares an inbox sentence with the digest's |
| Leaking addresses or keys in logs | No logging of messages; a test captures console output during a send |
| Mail scanners unsubscribe people | The body link opens a page; only the RFC 8058 POST acts without a click |
| Self-hosters forget the new queue | Deploy fails loudly; docs and the deploy workflow create it |

## Complexity Tracking

| Exception or deferral | Why it's needed | Simpler alternative rejected because |
|---|---|---|
| Server imports the web app's catalogue | The digest must say exactly what the inbox says (FR-016) | A copy drifts; a shared catalogue breaks the web's generated types |
| Postmark sends aren't idempotent | Postmark has no idempotency key | A two-phase ledger still can't close the gap between the provider's accept and our write |
