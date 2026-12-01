---
description: "Task list for feature 014: sharing"
---

# Tasks: Sharing

**Input**: plan.md, spec.md, research.md (R1–R8), data-model.md, contracts/http-api.md.

**Tests:**
- Tests are required (constitution XI). They are unit and integration tests only; there is no
  E2E (owner, 2026-11-30).
- Each new endpoint gets an `expectBudget` test with its literal path.
- New routes go into `PLUGIN_ROUTE_SCOPES` (closed to plugins), the isolation matrix and the
  living contract.
- New audited actions go into the audit completeness test.

## Phase 1: Setup

- [x] T001 [P] Add Public link to `GLOSSARY.md`. The living contract already has the "Sharing
  (feature 014)" section.
- [x] T002 [P] Add the `SHARE_RATE_LIMITER` binding (120 a minute) to `apps/server/wrangler.jsonc`
  and regenerate the worker types (`pnpm --filter @ppm/server types:worker`).

## Phase 2: Foundational

- [x] T003 Migration `0011_sharing.sql` (data-model.md): the project columns, the unique partial
  index, and the audit table rebuilt with three actions and the `project` target. Then:
  - update the `.kysely-codegenrc.json` overrides;
  - run `pnpm db:migrate:local` and `pnpm db:types`;
  - update `AUDIT_ACTIONS`;
  - write a migration test: existing rows kept, new actions accepted, a duplicate hash refused.
- [x] T004 [P] `packages/shared/src/branch-name.ts` (R1) and `task-markdown.ts` (R2), with tests:
  accents, emoji only, other scripts, punctuation runs, the 60-character cut, `]` and backticks
  in titles, empty properties, priority none, and no description.

## Phase 3: US1 Copy a task out of the app (P1)

- [x] T005 [US1] `apps/web/src/lib/clipboard.ts` (R3): `writeClipboard` and `useCopy`. Move
  `InviteLinkNotice` and `InstallationControls` onto `writeClipboard`.
- [x] T006 [US1] Task actions: "Copy link", "Copy as Markdown" and "Copy branch name", for
  everyone who can see the task, with the status line. Add the i18n keys, run `i18next-cli
  types`, and write jsdom tests for the clipboard contents and for a blocked clipboard.

## Phase 4: US2 Link to a comment (P2)

- [x] T007 [US2] The comment menu gets "Copy link" for everyone who can see the task (R4), using a
  shared `taskLink` helper. jsdom test: the copied URL carries `highlight` and `through`, and the
  menu shows for a Viewer.

## Phase 5: US3 Public link, server (P1) 🎯 MVP

- [x] T008 [US3] `repositories/share.ts`: turn on (idempotent), turn off, replace, and read the
  link (decrypt). Audit entries go in the same batch. `ProjectSchema` gains `publicLink`.
- [x] T009 [US3] Routes `GET/PUT/DELETE …/projects/{key}/public-link` and `POST …/replace`, with
  the role checks. Tests:
  - Members and Viewers are refused changes but can read the link;
  - turning it on twice gives one link;
  - replacing kills the old token;
  - an archived project refuses turning it on;
  - the audit entries are written.
- [x] T010 [US3] Public API `routes/share.ts`: the project, status page and task reads (R6), the
  headers, rate limit and CSRF exemption (R7), and mention redaction. Tests:
  - the allowlist: no user IDs, names, emails or comments, checked by scanning the JSON for
    seeded values;
  - an off, replaced, unknown, archived-project or archived-workspace token gets the same 404;
  - restoring the project brings the link back;
  - other projects' and archived tasks give 404;
  - paging and totals;
  - top-level only;
  - the headers;
  - a rate-limited answer;
  - budgets.
- [x] T011 [US3] Classify the new routes in `PLUGIN_ROUTE_SCOPES`, the isolation matrix and budget
  coverage. Regenerate OpenAPI.

## Phase 6: US3 Public link, web

- [x] T012 [US3] Project settings "Public link" section: state, link, "Copy link", and for Admins
  turn on, turn off and replace, each with a confirmation. The project header gets the "Public"
  badge. jsdom tests.
- [x] T013 [US3] Public pages `/share/$token` and `/share/$token/t/$ref`:
  - `PUBLIC_PATHS` and `lib/share.ts`;
  - status groups with "Show more";
  - the task page with its description, parent and subtasks;
  - the dead-link, task-not-found and empty states;
  - `servePage` headers for `/share/*`.

  jsdom tests, plus a server test of the page headers.

## Phase 7: Polish

- [x] T014 Docs: MANUAL (the new binding), `docs/self-hosting.md` (rate limit, what public links
  expose), the audit sentences in the web catalogue.
- [ ] T015 Full gates: `pnpm check`, `typecheck`, `build`, `openapi:check`, `i18n:check`,
  `plugins:docs:check` and the tests. Run reviewers per file group and fix what they find.
  Record the decisions made while building in the spec.

## Dependencies

- T003 comes before T008–T011.
- T004 comes before T006.
- T005 comes before T006, T007 and T012.
- T008 comes before T009 and T010.
- T010 comes before T013.
