# Implementation Plan: Notifications, Inbox and My Tasks

**Branch**: `006-notifications` | **Date**: 2026-11-28 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/006-notifications/spec.md`

## Summary

Feature 006 tells people when work needs them: following, an inbox with a live bell, per-type
settings, and a "My tasks" view.

- **Notifications come from the outbox.** Every change already lands in `change_event` in the same
  batch (003). After a write commits, the request sends a wake-up to a new Queue; the consumer
  drains undelivered events, applies the fan-out rules, merges bursts, and marks the events
  delivered in the same batch, which makes processing exactly once (research R1, R2, R4, R5).
- **A Cron sweep** re-enqueues stalled work every minute; a daily cron enforces the 30-day
  retention (R9, R10).
- **Live:** the existing per-person `UserChannel` gains `NOTIFICATIONS_CHANGED` and
  `MY_TASKS_CHANGED` (R8).
- **Access** is a membership filter at read time, so leaving a workspace hides its notifications
  and rejoining doesn't bring them back (R6).
- **No new dependencies.** New platform resources: the `ppm-events` queue, its dead-letter queue,
  and two Cron Triggers.

## Decisions Recorded (2026-11-28)

- **Wake-up messages, outbox read by the consumer** instead of one Queue message per event: some
  events are written inside SQL and the request doesn't know their IDs (R1). Recorded as a
  partial deviation from IV's wording; 011 builds per-plugin delivery on the same drain.
- **`delivered_at` = processed by in-core subscribers**, claimed atomically with the effects (R2).
- **History isn't replayed:** migration `0005` marks existing events delivered and backfills
  follows for open tasks (R3).
- **004 payloads extended:** `comment.created` gains `mentionIds`, `comment.edited` gains
  `addedMentionIds`, `task.created` gains `assigneeIds` (R4).
- **Deep links** use a new timeline parameter `through=<sequence>` (R7).
- **Constitution MINOR 2.1.0:** `TODO(RETENTION_PERIODS)` becomes 30 days for notifications;
  delivery logs are left to 007 (R10).

## Technical Context

**Language/Version**: TypeScript 7.0, as in 001–005.

**Primary Dependencies**: as in 005 (React 19, TanStack Router and Query, Tailwind 4, Base UI,
i18next, lucide-react, Hono with `@hono/zod-openapi`, better-auth, Kysely, partysocket). No new
packages.

**Storage**: D1. Migration `0005_notifications.sql` adds `task_follow`, `notification`,
`notification_event`, `notification_setting`, marks existing events delivered and backfills
follows ([data-model.md](./data-model.md)). The browser keeps the "Unread only" choice in
`localStorage`.

**Jobs**: Queue `ppm-events` (producer binding `EVENTS`, consumer in the same Worker) with DLQ
`ppm-events-dlq`; Cron Triggers `* * * * *` and `17 3 * * *` (R9).

**Testing**: Vitest in workerd (real D1, Durable Objects and Queue binding) for the server, Vitest
in jsdom for the web app, Playwright in three browsers, axe; as in 005 (R15).

**Target Platform**: Cloudflare Workers (Paid plan, as the constitution requires); current
Chromium, Firefox and Safari, 320 px and up.

**Project Type**: web application; one Worker serves the SPA, the API, the Queue consumer and the
scheduled handler.

**Performance Goals**: bell correct on load; inbox and My tasks first entries within 1 s at the
spec's size; notifications on screen within 5 s of the change; own read/follow actions at 0.1 s
(optimistic).

**Constraints**: per-endpoint D1 budgets (spec), asserted by tests; 003/004 write budgets
unchanged; `max_batch_timeout: 0` to stay inside 5 s; no comment text in events or
notifications; WCAG 2.2 AA; no new dependencies.

**Scale/Scope**: 50 followers per task, 5,000 notifications per person per 30 days, 1,000 open
assigned tasks; 10 new endpoints, 1 changed; 2 live messages; 2 new pages, 1 new settings section,
about 7 new components.

## Constitution Check

*GATE: passed before Phase 0 and re-checked after Phase 1 against constitution 2.0.0.*

| # | Principle | Status | How this plan complies |
|---|---|---|---|
| I | Built for Workers | ✅ | Queue + Cron for jobs (cron only enqueues); `UserChannel` holds no data of record; bindings behind the existing ports pattern (`ports/` gains `jobs.ts` for the Queue send) |
| II | One D1 database | ✅ | Four tables by a forward-only migration; every write in one `batch()`; cleanup in bounded chunks |
| III | One API contract | ✅ | Ten `@hono/zod-openapi` routes copied into 001's living contract first; OpenAPI snapshot updated |
| IV | Plugins and event hooks | ⚠️ partial (justified) | Outbox drained through a Queue with a scheduled sweep, retries and a DLQ; follow/unfollow recorded in the same batch. The Queue message is a wake-up, not the event (Complexity Tracking) |
| V | Plugin reference | ✅ | New actions and payload fields documented in data-model.md for 011's generated reference |
| VI | Workspace isolation | ✅ | `workspace_id` on every new tenant row; inbox scoped by recipient plus membership; foreign notification IDs return `NOT_FOUND`; every endpoint in the isolation matrix |
| VII | Identity | ✅ | Deactivated accounts and non-members get nothing (FR-010) |
| VIII | Data model first | ✅ | Data model written before code; CHECKs on kinds, reasons, states and types; epoch-ms times; `newId()` IDs |
| IX | AI through MCP | Deferred | Every action is an API endpoint; MCP wraps them in 013 |
| X | Scale within one database | ✅ | Spec size and budgets; indexed keyset paging; fan-out off the request path; unread count from a partial index |
| XI | Tests are part of done | ✅ | R15, including change → outbox → Queue → consumer → push end to end, retries and DLQ; e2e for every flow |
| XII | Task hierarchy | ✅ | Descendants archived with a parent notify their own followers; following doesn't cascade; My tasks shows ancestor chains |
| XIII | Communication | ✅ | This feature implements "Staying in the loop" (in-app part); every Communication row is a catalogue key; glossary gains Follow, Notification, Inbox, My tasks; retention period set |
| XIV | Webhooks | N/A | 012 |
| XV | Search | N/A | "My tasks" is the built-in view the decision log asked for; no search here |
| XVI | Workflow templates | ✅ | "Open" uses status categories, never column names |
| XVII | Reuse before building | ✅ | Reuses `change_event`, `UserChannel`, `pushToUser`, the 004 sentence builder, 005 list rows and Base UI `Switch`. No general-purpose custom module |
| Platform | Constraints | ✅ | New resources (2 queues, 2 crons) are documented in `docs/self-hosting.md` and `MANUAL.md`; no new secrets |

**Gate result: PASS**, with one partial in Complexity Tracking.

### Custom modules (constitution XVII)

| Module | Size | Justification |
|---|---|---|
| `jobs/outbox-drain.ts` | about 150 lines | Claim, run subscribers, mark delivered (R1, R2); product-specific |
| `notifications/fan-out.ts` | about 150 lines | The R4 rule table as a pure function |
| `repositories/notifications.ts` | about 250 lines | Merge upserts, inbox pages, read states, settings |
| `repositories/my-tasks.ts` | about 80 lines | One scoped query (R13) |

None are general-purpose; no library fits a product's own fan-out rules.

## Project Structure

### Documentation (this feature)

```text
specs/006-notifications/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R15
├── data-model.md        # task_follow, notification, notification_event, notification_setting
├── quickstart.md        # validation scenarios and deployment check
├── contracts/
│   ├── http-api.md      # copied into 001's living contract
│   ├── live-channel.md  # copied into 001's live-channel.md
│   └── ui-contract.md
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (files this feature touches)

