---
description: "Task list for feature 012: outbound webhooks"
---

# Tasks: Outbound Webhooks

**Input**: plan.md, spec.md, research.md (R1–R16), data-model.md, contracts/http-api.md.

**Tests:**
- Tests are required (constitution XI). They are unit and integration tests only; there is no
  E2E (owner, 2026-11-30).
- Each story adds `expectBudget` tests for the endpoints it adds.
- Each story copies its endpoint rows into the living contract.
- New routes go into `PLUGIN_ROUTE_SCOPES` and into budget coverage.
- New audited actions go into the audit completeness test.

## Phase 1: Setup

- [x] T001 [P] Copy the 012 shapes, paths and error codes into
  `specs/001-…/contracts/http-api.md`, replacing the 011 plugin-ID installation paths. Add
  Webhook and Signing secret to `GLOSSARY.md`.
- [x] T002 [P] Create `plugins/webhooks` from the sample: package, wrangler, tsconfig, vitest,
  README and manifest stub. Then wire it in:
  - add the `PLUGIN_WEBHOOKS` service binding to `apps/server/wrangler.jsonc` and the registry;
  - add the aux Worker to `apps/server/vitest.config.ts`;
  - add it to the `scripts/dev.ts` multi-config, the `ci.yml` tests and dry-run bundle, and the
    `deploy.yml` plugin list.

## Phase 2: Foundational

- [x] T003 [P] `packages/shared`:
  - retry policies, auto-disable and instance constants (data-model.md);
  - the `events:read` scope;
  - `checkOutboundUrl` (R7), with a test per refused range and notation and the allowed cases;
  - catalog additions (R13): `depth`, `fromColumnId`, `fromPriority`, with derivation tests.
- [x] T004 [P] `packages/plugin-kit`:
  - the manifest gains `instances`, `delivery.retries`, `generated` on secret fields, and `"*"`
    as an outbound host (only with a `url` setting);
  - the protocol gains `delivery.test`, and `attempt` goes up to 8;
  - re-export `checkOutboundUrl`;
  - the harness accepts `test`;
  - tests for all of the above.
- [x] T005 Migration `0010_webhooks.sql` (data-model.md), then `db:types` and a migration test
  (rows copied, new columns). The audit slice test covers the new actions.
- [x] T006 Record `depth` on `task.created` changes in the tasks repository and test it.

## Phase 3: Plugin system additions (US1, US3)

- [x] T007 [US1] Multi-instance install with a shared robot (R1, R2), and installation-addressed
  routes (R15): `name`, `events` and `projectIds` validated, plus the limit and once rules.
  - Generated secrets come back once, and regenerate works (R6).
  - `url` settings go through the guard and give `UNSAFE_URL`.
  - Members and Viewers don't see URLs.
  - Uninstall keeps the robot while siblings live.
  - Write the tests first: roles, isolation, budgets and audit.
- [x] T008 [US2] Fan-out filters (R3): `projectId` on candidates; `events`, `project_ids` and
  disabled conditions in the insert; `max_attempts` from the registry. Test each filter, the
  whole-workspace-only rule for `project.created`, and that disabled installations get nothing.
- [x] T009 [US3] Per-policy retries and auto-disable (R4, R5):
  - `claimDueDeliveries` and `recordOutcomes` use `max_attempts`;
  - the failure counter (tests and core-caused failures excluded);
  - disabling at 5, which fails pending deliveries with "Disabled";
  - the admin email (R16);
  - disable and enable routes;
  - the creator-left rule in `removeMember` (R14).

  Tests cover the extended schedule, the standard one, the counter, the email (fake sender),
  enabling and creator-left.

## Phase 4: Event details, tests, redelivery (US2, US4)

- [x] T010 [US2] `GET /api/plugin/events/{eventId}` (R8):
  - only events this installation was sent;
  - fields per scope;
  - English summary from the server catalogue;
  - link.

  Tests cover each of the five events, plus scope narrowing, another workspace or installation,
  and the budget.
- [x] T011 [US4] Test deliveries (R9): the route calls the plugin within the request, logs a
  `test` row, and leaves the counter alone. Redeliver any finished delivery, and redeliver all
  failed (R10). Write tests.

## Phase 5: The webhooks plugin (US2) 🎯 MVP

- [x] T012 [US2] `plugins/webhooks/src`:
  - the manifest (R11);
  - `payload.ts` (schema and example);
  - the builder, signing and send (guard, manual redirects, 10 s timeout);
  - the IDs-only fallback on 404.

  Harness tests cover each event's payload, the signature, the truncated comment, refused
  URLs, a 3xx/500/timeout throwing, the test event, and a details read that hits 404, 429 or
  500.
- [x] T013 [US2] Core end-to-end tests with the webhooks Worker in-process: change, outbox,
  queue, plugin, event details read, then a stub receiver. Check the signature verifies with the
  secret, filters work end to end, retries give a new timestamp with the same ID, and
  auto-disable runs after 5 failed deliveries. Add a coverage threshold for the plugin.

## Phase 6: Contract and docs (US5)

- [x] T014 [US5] Add the payload schema and headers to the reference generator
  (`webhook-payload.json`), then regenerate. Update `docs/plugins/GUIDE.md` (multi-instance,
  retry policies, disable, `events:read`, test deliveries, generated secrets, `"*"` hosts). Write
  `docs/webhooks.md` for receivers (signature sample, tolerance, retries, auto-disable,
  guarantees, SSRF, Tunnel). Update the self-hosting docs and MANUAL.

## Phase 7: Web

- [x] T015 The Plugins page:
  - multi-instance cards: the list, "Add webhook", and the dialog with name, settings, events
    and projects;
  - the secret shown once, with copy;
  - regenerate with confirmation;
  - Send test event, with the inline result;
  - Turn on/off, with the status and reason;
  - delete with confirmation;
  - the installation-addressed API client;
  - the delivery log with "Test" and "Redeliver".

  Add the i18n keys matching spec Communication, run `i18next-cli types`, and write jsdom tests.

## Phase 8: Polish

- [x] T016 Full gates: `pnpm check`, `typecheck`, `build`, `openapi:check`, `i18n:check`,
  `plugins:docs:check` and `test`. Run reviewers per file group and fix what they find. Record the
  decisions made while building in the spec.

## Dependencies

- Phase 2 comes before everything else.
- T007 comes before T008–T011.
- T010 comes before T012 and T013.
- T012 comes before T013 and T014.
- T015 needs T007, T009 and T011.
