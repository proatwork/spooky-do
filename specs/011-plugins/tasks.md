---
description: "Task list for feature 011: plugins"
---

# Tasks: Plugins

**Input**: plan.md, spec.md, research.md (R1–R13), data-model.md, contracts/http-api.md.

**Tests**: required (constitution XI); unit and integration only (no E2E, owner 2026-11-30). Each
story adds `expectBudget` tests for the endpoints it adds and copies its endpoint rows into the
living contract.

## Phase 1: Setup

- [x] T001 [P] The 011 shapes and error codes go into `specs/001-…/contracts/http-api.md`. Add Plugin, Installation, Event, Delivery and Scope to `GLOSSARY.md`. Change 009's FR-018 note (research R13).
- [x] T002 [P] Platform config in `apps/server/wrangler.jsonc`:
  - the `ppm-plugins` queue, DLQ and consumer;
  - the `PLUGIN_RATE_LIMITER` binding;
  - the `PLUGIN_SAMPLE` service binding (spike done).

  Add `plugins/*` to the workspace (done in the spike), and update the wrangler config test.

## Phase 2: Foundational

- [x] T003 [P] `packages/shared/src/plugins.ts`: the constants (data-model.md) and the scopes. `packages/shared/src/plugin-events.ts`: the catalog (names, versions, status, triggers, zod payloads, examples, scopes) and `deriveEvents(change, ctx)` (research R7). Unit tests cover every derivation row.
- [x] T004 [P] `packages/plugin-kit` (new package): `definePlugin` and the manifest schema (R2), protocol types (R10), `createPlugin`, `apiClient`. Unit tests.
- [x] T005 Migration `0009_plugins.sql`, `db:types`, and a migration test. The 0007 test gets the "through 009" audit slice.
- [x] T006 Registry: `apps/server/src/plugins/registry.ts`. Tests check the registry matches `wrangler.jsonc` both ways, that no plugin config has data or secret bindings (FR-019), and that every manifest is valid.
- [x] T007 Robot users: the `user.robot` field in better-auth options. Robots are excluded from follows and notifications, digests, pickers, members actions, last-admin checks, auto-join and the `assignee:` filter. A test covers each.
- [x] T008 Tokens and principals (R4), the scope map with its classification test (R5), budget wrapping at the entry (R6), the CSRF exemption for bearer requests, and `requestVia` returning plugin. Tests: every route classified; out-of-scope and other-workspace calls refused; an expired, tampered or uninstalled token refused; budgets; rate limit.
- [x] T009 `moveTask` and the re-map worker record `fromCategory` and `category` in `task.moved` changes (R7). Update their tests.

## Phase 3: US1 install (P1)

- [x] T010 [US1] Tests first, then `repositories/plugins.ts` and `routes/plugins.ts`: list; install (creates the robot and member, validates and encrypts settings, writes the audit entry); update settings and approve scopes; uninstall (revokes access, deletes storage and the member, keeps history). Cover roles, isolation and budgets.

## Phase 4: US2 deliveries (P1) 🎯 MVP

- [x] T011 [US2] The drain fan-out: `plugin_delivery` rows go in the drain's batch, and a wake-up goes to `ppm-plugins` (R7).
- [x] T012 [US2] `jobs/plugins.ts`: claim due deliveries, call the plugin with a token and timeout, update rows on the backoff schedule, fail at attempt 5, and wake from the cron. The sample plugin is used end to end: an event arrives, the plugin calls the API with its token, retries, an unavailable plugin, workspace isolation, idempotency keys and sequences.

## Phase 5: US5 contract (P1)

- [x] T013 [US5] `plugin-kit` harness: `deliver`, `runScheduled`, `fakeApi`, `sampleEvent`. The `plugins/sample` template: manifest, Worker, README and harness tests, with its own vitest config in the Workers runtime.
- [x] T014 [US5] `pnpm plugins:docs [--check]` renders `docs/plugins/REFERENCE.md` and `docs/plugins/schemas/*.json` (R11). Add the check to the `check` gate and CI. Write `docs/plugins/GUIDE.md`.

## Phase 6: US3 delivery log (P2)

- [x] T015 [US3] Log, replay and replay-all routes with tests; the 30-day retention in the daily cron.

## Phase 7: US4 schedules and storage (P2)

- [x] T016 [US4] `matchesCron` with unit tests. Scheduled runs: claim, enqueue, call `/scheduled`, with tests.
- [x] T017 [US4] Storage routes with quota guards, plus tests (isolation between installations and plugins, quota, budget).

## Phase 8: Web

- [ ] T018 Workspace → Plugins:
  - list;
  - install dialog with the settings form built from fields;
  - permissions and hosts;
  - uninstall confirmation;
  - "Review new permissions";
  - unavailable state;
  - delivery log with filters, replay and replay all;
  - robot labels ("(Plugin)") in Members and pickers excluded;
  - jsdom tests.

## Phase 9: Polish

- [ ] T019 [P] Deploy plugins before the core in `.github/workflows/deploy.yml`, and create the new queues. Update `docs/self-hosting.md` and `MANUAL.md` (multi-config `wrangler dev`, the sample plugin).
- [ ] T020 [P] Bench: fan out a 10,000-task re-map to 10 installations, and drain it within limits.
- [ ] T021 Full gates and reviewers; fix the findings.