```text
packages/shared/src/
├── notifications.ts                    # reasons, kinds, setting types, merge window constants (new)
├── projects.ts                         # CHANGE_ACTIONS gains task.followed / task.unfollowed
└── live.ts                             # NOTIFICATIONS_CHANGED, MY_TASKS_CHANGED

apps/server/
├── wrangler.jsonc                      # queue producer/consumer, DLQ, crons
├── migrations/0005_notifications.sql   # (new)
├── src/db/types.ts                     # regenerated
├── src/index.ts                        # queue() and scheduled() handlers
├── src/ports/jobs.ts                   # Queue send behind a port (new)
├── src/jobs/outbox-drain.ts            # (new)
├── src/jobs/retention.ts               # (new)
├── src/notifications/fan-out.ts        # (new)
├── src/repositories/notifications.ts   # (new)
├── src/repositories/follows.ts         # (new)
├── src/repositories/my-tasks.ts        # (new)
├── src/repositories/comments.ts        # mentionIds / addedMentionIds in payloads
├── src/repositories/tasks.ts           # assigneeIds on create; `following` in TASK_SELECT
├── src/repositories/timeline.ts        # `through`; exclude follow actions
├── src/http/after-commit.ts            # one helper: wake the drain after a write (new)
├── src/routes/notifications.ts         # /me/notifications*, settings (new)
├── src/routes/tasks.ts                 # follow routes, my-tasks
└── test/                               # drain, fan-out, merge, retention, budgets, isolation, queue e2e

apps/web/src/
├── components/notifications/           # BellButton, InboxList, InboxEntry, NotificationSettings (new)
├── components/tasks/FollowButton.tsx, MyTasksList.tsx   # (new)
├── components/shell/Sidebar.tsx        # bell, My tasks link
├── components/tasks/Timeline.tsx       # highlight + through
├── routes/_app/inbox.tsx               # (new)
├── routes/_app/workspace/$id/my-tasks.tsx   # (new)
├── routes/_app/profile.tsx             # Notifications section
├── lib/notifications.ts, lib/my-tasks.ts    # queries and sentences (new)
├── lib/live.ts                         # the two new messages
├── i18n/en.json                        # Communication rows
└── test/, e2e/notifications.spec.ts, e2e/my-tasks.spec.ts

docs/self-hosting.md, MANUAL.md, GLOSSARY.md, .specify/memory/constitution.md (2.1.0)
```

