# Cloudflare platform facts (docs check, 2026-11-27)

These facts back the limits in `constitution-draft.md`. Two read-only agents checked them against the official docs on 2026-11-27. Their fetch tool summarizes pages through a small model, so treat numbers as paraphrased and **recheck exact values on the linked page before relying on them**. ⚠️ marks items that were only partly confirmed.

All paths are under `https://developers.cloudflare.com` unless a full URL is given.

## D1

### Behavior

| Fact | Detail | Source |
|---|---|---|
| No row-level security | Not mentioned anywhere. Cloudflare's SaaS guidance is row-level isolation in app code, or a separate database per customer. | `/use-cases/saas/data-isolation/` |
| Transactions | `batch()` statements "are SQL transactions": a failure rolls back the whole batch. D1 otherwise auto-commits. There is no documented support for interactive `BEGIN/COMMIT`. | `/d1/worker-api/d1-database/` |
| Extensions | FTS5 (including `fts5vocab`), JSON and math functions. The docs call this "a subset of SQLite extensions". | `/d1/sql-api/sql-statements/` |
| Concurrency | Each database is single-threaded, so throughput depends on how long queries take. There is no published queries-per-second figure. Up to 6 simultaneous connections per Worker invocation. | `/d1/platform/limits/` |
| Read replication | Still **public beta** (changelog Apr 2025, no GA entry found). Uses the Sessions API with bookmarks. All writes go to the primary. | `/d1/best-practices/read-replication/` |
| Migrations | `wrangler d1 migrations create / list / apply`, tracked in the `d1_migrations` table. `migrations_pattern` was added in May 2026. | `/d1/reference/migrations/` |
| Time Travel | Restore to any point in the last 30 days (Paid) or 7 days (Free). Restoring overwrites in place. | `/d1/reference/time-travel/` |
| Deleted databases | Can be undeleted within 7 days (Oct 2026). | D1 changelog |

### Limits

| Limit | Free | Paid |
|---|---|---|
| Database size | 500 MB | 10 GB |
| Databases per account | 10 | 1,000,000 |
| Storage per account | 5 GB | 1 TB |
| Row / string / BLOB size | 2 MB | 2 MB |
| SQL statement length | 100 KB | 100 KB |
| Bound parameters per query | 100 | 100 |
| Queries per Worker invocation (`batch()` counts as 1) | 50 | 1,000 |
| Max query or batch duration | 30 s | 30 s |
| LIKE / GLOB pattern length | 50 bytes | 50 bytes |
| Query result size (enforced from 2026-11-04) | 50 MB | 50 MB |

Source: `/d1/platform/limits/`.

### Pricing (Paid)

| Item | Included | Then |
|---|---|---|
| Rows read | 25 billion / month | $0.001 per million |
| Rows written | 50 million / month | $1.00 per million |
| Storage | 5 GB | $0.75 per GB-month |

Rows are counted as rows scanned. Source: `/d1/platform/pricing/`.

## Durable Objects

| Fact | Detail | Source |
|---|---|---|
| WebSocket Hibernation | Up to 32,768 connections per object. Received messages up to 32 MiB. | `/durable-objects/best-practices/websockets/` , `/durable-objects/platform/limits/` |
| Throughput | Soft limit of about 1,000 requests per second per object. Shard by natural boundary, never one global object. | `/durable-objects/best-practices/rules-of-durable-objects/` |
| Addressing | `idFromName`. Jurisdictions `eu`, `us`, `fedramp`. Location hints are best-effort. | `/durable-objects/reference/data-location/` |

## Workers runtime

| Fact | Detail | Source |
|---|---|---|
| CPU time | Free: 10 ms. Paid: 30 s by default, configurable up to 5 min. | `/workers/platform/limits/` |
| Memory | 128 MB per isolate | `/workers/platform/limits/` |
| Subrequests per invocation | Free 50, Paid 10,000 | `/workers/platform/limits/` |
| Startup | Global scope must run within 1 s | `/workers/platform/limits/` |
| Script size | 64 MiB uncompressed | `/workers/platform/limits/` |
| Node compatibility | On by default from compatibility date 2026-08-04 | `/workers/runtime-apis/nodejs/` |
| TCP sockets | `connect()` from `cloudflare:sockets`. Port 25 blocked, and private IPs and localhost blocked. | `/workers/runtime-apis/tcp-sockets/` |
| SPA routing | `not_found_handling = "single-page-application"`. Browser navigations skip the Worker unless `run_worker_first` matches (e.g. `/api/*`). | `/workers/static-assets/routing/single-page-application/` |
| Service bindings | Worker-to-Worker RPC with no extra cost or latency. Max 32 Worker invocations per request. | `/workers/runtime-apis/bindings/service-bindings/` |

## Queues, Cron Triggers, Workflows

| Fact | Detail | Source |
|---|---|---|
| Queue delivery | At least once. Default 3 retries, max 100. A dead-letter queue is available. | `/queues/reference/delivery-guarantees/` , `/queues/configuration/batching-retries/` |
| Queue messages | 128 KB per message. Batches of up to 100 messages. Retention up to 14 days (24 h on Free). | `/queues/platform/limits/` |
| Queue throughput | 5,000 messages per second per queue. Consumers get 15 min wall time and up to 5 min CPU. | `/queues/platform/limits/` |
| Outbox | No documented transactional link between a D1 write and a Queue send. Build an outbox table plus a drain step. | ⚠️ not documented either way |
| Cron Triggers | Free: 5 per account. Paid: 1,000 per account. 15 min wall time per run. Times are UTC. | `/workers/configuration/cron-triggers/` |
| Workflows | Durable steps with retries, `step.sleep`, and `waitForEvent`. Paid: 25,000 steps, 1 GB state. Whether Workflows is GA was not stated. | `/workflows/reference/limits/` |

## R2, email, testing

| Fact | Detail | Source |
|---|---|---|
| R2 S3 API | A subset of the S3 API: no tagging, versioning or ACLs. Presigned URLs support GET, HEAD, PUT and DELETE (not POST), work only on the S3 endpoint (not custom domains), and expire after at most 7 days. | `/r2/api/s3/api/` , `/r2/api/s3/presigned-urls/` |
| R2 sizes | Single PUT up to 5 GiB. Objects up to 5 TiB. 1 write per second per key. | `/r2/platform/limits/` |
| Email Service | Sending is in **beta**. The Free plan can send only to verified addresses. The sending domain must be onboarded and on Cloudflare DNS. A binding, REST and SMTP (port 465) are available. | `/email-service/` |
| Inbound email | Not verified in this check. | — |
| Testing | `@cloudflare/vitest-plugin` replaces `@cloudflare/vitest-pool-workers` and needs Vitest 4.1 or later. Storage is isolated per test file. Use `applyD1Migrations()` to set up D1 in tests. | `/workers/testing/vitest-integration/` |

## better-auth on Workers

| Fact | Detail | Source |
|---|---|---|
| Support | There is an official Cloudflare guide. D1 works through the Kysely or Drizzle adapters. | https://better-auth.com/docs/guides/cloudflare |
| Password hashing | scrypt by default. The docs give no guidance on Workers CPU limits, so benchmark it. | https://better-auth.com/docs/authentication/email-password |
| Plugins | 2FA, passkey, SSO (OIDC + SAML), SCIM, organization, API key, device authorization, MCP, and OAuth 2.1 provider | https://better-auth.com/docs/llms.txt |
| Workers notes | Set `ipAddressHeaders: ["cf-connecting-ip"]`. Pass `waitUntil` as the background-task handler. KV is not suitable as secondary storage. | Cloudflare guide above |