**Structure Decision**: the same monorepo and Worker; no new packages or Workers.

## Phases (handed to `/speckit-tasks`)

1. **Setup:** contracts copied into 001's living docs; wrangler queues and crons; constitution
   2.1.0; glossary terms.
2. **Foundation (blocks all stories):**
   - shared constants and live messages;
   - migration `0005` with the delivered-mark and follow backfill, regenerated types;
   - the 004/005 payload additions;
   - the jobs port, after-commit wake-up, outbox drain with the claim, the queue and scheduled
     handlers, with tests (exactly once, retry, history not replayed);
   - the fan-out function with its rule-table tests; the merge upsert with race tests;
   - catalogue keys for every Communication row.
3. **US1 mentions and assignments (P1)** and **US2 following (P1):** direct and update
   deliveries; follow routes and `following`; FollowButton.
4. **US3 inbox (P1):** inbox endpoints, read states, the page, sentences, `through` and highlight.
   **US1–US3 together are the MVP.**
5. **US4 live (P2):** pushes from the consumer and read-state routes; client handling.
6. **US5 My tasks (P2):** endpoint, page, sidebar link, `MY_TASKS_CHANGED`.
7. **US6 settings (P3):** endpoints and the profile section; fan-out honours them.
8. **Polish:** retention job; isolation matrix and budgets for every endpoint; axe; keyboard
   e2e; self-hosting docs and MANUAL; quickstart run; full gates; reviewers.

## Risks

| Risk | Mitigation |
|---|---|
| The first drain notifies people about all past history | `0005` marks existing events delivered (R3); a test seeds pre-migration events and asserts no notifications |
| Two consumers process the same events, duplicating notifications | Atomic claim guarding every effect (R2); `max_concurrency: 1`; a test runs two drains concurrently |
| Queue batching delays notifications past 5 s | `max_batch_timeout: 0` (R9); a server test and an e2e assert the 5 s target |
| Self-hosters deploy without creating the queues | Deploy fails loudly; `docs/self-hosting.md` lists the commands before `wrangler deploy` |
| Notifications leak across workspaces or after removal | Recipient + membership filter on every read (R6); isolation matrix covers every endpoint and the rejoin case |
| A deleted comment's text reaches the inbox | Excerpts read `comment.body`, null once deleted; test reads the inbox after a delete |
| Burst merging feels wrong in practice | Constants in `packages/shared/src/notifications.ts`; quickstart scenario 3 checks it by hand |

## Complexity Tracking

| Exception or deferral | Why it's needed | Simpler alternative rejected because |
|---|---|---|
| IV: the Queue carries a wake-up message and the consumer reads `change_event`, instead of the dispatcher sending each event | Subtree archive events are generated inside one SQL statement (004 R3), so the request doesn't know their IDs; reading the outbox in the consumer covers every writer | Reading the new IDs in the request adds a query to every write and breaks the 003/004 budgets; one message per event would also need that read |
| IX's MCP tools for notifications deferred | The MCP server is its own feature (013) | Every action is already an API endpoint |
