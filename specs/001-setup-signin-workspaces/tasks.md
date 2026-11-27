---

description: "Task list for feature 001: deployment setup, sign-in, and workspaces"
---

# Tasks: Deployment Setup, Sign-In, and Workspaces

**Input**: Design documents from `/specs/001-setup-signin-workspaces/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/http-api.md,
contracts/live-channel.md, quickstart.md

**Tests**: REQUIRED. Constitution XI makes tests part of done, and SC-002, SC-006 and SC-007 are
"verified by tests". Workers-runtime tests use Vitest with `@cloudflare/vitest-plugin` against
real D1, R2 and Durable Objects (no database mocking for authorization). Every user flow has a
Playwright test. Within each story, write the tests first and confirm they fail.

**Organization**: tasks are grouped by user story. Story labels keep the spec's numbers. The P2
stories run in the plan's order (US6, then US4, then US5), because the live channel built in US6
is used by US4, US5 and US8.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: the user story the task belongs to (US1–US8)
- `data-model.md Entity.field` citations point at the canonical field rules. Tasks don't repeat
  those rules; they only state additions.

## Path Conventions

- `apps/server/`: the single Worker (Hono API, better-auth, Durable Objects)
- `apps/web/`: the React SPA, built into `apps/web/dist` and served as static assets
- `packages/shared/`: zod schemas and error codes shared by both
- Server tests: `apps/server/test/`. Web unit tests: `apps/web/test/`. Browser tests:
  `apps/web/e2e/`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: monorepo, toolchain, configs and the two phase-1 risk spikes from plan.md.

- [X] T001 Create the root `package.json` (scripts `dev`, `build`, `check`, `typecheck`, `test`, `test:e2e`, `openapi:check`, `i18n:check`, `db:migrate:local`, `db:types`, `e2e:claim-race`), `pnpm-workspace.yaml` and `.npmrc` with `onlyBuiltDependencies` limited to `better-sqlite3` and `@swc/core` and a 7-day minimum release age (research R1)
- [X] T002 [P] Create `tsconfig.base.json` (TypeScript 7.0.x, strict) and per-package `tsconfig.json` files in `apps/server/`, `apps/web/` and `packages/shared/`
- [X] T003 [P] Create `biome.json` (Biome 2.6, one formatter and linter for the repo); the DB import rule is added later in T027
- [X] T004 [P] Create `apps/server/package.json` with the pinned server dependencies from plan.md Technical Context and research R1 (Hono 4.13.19, `@hono/zod-openapi` 1.6, zod 4.6, better-auth 1.7.27, Kysely 0.29.9; dev: Wrangler 4.168, Vitest 4.1, `@cloudflare/vitest-plugin` pinned exact, kysely-codegen 0.20.0, `auth` 1.7.27)
- [X] T005 [P] Create `apps/web/package.json`, `apps/web/vite.config.ts` and `apps/web/index.html` (React 19.3, Vite 8.4, TanStack Router 1.170 with file routes, TanStack Query 5.108, Tailwind 4.3, react-hook-form, i18next, partysocket 1.3.0, react-easy-crop 6.2.5; dev: i18next-cli 1.93.0, Playwright 1.65)
- [X] T006 [P] Create `packages/shared/package.json` and `packages/shared/src/index.ts` (zod 4.6 only)
- [X] T007 Create `apps/server/wrangler.jsonc` with bindings `DB` (D1), `AVATARS` (R2), `USER_CHANNEL` (Durable Object class `UserChannel`, SQLite-backed migration tag), `nodejs_compat`, `assets` per research R13 (`../web/dist`, `ASSETS`, single-page-application, `run_worker_first: ["/api/*","/ws/*"]`) and `secrets.required: ["AUTH_SECRET","SECRETS_KEY"]` (`SETUP_CODE` deliberately optional, research R5)
- [X] T008 Create a minimal Worker entry `apps/server/src/index.ts` (a Hono app answering `GET /api/health`) and the `UserChannel` Durable Object skeleton in `apps/server/src/live/UserChannel.ts`, exported from the entry, so `wrangler dev` and the Vitest Workers pool can boot before Phase 2
- [X] T009 [P] Create `apps/server/.dev.vars.example` documenting `AUTH_SECRET`, `SECRETS_KEY` (32+ random bytes each) and the optional `SETUP_CODE`
- [X] T010 Create `apps/server/vitest.config.ts` (Workers pool via `@cloudflare/vitest-plugin`, per-file storage isolation, coverage thresholds on `src/auth/**` and `src/permissions/**`) and `apps/server/test/setup.ts` that applies the D1 migrations with `applyD1Migrations`
- [X] T011 [P] Create `apps/web/vitest.config.ts` (jsdom) and `apps/web/test/setup.ts`
- [X] T012 [P] Create `apps/web/playwright.config.ts` that starts `wrangler dev` against a fresh local D1 per run with a test `SETUP_CODE`, for Chromium, Firefox and WebKit
- [X] T013 [P] Create `.github/workflows/ci.yml` running install, `check`, `typecheck`, `db:types --verify`, `openapi:check`, `i18n:check`, `test` (with coverage) and `test:e2e`; a self-hosting job that applies every migration to a clean local D1 and runs `wrangler deploy --dry-run`; a placeholder upgrade-from-previous-release job that is skipped until a release exists (constitution II); every action pinned to a commit SHA and a secret-scanning step (constitution Platform Constraints)
- [X] T014 [P] Create `.github/workflows/deploy.yml` (manual dispatch) that runs `wrangler d1 migrations apply DB --remote` and then `wrangler deploy`, so the deploy pipeline applies migrations (constitution II)
- [X] T015 [P] Create `.githooks/pre-commit` running `pnpm check` and a root `prepare` script that sets `core.hooksPath` only inside a git work tree (it must not fail `pnpm install` outside one) (constitution: pre-commit mirrors the CI lint gate; no new dependency)
- [X] T016 [P] Create `GLOSSARY.md` defining deployment, deployment admin, workspace (internally `organization`), member, admin, viewer, invitation (status "revoked" in the UI = `canceled` in storage), setup code, company domain and auto-join (constitution XIII)
- [X] T017 Spike R9 in `apps/server/test/bench/password-hash.test.ts`: measure CPU time and peak memory of better-auth's default scrypt hash and verify in workerd, including 10 concurrent verifies; keep the test in the CI suite with an assertion that one hash stays under 200 ms of CPU, so every release is benchmarked (constitution VII); record the numbers and the decision in `specs/001-setup-signin-workspaces/research.md` R9. Fallback if over 200 ms CPU or near 128 MB: PBKDF2-SHA256 at 100,000 iterations with a format prefix, implemented in T040
- [X] T018 Spike R18 in `apps/server/test/spikes/file-snapshot.test.ts`: confirm `toMatchFileSnapshot` writes and compares files under the Cloudflare Vitest plugin; record the result in `specs/001-setup-signin-workspaces/research.md` R18. Fallback: a Node script `scripts/openapi-check.ts` that loads a Node-safe build of the route definitions, used by T049

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: schema, data access, auth instance, the account-creation gate, permissions, errors,
i18n, audit writer and the web shell. Every story depends on this phase.

**⚠️ CRITICAL**: no user story work can begin until this phase is complete.

### Schema and data access

- [X] T019 Create the Node-safe better-auth config `apps/server/auth.cli.config.ts` (same plugins and additional fields as the runtime instance, no `cloudflare:workers` import) for `auth@1.7.27 generate --adapter kysely --dialect sqlite` (research R16)
- [X] T020 Generate the better-auth tables (including `rateLimit`, data-model.md) into `apps/server/migrations/0001_initial.sql` and, before committing, add the extra columns and `CHECK`s for data-model.md `user.role`, `user.position`, `user.must_change_password`, `user.last_workspace_id`, `user.email` (unique, lowercase), `organization.archived_at`, `organization.archived_by`, `organization.auto_join_enabled`, `organization.auto_join_role`, `member.role`, `member.user_id` (unique with `organization_id`), `member.organization_id`, `invitation.organization_id`, `invitation.inviter_id`, `session.user_id`, `invitation.role`, `invitation.status`, `account.provider_id`/`account.account_id` (unique pair) `session.token` (unique) and `session.impersonated_by`
- [X] T021 Append our own tables to `apps/server/migrations/0001_initial.sql`: data-model.md `deployment_state.id`, `deployment_state.claim_started_at`, `deployment_state.claimed_at`, `deployment_state.claimed_by`; `deployment_settings.id`, `deployment_settings.company_domains`, `deployment_settings.require_company_domains`, `deployment_settings.config_version`; `sign_in_provider.provider`, `sign_in_provider.enabled`, `sign_in_provider.client_secret_enc`, `sign_in_provider.pending_client_id`, `sign_in_provider.pending_client_secret_enc`, `sign_in_provider.pending_microsoft_tenant_id`, `sign_in_provider.microsoft_tenant_id`, `sign_in_provider.last_test_ok`; `login_attempt.email_lower`/`login_attempt.ip` (composite PK); `audit_log_entry.action` (closed `CHECK` list), `audit_log_entry.target_type`, `audit_log_entry.workspace_id`, plus indexes `(at,id)` and `(workspace_id,at,id)` (research R18); seed the `deployment_settings` row with `config_version = 1`
- [X] T022 Create `apps/server/.kysely-codegenrc.json` (overrides: `CHECK` enums as unions, booleans as `0 | 1`) and the `db:types` script; run `pnpm db:migrate:local && pnpm db:types` to generate `apps/server/src/db/types.ts` (never hand-edited, research R16)
- [X] T023 [P] Implement the Kysely D1 dialect in `apps/server/src/repositories/d1-dialect.ts` (SqliteQueryCompiler, transactions throw, `numAffectedRows` always a BigInt, MIT attribution to kysely-d1) with tests in `apps/server/test/repositories/d1-dialect.test.ts`
- [X] T024 [P] Implement the atomic batch helper in `apps/server/src/repositories/batch.ts` (compile Kysely queries, one `env.DB.batch()`, rows mapped by hand, refuse `undefined`/BigInt/Date binds) with tests in `apps/server/test/repositories/batch.test.ts`
- [X] T025 Implement `apps/server/src/repositories/db.ts` exporting the Kysely instance over `env.DB` and the batch helper, accepting an injected `D1Database` so tests can pass the budget counter (depends on T023, T024)
- [X] T026 Define `WorkspaceScope` (`{ workspaceId, actor }` or the deployment-admin bypass) in `apps/server/src/repositories/scope.ts` (data-model.md Repository rule)
- [X] T027 Add Biome `noRestrictedImports` to `biome.json` banning `kysely`, `repositories/d1-dialect` and `repositories/db` outside `apps/server/src/repositories/**` and `apps/server/src/auth/adapter.ts` (constitution VI)
- [X] T028 [P] Implement the test-only query-budget counter in `apps/server/test/support/query-budget.ts` (wraps `D1Database`, counts `prepare().first/all/run/raw`, `exec`, and each `batch` as 1) plus an `expectBudget(n, fn)` helper (research R18)
- [X] T029 Create test fixtures in `apps/server/test/support/fixtures.ts` (claimed deployment, users by role, workspaces, members, invitations, signed-in request helper with session cookie and same-origin headers)

### Shared schemas, errors and i18n

- [X] T030 [P] Implement shared zod schemas in `packages/shared/src/schemas.ts`: email normalization per research R18; password (FR-008a); name per data-model.md `user.name`; position per data-model.md `user.position`; workspace name per data-model.md `organization.name`; domain list per data-model.md `deployment_settings.company_domains` (research R18 normalization); roles per data-model.md `member.role` and `organization.auto_join_role`; with tests in `packages/shared/test/schemas.test.ts`
- [X] T031 [P] Define every error code from contracts/http-api.md (common and per-endpoint, plus `NO_ACCESS`, `EMAIL_NOT_VERIFIED_FOR_LINK`, `AUTO_JOIN_NEEDS_PROVIDER`) with its HTTP status in `packages/shared/src/errors.ts`
- [X] T032 [P] Create the server message catalog `apps/server/src/i18n/en.json` and `apps/server/src/i18n/index.ts` (i18next `t()`), with one English sentence per error code
- [X] T033 [P] Create the web catalog `apps/web/src/i18n/en.json` with every row of the spec's Communication table as a key (exact English wording, `{placeholders}` as i18next interpolations) and `apps/web/src/i18n/index.ts`
- [X] T034 Implement `scripts/check-communication.ts`, which parses the Communication table in `specs/001-setup-signin-workspaces/spec.md` and fails if any wording is missing from or differs in `apps/web/src/i18n/en.json`; wire it plus `i18next-cli extract --ci` and `types --ci` into the `i18n:check` script in `package.json`
- [X] T035 Implement `apps/server/src/http/errors.ts`: `AppError(code, details?)`, the Hono `onError` handler producing `{ code, message, details? }` with `message` from the server catalog, and the zod-openapi `defaultHook` mapping validation failures to `VALIDATION_FAILED` 422 with `details.issues`; tests in `apps/server/test/http/errors.test.ts`

### Platform ports and config

- [X] T036 Implement `apps/server/src/env.ts`: typed bindings and startup validation that fails fast when `AUTH_SECRET` or `SECRETS_KEY` is missing or shorter than 32 bytes, and exposes `SETUP_CODE` as optional; tests in `apps/server/test/env.test.ts`
- [X] T037 [P] Implement ports in `apps/server/src/ports/`: `email.ts` (`EmailSender` with `isConfigured()` and `send()`, `NotConfiguredEmailSender`), `storage.ts` (R2 avatar store), `clock.ts`, `secrets.ts` (`symmetricEncrypt`/`symmetricDecrypt` with `key: { keys: new Map([[1, SECRETS_KEY]]), currentVersion: 1 }`, research R12); add a configurable `FakeEmailSender` in `apps/server/test/support/fake-email.ts`; tests in `apps/server/test/ports/secrets.test.ts`
- [X] T038 [P] Implement `apps/server/src/lib/ids.ts` with `newId()` = `generateRandomString(32, "a-z","A-Z","0-9")` from `better-auth/crypto` (research R18)

### Audit writer

- [X] T039 Implement the append-only audit writer in `apps/server/src/repositories/audit.ts`: `auditInsert(entry)` returning a compiled query to include in a `batch()`, and `writeAudit(entry)` for `hooks.after` paths; fields per data-model.md `audit_log_entry.at`, `audit_log_entry.actor_user_id` (null for system actions), `audit_log_entry.action`, `audit_log_entry.target_type`, `audit_log_entry.workspace_id`, `audit_log_entry.actor_snapshot`, `audit_log_entry.target_snapshot`, `audit_log_entry.details`; tests in `apps/server/test/repositories/audit.test.ts`

### better-auth instance, gate and sessions

- [X] T040 Implement `apps/server/src/auth/password.ts` with the hash and verify functions chosen by the spike in T017 (scrypt default, or the PBKDF2 fallback with format prefix)
- [X] T041 [P] Define the access-control statements and roles `admin`, `member`, `viewer` with `createAccessControl` in `apps/server/src/permissions/roles.ts` (data-model.md `member.role`; no `owner`, research R7)
- [X] T042 Implement `apps/server/src/auth/adapter.ts`, the single file that wires better-auth's built-in Kysely adapter to D1 (the Complexity Tracking exemption for VI)
- [X] T043 Implement the auth builder in `apps/server/src/auth/instance.ts`: organization plugin (`creatorRole: "admin"`, roles from T041, `cancelPendingInvitationsOnReInvite`, invitation expiry 7 days per data-model.md `invitation.expires_at`, ID per data-model.md `invitation.id`), admin plugin (roles `user`/`deployment_admin` per data-model.md `user.role`, impersonation off), `emailAndPassword` with `disableSignUp` and `minPasswordLength: 12`, session per data-model.md `session.expires_at` with cookie cache off, `advanced.ipAddress.ipAddressHeaders: ["cf-connecting-ip"]`, rate limit on with `storage: "database"`, `telemetry: { enabled: false }`, `backgroundTasks.handler = waitUntil`, extra user fields `position`, `must_change_password`, `last_workspace_id`; memoized per isolate and keyed by `deployment_settings.config_version` (data-model.md `deployment_settings.config_version`), re-checked at most every 30 s (research R2, R3); never calls `getMigrations` or `migrate`
- [X] T044 Implement the account-creation gate core in `apps/server/src/auth/gate.ts`: a request-scoped approval (`claim` | `invitation` | `auto_join`) and a `databaseHooks.user.create.before` that refuses every creation without one; register it in `apps/server/src/auth/instance.ts`; tests in `apps/server/test/auth/gate.test.ts` proving `createUser` and `/api/auth/sign-up/email` without approval are refused (research R6)
- [X] T045 Implement the single principal middleware in `apps/server/src/http/session.ts`: resolves the better-auth session once per request (the same lookup as `GET /api/auth/get-session`, cookie cache off), rejects with `UNAUTHENTICATED`, rejects deactivated users (data-model.md `user.banned`) with `ACCOUNT_DEACTIVATED`, and exposes `{ user, session, isDeploymentAdmin }`; tests in `apps/server/test/http/session.test.ts`
- [X] T046 Implement `apps/server/src/permissions/workspace-access.ts`: `workspaceAccess(minRole)` middleware that builds a `WorkspaceScope`, treats `deployment_admin` as Admin everywhere without member rows (FR-016a, research R7), and answers `NOT_FOUND` for non-members (FR-016); tests in `apps/server/test/permissions/workspace-access.test.ts`
- [X] T047 [P] Implement `requireDeploymentAdmin` middleware in `apps/server/src/permissions/deployment-admin.ts` with tests in `apps/server/test/permissions/deployment-admin.test.ts`

### App shell and contract checks

- [X] T048 Extend the Hono app in `apps/server/src/index.ts` (created in T008): `OpenAPIHono` with the error handler, `csrf()` on cookie-authenticated POST/PUT/PATCH/DELETE outside `/api/auth/*` configured with the deployment origin (research R17), better-auth mounted at `/api/auth/*`, fall-through to `ASSETS`, startup env validation, and exports `AppType` and `UserChannel`
- [X] T049 Implement `openapi:check` as `apps/server/test/openapi.test.ts`: compare `app.getOpenAPI31Document()` merged with better-auth's `openAPI()` output against the committed `apps/server/openapi.json` (or the T018 fallback script)
- [X] T050 [P] Test CSRF in `apps/server/test/http/csrf.test.ts`: a cross-origin cookie POST to a non-auth route is refused

### Web shell

- [X] T051 Create the web entry `apps/web/src/main.tsx`, `apps/web/src/styles.css` (Tailwind 4), shadcn-on-Base-UI setup `apps/web/components.json` with the base components in `apps/web/src/components/ui/`, and the root route `apps/web/src/routes/__root.tsx` (i18n provider, QueryClient)
- [X] T052 Implement `apps/web/src/lib/api.ts`: `hc<AppType>` typed client with credentials, TanStack Query hooks, and an error helper that maps `{ code, details }` to the web catalog
- [X] T053 Implement route guards in `apps/web/src/lib/guards.ts`: `GET /api/setup/status` decides between `/setup` and the rest, a signed-out session goes to `/sign-in?next=<path>` (same-origin paths only, so the target survives sign-in), and `mustChangePassword` goes to `/change-password`; tests in `apps/web/test/guards.test.ts`
- [X] T054 Implement the authenticated layout route `apps/web/src/routes/_app.tsx` (header slot for the workspace switcher and user menu, the guards from T053); every signed-in page lives under it
- [X] T055 [P] Implement `apps/web/src/components/UserAvatar.tsx` showing the image or initials (FR-008b)

**Checkpoint**: foundation ready. `pnpm check`, `pnpm typecheck`, `pnpm test` and `pnpm openapi:check` pass on an app with no feature routes.

---

## Phase 3: User Story 1 - Claim a fresh deployment (Priority: P1) 🎯 MVP

**Goal**: an unclaimed deployment shows only the setup screen; the right code creates the first
deployment admin exactly once, then onboarding runs.

**Independent Test**: deploy fresh with a setup code, claim it, complete onboarding (create a
workspace, skip invite), and confirm `/setup` redirects to sign-in and the code no longer works.

### Tests for User Story 1 ⚠️

- [X] T056 [P] [US1] Route tests in `apps/server/test/routes/setup.test.ts`: `GET /setup/status` returns `no_code`, `unclaimed`, `claimed`; wrong code gives `SETUP_CODE_INVALID` and creates no user; correct code creates a `deployment_admin` with `email_verified = 1`, sets the session cookie and writes `deployment.claimed`; reuse after claiming gives `ALREADY_CLAIMED`; a changed `SETUP_CODE` binding rejects the old code; missing code gives `NO_SETUP_CODE`; a short password gives `PASSWORD_TOO_SHORT`; query budgets 1, 6 and 2 per contracts/http-api.md
- [X] T057 [P] [US1] Race and recovery tests in `apps/server/test/routes/setup-race.test.ts`: two concurrent claims give exactly one 201 and one `ALREADY_CLAIMED`; a failed user creation deletes the guard row; a guard older than 2 minutes is ignored (research R5)
- [X] T058 [P] [US1] Unit tests in `apps/server/test/auth/setup-code.test.ts` for SHA-256-then-`timingSafeEqual` comparison, including different lengths
- [X] T059 [P] [US1] Avatar tests in `apps/server/test/routes/avatar.test.ts`: over 2 MiB gives `AVATAR_TOO_LARGE`; a non-image or a spoofed `Content-Type` gives `AVATAR_TYPE`; stored `Content-Type` comes from sniffing; responses carry `X-Content-Type-Options: nosniff`, `ETag` and immutable cache headers; `If-None-Match` returns 304; `DELETE` resets to initials; another user's key needs a session; budgets per contracts/http-api.md
- [X] T060 [P] [US1] Unit tests for the magic-byte sniffer in `apps/server/test/lib/image-type.test.ts` (PNG, JPEG, WebP accepted; GIF, SVG, truncated files rejected)
- [X] T061 [P] [US1] Playwright test `apps/web/e2e/us1-claim.spec.ts`: no-code screen wording and docs link; wrong-code wording; claim with avatar crop; onboarding create workspace, skip invite, "You're all set."; `/setup` then redirects to the `/sign-in` URL (the page itself is built in US2, so only the URL is asserted here)

### Implementation for User Story 1

- [X] T062 [P] [US1] Implement `apps/server/src/auth/setup-code.ts` (hash both with SHA-256, compare with `crypto.subtle.timingSafeEqual`; never log the code, FR-001)
- [X] T063 [P] [US1] Implement `apps/server/src/repositories/deployment.ts`: `getState`, `tryStartClaim` (`INSERT … ON CONFLICT DO NOTHING RETURNING`, treating a guard older than 2 minutes as free), `markClaimed`, `releaseClaim`, per data-model.md `deployment_state.id`, `deployment_state.claim_started_at`, `deployment_state.claimed_at`, `deployment_state.claimed_by`
- [X] T064 [US1] Add the `claim` approval path to `apps/server/src/auth/gate.ts`, granted only inside the claim route after `tryStartClaim` succeeds
- [X] T065 [US1] Implement `apps/server/src/routes/setup.ts`: `GET /setup/status` and `POST /setup/claim` (validate, compare code, take guard, create the user through the admin plugin with role `deployment_admin` and data-model.md `user.email_verified` set to 1 (spec FR-021a), sign in, `markClaimed` plus `deployment.claimed` audit in one batch, release the guard on failure); mount it in `apps/server/src/index.ts`
- [X] T066 [P] [US1] Implement the magic-byte allowlist in `apps/server/src/lib/image-type.ts`
- [X] T067 [US1] Implement `apps/server/src/routes/me.ts` with `GET /me` (user per contracts/http-api.md plus `workspaces` with role and archived flag; deployment admins get all workspaces) and mount it in `apps/server/src/index.ts`
- [X] T068 [US1] Implement `apps/server/src/routes/avatars.ts`: `PUT /me/avatar` with `bodyLimit` 2 MiB, sniffed type, stored under a content-hash key through `ports/storage.ts`, and data-model.md `user.image` set to `/api/avatars/{key}`; `DELETE /me/avatar`; `GET /avatars/{key}` with R2 `onlyIf`, `httpEtag`, `writeHttpMetadata` and 304 (research R11); mount in `apps/server/src/index.ts`
- [X] T069 [US1] Implement `createWorkspace` and `listWorkspacesForUser` in `apps/server/src/repositories/workspaces.ts` (data-model.md `organization.name` unique among active workspaces case-insensitively, `organization.slug`), using the organization plugin's server API so the creator becomes an `admin` member
- [X] T070 [US1] Implement `GET /workspaces` and `POST /workspaces` (deployment admin only, `NAME_TAKEN`, `workspace.created` audit) in `apps/server/src/routes/workspaces.ts` and mount it; tests in `apps/server/test/routes/workspaces-create.test.ts` including budgets 2 and 4
- [X] T071 [US1] Implement `GET /onboarding` in `apps/server/src/routes/onboarding.ts` (`workspace` done when any workspace exists, `invite` done when any invitation exists; budget 2) with tests in `apps/server/test/routes/onboarding.test.ts`
- [X] T072 [P] [US1] Implement `apps/web/src/components/AvatarCropper.tsx` (react-easy-crop, square) and `apps/web/src/lib/crop-image.ts` (`createImageBitmap` plus `OffscreenCanvas.convertToBlob`), with tests in `apps/web/test/crop-image.test.ts`
- [X] T073 [US1] Implement `apps/web/src/routes/setup.tsx`: no-code explanation with the "How to set a setup code" link, the claim form (code, name, email, password, optional avatar uploaded after claim with `PUT /me/avatar`), wrong-code and already-claimed handling (redirect with notice) using the Communication wording
- [X] T074 [US1] Implement `apps/web/src/routes/_app/onboarding.tsx`: steps "Create your first workspace", "Invite your colleagues", "You're all set." each with Skip; the invite step shows only Skip until T118 wires the invite form
- [X] T075 [P] [US1] Write `docs/setup-code.md` (setting `SETUP_CODE` with `wrangler secret put`, replacing it before claim, why it's never printed); T073 links to it
- [X] T076 [P] [US1] Implement `scripts/e2e-claim-race.ts` for `pnpm e2e:claim-race` (two simultaneous `POST /api/setup/claim` against `wrangler dev`, asserts one 201 and one 409)

**Checkpoint**: User Story 1 works on its own.

---

## Phase 4: User Story 2 - Sign in and out with email and password (Priority: P1)

**Goal**: email sign-in with closed sign-up, persistent sessions, sign-out, the per-account+IP
lockout, and the profile with password change.

**Independent Test**: sign in with an existing account, restart the browser, still signed in;
sign out, protected pages require sign-in; 5 wrong passwords lock that address for 15 minutes.

### Tests for User Story 2 ⚠️

- [X] T077 [P] [US2] Lockout tests in `apps/server/test/auth/lockout.test.ts`: 5 failures then a 6th within 15 minutes gives `RATE_LIMITED` with `retryAfterSeconds`; another IP still signs in; IPv6 addresses in one /64 share a key; success deletes the row; stale rows are deleted on write; unknown emails are counted the same way (research R8)
- [X] T078 [P] [US2] Sign-in tests in `apps/server/test/routes/sign-in.test.ts`: wrong password and unknown email return identical `INVALID_CREDENTIALS`; deactivated user gets `ACCOUNT_DEACTIVATED`; sign-out ends only that session; session expiry and renewal follow data-model.md `session.expires_at`; no route creates an account; budgets 8, 2 and 2
- [X] T079 [P] [US2] Profile tests in `apps/server/test/routes/me-profile.test.ts`: `PATCH /me` validation; `POST /me/password` requires `currentPassword` unless `mustChangePassword`, ends other sessions, enforces 12 characters; the `MUST_CHANGE_PASSWORD` guard blocks every other endpoint except sign-out, `GET /me` and `get-session`; `POST /me/last-workspace` gives `NOT_FOUND` for a workspace the person isn't in; budgets per contracts/http-api.md
- [X] T080 [P] [US2] Playwright test `apps/web/e2e/us2-sign-in.spec.ts`: sign in, reopen a new context with saved storage state and stay signed in, sign out, generic error wording, lockout wording after 5 failures, landing in last-used workspace

### Implementation for User Story 2

- [X] T081 [P] [US2] Implement `apps/server/src/repositories/login-attempts.ts`: `isLocked`, `recordFailure` (single `INSERT … ON CONFLICT DO UPDATE`), `clear`, `pruneStale`, per data-model.md `login_attempt.email_lower`, `login_attempt.ip`, `login_attempt.failures`, `login_attempt.window_started_at`, `login_attempt.locked_until`
- [X] T082 [US2] Implement lockout hooks in `apps/server/src/auth/lockout.ts` (`hooks.before` on `/sign-in/email` rejects while locked; `hooks.after` counts failures and clears on success; IP from `getIP` in `better-auth/api`) and register them in `apps/server/src/auth/instance.ts`
- [X] T083 [US2] Map better-auth sign-in errors to our codes and catalog messages (`INVALID_CREDENTIALS`, `RATE_LIMITED`, `ACCOUNT_DEACTIVATED`) in `apps/server/src/auth/error-mapping.ts`, registered in `apps/server/src/auth/instance.ts`
- [X] T084 [US2] Implement the `MUST_CHANGE_PASSWORD` guard in `apps/server/src/http/must-change-password.ts` (data-model.md `user.must_change_password`; allows only `POST /api/me/password`, `GET /api/me`, `GET /api/auth/get-session` and sign-out) and register it after the session middleware in `apps/server/src/index.ts`
- [X] T085 [US2] Add `PATCH /me` (data-model.md `user.name`, `user.position`), `POST /me/password` (clears data-model.md `user.must_change_password`, revokes other sessions) and `POST /me/last-workspace` (data-model.md `user.last_workspace_id`, membership checked through `WorkspaceScope`) to `apps/server/src/routes/me.ts`
- [X] T086 [P] [US2] Implement `apps/web/src/routes/sign-in.tsx`: email and password form, inline errors from the catalog including the `{minutes}` wait, `?error=` code notices (deactivated, domain, not verified, no access), the "just set up" notice from US1, and a redirect to the `next` path from T053 after sign-in
- [X] T087 [P] [US2] Implement post-sign-in landing in `apps/web/src/lib/landing.ts` (last-used workspace, else the only workspace, else a "no workspace yet" empty state) with tests in `apps/web/test/landing.test.ts`
- [X] T088 [US2] Implement `apps/web/src/components/UserMenu.tsx` with profile link and sign-out that clears the query cache, and render it in `apps/web/src/routes/_app.tsx`
- [X] T089 [US2] Implement `apps/web/src/routes/_app/profile.tsx`: name, position, avatar (reusing `AvatarCropper`), and password change
- [X] T090 [P] [US2] Implement the forced password change page `apps/web/src/routes/_app/change-password.tsx`

**Checkpoint**: User Stories 1 and 2 work on their own.

---

## Phase 5: User Story 3 - Create workspaces and invite people (Priority: P1)

**Goal**: deployment admins manage workspaces; workspace admins invite by email with a role;
invitees join with a password or an existing account.

**Independent Test**: as deployment admin, create a workspace, invite a colleague, accept in
another browser, and confirm the colleague sees only that workspace.

### Risk check for User Story 3

- [X] T091 [US3] Spike R7 in `apps/server/test/auth/org-roles.test.ts`: create a workspace, add members, invite, accept and change roles through the organization plugin with only `admin`/`member`/`viewer` defined and no `owner`. Fallback if it fails: map `owner` to `admin` internally in `apps/server/src/permissions/roles.ts` and record the change in `specs/001-setup-signin-workspaces/research.md` R7

### Tests for User Story 3 ⚠️

- [X] T092 [P] [US3] Workspace tests in `apps/server/test/routes/workspaces.test.ts`: rename (admin only, `NAME_TAKEN`); archive and restore deployment-admin only; every write to an archived workspace gives `WORKSPACE_ARCHIVED`; `?archived=true` lists archived ones; `GET /workspaces/{id}/members` gives `NOT_FOUND` to non-members and works for deployment admins without membership; audit entries `workspace.renamed`, `.archived`, `.restored`; budgets per contracts/http-api.md
- [X] T093 [P] [US3] Invitation tests in `apps/server/test/routes/invitations.test.ts`: only workspace admins and deployment admins can invite, members and viewers get `FORBIDDEN`; `ALREADY_MEMBER`; `link` present when email isn't configured, email sent through `FakeEmailSender` when it is; resend cancels the old invitation and issues a fresh expiry; revoke; public lookup gives identical `NOT_FOUND` for unknown IDs; expired is evaluated lazily; audit `invitation.created`, `.resent`, `.revoked`, `.accepted`; budgets per contracts/http-api.md
- [X] T094 [P] [US3] Acceptance tests in `apps/server/test/routes/invitations-accept.test.ts`: a new account with name and password lands in the workspace with the role; an existing account gets `ACCOUNT_EXISTS_SIGN_IN`, then accepts while signed in and gets the membership with no duplicate user; double acceptance is refused by the `accepting` guard; a stalled `accepting` reverts to `pending` after 2 minutes; `INVITATION_EXPIRED` and `INVITATION_REVOKED`; invited people get no onboarding
- [X] T095 [P] [US3] Isolation matrix in `apps/server/test/isolation/workspace-matrix.test.ts`: build the route list from `app.getOpenAPI31Document()`, require every route to be classified as workspace-scoped, deployment-admin-only, self-only or public (an unclassified route fails the test, so routes added in later stories must be classified), and for every workspace-scoped route assert that a user from workspace A gets `NOT_FOUND` or `FORBIDDEN` on workspace B, with no database mocking (constitution VI, XI)
- [X] T096 [P] [US3] Direct-add tests in `apps/server/test/routes/members-add.test.ts`: `POST /workspaces/{id}/members` is deployment-admin only (`FORBIDDEN` for workspace admins), adds an existing user with any role immediately, gives `ALREADY_MEMBER` and `WORKSPACE_ARCHIVED`, writes `member.added`; `GET /admin/users` search and cursor paging; budgets 4 and 3
- [X] T097 [P] [US3] Playwright test `apps/web/e2e/us3-invitations.spec.ts`: admin creates a workspace, invites as Member, copies the link from the no-email dialog, a second browser registers with name and password and lands in the workspace, the switcher shows only that workspace; expired and revoked landing pages; resend makes the old link fail

### Implementation for User Story 3

- [X] T098 [US3] Add `renameWorkspace`, `archiveWorkspace`, `restoreWorkspace` (data-model.md `organization.archived_at`, `organization.archived_by`) and `getWorkspace` to `apps/server/src/repositories/workspaces.ts`, each writing its audit entry in the same batch
- [X] T099 [US3] Add the archived-workspace write guard (`WORKSPACE_ARCHIVED`) to `apps/server/src/permissions/workspace-access.ts`
- [X] T100 [P] [US3] Implement `listMembers` and `getMembership` in `apps/server/src/repositories/members.ts` (data-model.md `member.role`, `member.user_id`), taking a `WorkspaceScope`
- [X] T101 [P] [US3] Implement `apps/server/src/repositories/invitations.ts`: list pending, get by ID with lazy expiry, `takeAcceptGuard` (`UPDATE … SET status='accepting' WHERE status='pending'`, exactly one row), `releaseAcceptGuard`, reverting stale `accepting` after 2 minutes, per data-model.md `invitation.id`, `invitation.organization_id`, `invitation.email`, `invitation.role`, `invitation.status`, `invitation.expires_at`, `invitation.inviter_id`
- [X] T102 [US3] Add `addMember(scope, userId, role)` to `apps/server/src/repositories/members.ts` (data-model.md `member.role`, `member.user_id`), writing `member.added` in the same batch
- [X] T103 [P] [US3] Implement `listUsers(query, cursor)` with session counts and workspaces in `apps/server/src/repositories/users.ts` (cursor pagination per research R18)
- [X] T104 [US3] Implement `apps/server/src/routes/admin/users.ts` with `GET /admin/users` and mount it in `apps/server/src/index.ts`
- [X] T105 [US3] Add `PATCH /workspaces/{id}` (name only for now), `POST /workspaces/{id}/archive`, `POST /workspaces/{id}/restore` `GET /workspaces/{id}/members` and `POST /workspaces/{id}/members` (deployment admin only, direct add per spec FR-009) to `apps/server/src/routes/workspaces.ts`
- [X] T106 [P] [US3] Implement the invitation email in `apps/server/src/email/invitation.ts` (subject, body and button from the Communication table, sent through `EmailSender`)
- [X] T107 [US3] Implement `apps/server/src/routes/invitations.ts`: `GET` and `POST /workspaces/{id}/invitations` (wrapping the organization plugin after the `WorkspaceScope` check, `ALREADY_MEMBER`, `link` only when email isn't configured), `POST /invitations/{id}/resend`, `DELETE /invitations/{id}`, `GET /invitations/{id}/public`; mount it in `apps/server/src/index.ts`
- [X] T108 [US3] Add the `invitation` approval path to `apps/server/src/auth/gate.ts`, granted only for a pending, unexpired invitation held by the `accepting` guard
- [X] T109 [US3] Implement acceptance in `apps/server/src/auth/accept-invitation.ts` and `POST /invitations/{id}/accept` in `apps/server/src/routes/invitations.ts`: take the guard; new account via admin `createUser` with the invited email and data-model.md `user.email_verified` set to 1 (spec FR-021a), then `addMember`, mark accepted with `invitation.accepted` and `member.added` audit entries, sign in; signed-in invitee adds membership only; existing account without a session gets `ACCOUNT_EXISTS_SIGN_IN`; steps ordered so a failure leaves a retryable `pending` invitation (research R6)
- [X] T110 [US3] Implement `apps/web/src/components/WorkspaceSwitcher.tsx` (memberships only, "Show archived" section, calls `POST /me/last-workspace` on switch) and render it in `apps/web/src/routes/_app.tsx`
- [X] T111 [P] [US3] Implement the workspace home `apps/web/src/routes/_app/workspace/$id/index.tsx` (empty state naming the next step, since projects arrive in feature 002)
- [X] T112 [P] [US3] Implement the deployment-admin section layout `apps/web/src/routes/_app/admin/route.tsx` (nav to workspaces, users, sign-in, domains, audit; deployment admins only)
- [X] T113 [P] [US3] Implement the deployment admin workspace page `apps/web/src/routes/_app/admin/workspaces.tsx`: create, rename, archive and restore with confirmation dialogs, and "Add member" (search existing users through `GET /admin/users`, pick a role, add immediately) to appoint workspace admins
- [X] T114 [P] [US3] Implement `apps/web/src/components/ArchivedBanner.tsx` and disable write controls in archived workspaces
- [X] T115 [P] [US3] Implement `apps/web/src/components/InviteDialog.tsx`: email and role, the copyable-link dialog wording when email isn't configured, `ALREADY_MEMBER` and other errors from the catalog
- [X] T116 [US3] Implement `apps/web/src/routes/_app/workspace/$id/members.tsx`: member list with `UserAvatar`, invite button (admins only), pending invitations with resend and revoke
- [X] T117 [US3] Implement `apps/web/src/routes/invitation/$id.tsx`: registration form (name, password, optional avatar, invited email as fixed text), "sign in to accept" for existing accounts (returning to the invitation through `next`), and the expired and withdrawn pages naming the inviter and workspace
- [X] T118 [US3] Wire `InviteDialog` into the invite step of `apps/web/src/routes/_app/onboarding.tsx`

**Checkpoint (first usable version, P1 complete)**: run `pnpm test` and `pnpm test:e2e`; then
- [X] T119 [US3] Playwright journey `apps/web/e2e/p1-journey.spec.ts`: fresh deploy, claim, onboarding with an invite, colleague accepts and signs in (SC-001 flow, timed and logged)

---

## Phase 6: User Story 6 - Manage members and roles (Priority: P2)

**Goal**: role changes and removals take effect on the next request and on open screens within
5 seconds, through the per-user live channel.

**Independent Test**: with a member signed in elsewhere, remove them; their open screen shows the
removal notice within 5 seconds.

### Tests for User Story 6 ⚠️

- [X] T120 [P] [US6] Durable Object tests in `apps/server/test/live/user-channel.test.ts` using `runInDurableObject`: `notify` reaches every socket and returns `delivered`; `closeSessions` closes only sockets tagged `session:{id}` or all; the `ping`/`pong` auto-response is set (research R10 caveat)
- [X] T121 [P] [US6] Upgrade tests in `apps/server/test/routes/ws.test.ts`: no session gives 401, a foreign `Origin` gives 403, and neither creates a Durable Object
- [X] T122 [P] [US6] Member management tests in `apps/server/test/routes/members.test.ts`: role change applies to the very next request; remove and self-leave; `LAST_WORKSPACE_ADMIN` for removing or demoting the last explicit admin, with deployment admins not counted (FR-015, FR-016a); `ROLE_CHANGED` and `ACCESS_REVOKED` pushed only after the D1 write; when the member leaves or demotes themselves, the acting session receives nothing and their other sessions get the message with `bySelf: true` (constitution X, XIII); audit `member.role_changed`, `member.removed`; budgets 4 and 4
- [X] T123 [P] [US6] Web tests in `apps/web/test/live.test.ts`: each message type triggers its handler, `bySelf` messages clear data without a notice, reconnect calls `GET /api/me`, the socket is closed on `SESSIONS_ENDED`, `ACCOUNT_DEACTIVATED` and 401/403
- [X] T124 [P] [US6] Playwright test `apps/web/e2e/us6-live-removal.spec.ts`: two browsers, admin removes the member, the member's screen shows "You no longer have access to {workspace}…" within 5 s (SC-003); role change shows "Your role in {workspace} is now {role}." within 5 s (SC-003)

### Implementation for User Story 6

- [X] T125 [P] [US6] Define `LiveMessage` types for every message in contracts/live-channel.md in `packages/shared/src/live.ts`
- [X] T126 [US6] Implement `UserChannel` in `apps/server/src/live/UserChannel.ts`: `ctx.acceptWebSocket` with `{ sessionId }` attachment and `session:{id}` tag, `setWebSocketAutoResponse("ping","pong")`, RPC `notify(message, { excludeSessionId? })` and `closeSessions`
- [X] T127 [US6] Implement `apps/server/src/live/push.ts` (`pushToUser(userId, message, { excludeSessionId? })` and `closeUserSessions`, always called after the D1 write; self-actions pass the acting session as `excludeSessionId` and set `bySelf: true`)
- [X] T128 [US6] Implement `GET /ws/user` in `apps/server/src/routes/ws.ts` (session and `Origin` checks, then `env.USER_CHANNEL.getByName(userId)`) and mount it in `apps/server/src/index.ts`
- [X] T129 [US6] Add `changeRole` and `removeMember` to `apps/server/src/repositories/members.ts`, enforcing the last-admin rule per data-model.md `member.role` and writing the audit entry in the same batch
- [X] T130 [US6] Add `PATCH /workspaces/{id}/members/{userId}` and `DELETE /workspaces/{id}/members/{userId}` (admin, or the member leaving) to `apps/server/src/routes/workspaces.ts`, pushing `ROLE_CHANGED` / `ACCESS_REVOKED` (self-actions per T127)
- [X] T131 [US6] Push `WORKSPACE_ARCHIVED` to every member when a workspace is archived, in `apps/server/src/routes/workspaces.ts`
- [X] T132 [US6] Implement `apps/web/src/lib/live.ts`: partysocket `ReconnectingWebSocket` (1 s minimum, ×2, 30 s maximum), our 30 s ping timer, `GET /api/me` refetch on reconnect, handlers that clear cached workspace data or go to sign-in, showing no notice for `bySelf` messages
- [X] T133 [P] [US6] Implement `apps/web/src/components/AccessNotice.tsx` (removal, role-changed and archived notices from the catalog)
- [X] T134 [US6] Start the live client from `apps/web/src/lib/live.ts` when a session exists and render `AccessNotice` in `apps/web/src/routes/_app.tsx`; stop it on sign-out
- [X] T135 [US6] Add role change and remove controls with consequence confirmations ("Remove Ana from HR? Ana loses access immediately.") and "Leave workspace" to `apps/web/src/routes/_app/workspace/$id/members.tsx`

**Checkpoint**: User Story 6 works on its own, and the live channel is ready for US4, US5 and US8.

---

## Phase 7: User Story 4 - Sign in with Google or Microsoft (Priority: P2)

**Goal**: deployment admins configure Google and Microsoft in the app, prove them with "Test",
and enable them without a redeploy; linking follows the verified-email rules.

**Independent Test**: enter test credentials, run "Test", enable, and sign in with that provider
from a fresh browser.

### Risk check for User Story 4

- [X] T136 [US4] Spike R6 in `apps/server/test/auth/oauth-server-context.test.ts`: with a fully mocked provider callback, prove `user.create.before` sees the invitation ID set by `addOAuthServerContext` through `getOAuthState().serverContext`. Fallback if it fails: a short-lived cookie signed with Hono's cookie helpers, in `apps/server/src/auth/invitation-context.ts`, and record it in `specs/001-setup-signin-workspaces/research.md` R6

### Tests for User Story 4 ⚠️

- [X] T137 [P] [US4] Provider settings tests in `apps/server/test/routes/admin-providers.test.ts`: `GET` never returns a secret, only `hasSecret` (SC-006); `PUT` on an enabled provider stores pending credentials; `test` gives `CREDENTIALS_MISSING` without credentials; `enable` gives `TEST_REQUIRED` until a test passed after the last credential change; `disable` returns `providerOnlyUsers` and ends their sessions when asked; every change bumps `config_version`; audit `provider.*`; budgets per contracts/http-api.md
- [X] T138 [P] [US4] Test-callback tests in `apps/server/test/auth/provider-test-callback.test.ts`: a test-only `state` on `/api/auth/callback/{provider}` is handled by our route and posts the result to the opener; any other state reaches better-auth; success promotes pending credentials; a Microsoft `tid` mismatch fails with a message naming the tenant
- [X] T139 [P] [US4] Linking and verification tests in `apps/server/test/auth/linking.test.ts`: verified Google email links to the existing account; unverified email gives `EMAIL_NOT_VERIFIED_FOR_LINK`; Microsoft counts as verified only from the configured tenant (research R4); no account and no invitation gives `NO_ACCESS`; deactivated gives `ACCOUNT_DEACTIVATED`; confirm the Google `email_verified` mapping in better-auth's source (research R4 ⚠️)
- [X] T140 [P] [US4] Instance cache tests in `apps/server/test/auth/instance-cache.test.ts`: enabling a provider is picked up within 30 s with no redeploy, and the cache rebuilds only when `config_version` changes
- [X] T141 [P] [US4] Social invitation tests in `apps/server/test/routes/invitations-social.test.ts`: `accept/social` validates the invitation, returns `redirectUrl`, and the callback creates the account with provider name and avatar for any provider email (FR-019a)
- [X] T142 [P] [US4] Playwright test `apps/web/e2e/us4-providers.spec.ts`: Admin → Sign-in shows "secret saved" not the secret, "Enable" is blocked until "Test" passes (test popup result injected through `page.route`), the provider button appears on sign-in, the disable dialog shows the provider-only count. The real provider round trip is covered by the Vitest tests above and by quickstart scenario 8, because CI has no live Google or Microsoft tenant

### Implementation for User Story 4

- [X] T143 [P] [US4] Implement `apps/server/src/repositories/providers.ts`: get, upsert (pending when enabled), promote pending, record test, enable, disable, count provider-only users, bump `config_version`, per data-model.md `sign_in_provider.provider`, `sign_in_provider.enabled`, `sign_in_provider.client_id`, `sign_in_provider.client_secret_enc`, `sign_in_provider.pending_client_id`, `sign_in_provider.pending_client_secret_enc`, `sign_in_provider.pending_microsoft_tenant_id`, `sign_in_provider.microsoft_tenant_id`, `sign_in_provider.last_test_at`, `sign_in_provider.last_test_ok`, `sign_in_provider.last_test_message`, `sign_in_provider.updated_by` and data-model.md `deployment_settings.config_version`
- [X] T144 [US4] Build `socialProviders` from D1 in `apps/server/src/auth/providers.ts` (decrypted secrets, `disableImplicitSignUp: true`, never `disableSignUp`, Microsoft tenant) and feed them into `apps/server/src/auth/instance.ts`; set `accountLinking.disableImplicitLinking: true` and `trustedProviders: []` (research R3, R4)
- [X] T145 [US4] Implement `isEmailVerifiedForProvider` in `apps/server/src/auth/verified-email.ts` (Google `email_verified`; Microsoft only when `tid` equals data-model.md `sign_in_provider.microsoft_tenant_id`; password accounts per data-model.md `user.email_verified`), used by linking, auto-join and enforcement
- [X] T146 [US4] Implement verified-only automatic linking and the `NO_ACCESS` / `EMAIL_NOT_VERIFIED_FOR_LINK` / `ACCOUNT_DEACTIVATED` redirects to `/sign-in?error=CODE` in `apps/server/src/auth/linking.ts`, registered in `apps/server/src/auth/instance.ts`
- [X] T147 [US4] Implement the "Test" flow in `apps/server/src/auth/provider-test.ts` (better-auth `google()`/`microsoft()` `createAuthorizationURL`, `validateAuthorizationCode`, `getUserInfo`; state and PKCE from `generateRandomString`; test state stored as a `verification` row)
- [X] T148 [US4] Implement the test-callback interceptor in `apps/server/src/routes/auth-test-callback.ts` and mount it ahead of better-auth in `apps/server/src/index.ts`
- [X] T149 [US4] Implement `apps/server/src/routes/admin/providers.ts`: `GET /admin/providers`, `PUT /admin/providers/{provider}`, `POST …/test`, `POST …/enable`, `POST …/disable` (ending sessions through `closeUserSessions` when asked), each audited; mount it in `apps/server/src/index.ts`
- [X] T150 [US4] Add `POST /invitations/{id}/accept/social` to `apps/server/src/routes/invitations.ts` (validate, `addOAuthServerContext({ invitationId })` in a `hooks.before` on `/sign-in/social`, `signInSocial` with `requestSignUp: true`) and the social branch of the `invitation` approval in `apps/server/src/auth/gate.ts`
- [X] T151 [US4] Add `GET /me/accounts` and `POST /me/accounts/{provider}/link` (`linkSocial`) to `apps/server/src/routes/me.ts`
- [X] T152 [P] [US4] Implement `apps/web/src/routes/_app/admin/sign-in.tsx`: per-provider credential form (write-only secret, "secret saved"), tenant ID field with the R4 note, Test popup with result wording, Enable gated on a passing test, disable dialog with the provider-only count
- [X] T153 [US4] Add enabled-provider buttons to `apps/web/src/routes/sign-in.tsx` and `apps/web/src/routes/invitation/$id.tsx`, and the "We couldn't confirm this email with {provider}…" notice
- [X] T154 [US4] Add "Connected accounts" (list and connect) to `apps/web/src/routes/_app/profile.tsx`

**Checkpoint**: User Story 4 works on its own.

---

## Phase 8: User Story 5 - Company domains, automatic joining and domain enforcement (Priority: P2)

**Goal**: company domains set once; per-workspace auto-join with a default role; optional
enforcement that blocks outside accounts after a preview.

**Independent Test**: set a company domain, turn on auto-join for one workspace, sign in as a new
person from that domain with Google and land there; turn on enforcement and a Gmail account
can't sign in.

### Tests for User Story 5 ⚠️

- [X] T155 [P] [US5] Domain settings tests in `apps/server/test/routes/admin-domains.test.ts`: invalid and over-20 domain lists give `VALIDATION_FAILED`; preview lists affected accounts (unverified provider emails count as outside) and invitations; `PUT` requires `confirm: true`; `config_version` bumps; audit `settings.domains_changed`, `settings.enforcement_changed`; budgets 1, 3 and 4
- [X] T156 [P] [US5] Auto-join tests in `apps/server/test/auth/auto-join.test.ts`: a verified company-domain sign-in creates the account and joins every auto-join workspace with its default role; unverified or other-tenant Microsoft emails are refused; no auto-join workspace gives `NO_ACCESS`; auto-join never grants admin
- [X] T157 [P] [US5] Enforcement tests in `apps/server/test/auth/enforcement.test.ts`: while on, outside accounts can't sign in by password or provider (`DOMAIN_NOT_ALLOWED`), invitations to outside emails give `DOMAIN_NOT_ALLOWED` 422, accepting with an unverified provider email is refused; company-domain password accounts created by the claim or by an invitation still sign in; turning it off restores access
- [X] T158 [P] [US5] Workspace auto-join tests in `apps/server/test/routes/workspaces-auto-join.test.ts`: workspace admins set `autoJoinEnabled` and `autoJoinRole`; `admin` is rejected; `notice: "AUTO_JOIN_NEEDS_PROVIDER"` when email isn't configured; audit `workspace.auto_join_changed`
- [X] T159 [P] [US5] Playwright test `apps/web/e2e/us5-domains.spec.ts`: set domains, toggle auto-join and see the no-email notice, turn on enforcement and see the preview dialog with the affected list, an outside password account then sees "Only {domains} accounts can sign in here…"

### Implementation for User Story 5

- [X] T160 [P] [US5] Implement `apps/server/src/repositories/settings.ts`: get settings, preview affected accounts and invitations, save with `config_version` bump and audit, per data-model.md `deployment_settings.company_domains`, `deployment_settings.require_company_domains`, `deployment_settings.config_version`
- [X] T161 [US5] Implement `isOnCompanyDomain(email, verified)` in `apps/server/src/auth/domains.ts` (domain after the last `@`; unverified never counts, FR-021a) using `verified-email.ts`
- [X] T162 [US5] Add the `auto_join` approval path to `apps/server/src/auth/gate.ts` and the after-create step that adds the person to every workspace with data-model.md `organization.auto_join_enabled` set, using data-model.md `organization.auto_join_role`, writing a `member.added` audit entry per workspace
- [X] T163 [US5] Implement enforcement on sign-in in `apps/server/src/auth/enforcement.ts` (`databaseHooks.session.create.before` refusing outside accounts with `DOMAIN_NOT_ALLOWED`), registered in `apps/server/src/auth/instance.ts`
- [X] T164 [US5] Add enforcement checks to invitation create and accept in `apps/server/src/routes/invitations.ts` and `apps/server/src/auth/accept-invitation.ts`
- [X] T165 [US5] Implement `apps/server/src/routes/admin/domains.ts` (`GET /admin/settings/domains`, `POST …/preview`, `PUT …` with `confirm`) and mount it in `apps/server/src/index.ts`
- [X] T166 [US5] Add `autoJoinEnabled` and `autoJoinRole` to `PATCH /workspaces/{id}` in `apps/server/src/routes/workspaces.ts` and `apps/server/src/repositories/workspaces.ts`, returning `AUTO_JOIN_NEEDS_PROVIDER` when `EmailSender.isConfigured()` is false
- [X] T167 [P] [US5] Implement `apps/web/src/routes/_app/admin/domains.tsx`: domain list editor, enforcement toggle with the preview confirmation dialog
- [X] T168 [P] [US5] Implement `apps/web/src/routes/_app/workspace/$id/settings.tsx`: rename and auto-join toggle with default role, and the no-email inline notice

**Checkpoint**: User Story 5 works on its own.

---

## Phase 9: User Story 7 - Password reset (Priority: P3)

**Goal**: self-service reset by email when configured; otherwise the page says to ask an admin,
and admins set a temporary password.

**Independent Test**: with a fake configured email, complete a self-service reset; without email,
the page says to ask an admin, and an admin-driven reset forces a new password.

### Tests for User Story 7 ⚠️

- [X] T169 [P] [US7] Reset tests in `apps/server/test/routes/password-reset.test.ts`: `EMAIL_NOT_CONFIGURED` 409 without email; with `FakeEmailSender` the response is identical for existing and unknown emails and the link expires after 1 hour; a reset ends other sessions; budgets 4
- [X] T170 [P] [US7] Admin reset tests in `apps/server/test/routes/admin-password.test.ts`: `POST /admin/users/{id}/password` ends all sessions, pushes `SESSIONS_ENDED`, sets `mustChangePassword`, rejects short passwords, writes `user.password_reset_by_admin`; budget 4
- [X] T171 [P] [US7] Playwright test `apps/web/e2e/us7-reset.spec.ts`: `/reset-password` shows the ask-an-admin wording; admin sets a temporary password; the member's open window goes to sign-in, and the next sign-in forces `/change-password`

### Implementation for User Story 7

- [X] T172 [US7] Configure better-auth password reset (`POST /api/auth/request-password-reset`, `POST /api/auth/reset-password`) in `apps/server/src/auth/password-reset.ts` (`sendResetPassword` through `EmailSender`, 1 hour expiry, revoke sessions on reset) plus a `hooks.before` returning `EMAIL_NOT_CONFIGURED` when email isn't configured; register it in `apps/server/src/auth/instance.ts`
- [X] T173 [US7] Add `POST /admin/users/{id}/password` to `apps/server/src/routes/admin/users.ts` (admin plugin `setUserPassword`, revoke sessions, set data-model.md `user.must_change_password`, `closeUserSessions`, audit)
- [X] T174 [P] [US7] Implement `apps/web/src/routes/reset-password.tsx` (request form with the same confirmation either way when email is configured; ask-an-admin wording otherwise) and `apps/web/src/routes/reset-password.$token.tsx`
- [X] T175 [US7] Implement `apps/web/src/routes/_app/admin/users.tsx`: searchable, paged user list with a "Reset password" dialog (temporary password, consequence wording)

**Checkpoint**: User Story 7 works on its own.

---

## Phase 10: User Story 8 - Deployment admin oversight (Priority: P3)

**Goal**: deployment admins deactivate and reactivate users, end sessions, appoint other
deployment admins, and read the audit log; workspace admins read their own workspace's entries.

**Independent Test**: deactivate a signed-in user; they're signed out everywhere within 5 s and
can't sign in; the action appears in the audit log.

### Tests for User Story 8 ⚠️

- [X] T176 [P] [US8] Oversight tests in `apps/server/test/routes/admin-users.test.ts`: deactivate returns `sessionsEnded`, pushes `ACCOUNT_DEACTIVATED`, blocks sign-in; reactivate restores it; revoke sessions pushes `SESSIONS_ENDED`; grant and revoke deployment admin; `LAST_DEPLOYMENT_ADMIN` on deactivating or demoting the last one; no endpoint deletes a user (FR-023a); audit entries for each; budgets per contracts/http-api.md
- [X] T177 [P] [US8] Audit log tests in `apps/server/test/routes/audit.test.ts`: deployment admins see everything newest first, 50 per page with cursor; workspace admins see only their own `workspaceId`; anyone else gets `FORBIDDEN`; entries stay readable after renames, deactivation and archiving; budget 2
- [X] T178 [P] [US8] Playwright test `apps/web/e2e/us8-oversight.spec.ts`: the deactivate confirmation states the session count, the user's window goes to sign-in within 5 s, sign-in shows the deactivated wording, the audit page lists `user.deactivated`

### Implementation for User Story 8

- [X] T179 [US8] Add `countActiveDeploymentAdmins`, `setDeploymentAdmin` (data-model.md `user.role`) and `setDeactivated` (data-model.md `user.banned`, `user.ban_expires` kept null) to `apps/server/src/repositories/users.ts`
- [X] T180 [US8] Add `POST /admin/users/{id}/deactivate`, `/reactivate`, `/sessions/revoke` and `PUT`/`DELETE /admin/deployment-admins/{userId}` to `apps/server/src/routes/admin/users.ts` (admin plugin ban and session revocation, last-admin rule, pushes, audit)
- [X] T181 [US8] Add `listAudit({ workspaceId?, cursor })` with row-value cursor pagination to `apps/server/src/repositories/audit.ts`
- [X] T182 [US8] Implement `GET /admin/audit` in `apps/server/src/routes/admin/audit.ts` (deployment admin sees all; a workspace admin may pass their own `workspaceId`) and mount it in `apps/server/src/index.ts`
- [X] T183 [US8] Add deactivate, reactivate, end sessions and deployment-admin toggles with consequence confirmations to `apps/web/src/routes/_app/admin/users.tsx`
- [X] T184 [P] [US8] Implement `apps/web/src/components/AuditLog.tsx` (entries as sentences from snapshots, paged) and `apps/web/src/routes/_app/admin/audit.tsx`
- [X] T185 [US8] Implement `apps/web/src/routes/_app/workspace/$id/audit.tsx` for workspace admins, reusing `AuditLog`

**Checkpoint**: all user stories work on their own.

---

## Phase 11: Polish & Cross-Cutting Concerns

- [X] T186 [P] SC-002 refusal matrix in `apps/server/test/security/account-creation-matrix.test.ts`: every account-creation path (claim without or with a wrong code, after claim, email sign-up endpoint, admin `createUser` without approval, social callback without invitation or auto-join, unverified auto-join, invitation expired, revoked or under enforcement) is refused, 100%
- [X] T187 [P] SC-007 audit completeness in `apps/server/test/security/audit-completeness.test.ts`: call every admin endpoint and assert exactly one entry each, covering every action in data-model.md `audit_log_entry.action`
- [X] T188 [P] SC-006 secret scan in `apps/server/test/security/no-secrets.test.ts`: no API response contains a client secret, password hash, `SETUP_CODE`, `AUTH_SECRET` or `SECRETS_KEY`
- [X] T189 [P] Budget coverage check in `apps/server/test/budgets/coverage.test.ts`: every endpoint row in `specs/001-setup-signin-workspaces/contracts/http-api.md` has an `expectBudget` assertion somewhere in the suite
- [X] T190 [P] SC-004 timing test `apps/web/e2e/perf-sign-in.spec.ts` over 20 sign-ins, asserting p95 under 2 s
- [X] T191 [P] Log hygiene test in `apps/server/test/security/logging.test.ts`: the setup code and passwords never appear in console output (FR-001)
- [X] T192 [P] Write `docs/self-hosting.md`: Workers Paid plan, required secrets, `wrangler d1 migrations apply`, provider redirect URIs, and the Microsoft tenant note (constitution Platform Constraints)
- [X] T193 Run `pnpm check`, `pnpm typecheck`, `pnpm db:types --verify`, `pnpm openapi:check`, `pnpm i18n:check`, `pnpm test` (coverage thresholds) and `pnpm test:e2e`, and fix failures
- [X] T194 Walk through every scenario in `specs/001-setup-signin-workspaces/quickstart.md` and record the results, including the SC-001 timing, in `specs/001-setup-signin-workspaces/quickstart.md`

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: no dependencies. The two spikes (T017, T018) must finish before T040 and T049.
- **Foundational (Phase 2)**: depends on Setup. Blocks every story.
- **US1 (P1)**: depends on Foundational.
- **US2 (P1)**: depends on Foundational; can run in parallel with US1 (it only adds to `routes/me.ts` after T067).
- **US3 (P1)**: depends on US1 (extends `routes/workspaces.ts` and `repositories/workspaces.ts`) and on US2 for end-to-end tests, because acceptance signs people in.
- **US6 (P2)**: depends on US3 (members and workspaces).
- **US4 (P2)**: depends on US2 (sign-in page) and US3 (invitations); uses US6's `closeUserSessions`.
- **US5 (P2)**: depends on US4 (`verified-email.ts`, provider sign-in) and US3.
- **US7 (P3)**: depends on US2, US3 (`routes/admin/users.ts`) and US6 (`SESSIONS_ENDED` push).
- **US8 (P3)**: depends on US7 (`routes/admin/users.ts`, users page) and US6.
- **Polish**: depends on every story.

### Story completion order

```text
Setup → Foundational → US1 ─┬─ US2 ─┐
                            └─ US3 ─┴─ (P1 complete) → US6 → US4 → US5 → US7 → US8 → Polish
```

### Within each story

- Tests first, confirmed failing.
- Repositories before routes; routes before pages.
- Sequential edits to shared files (`auth/instance.ts`, `auth/gate.ts`, `index.ts`, `routes/workspaces.ts`, `routes/invitations.ts`, `routes/me.ts`) follow task order.

---

## Parallel Examples

### Foundational

```text
T023 d1-dialect.ts   T024 batch.ts   T028 query-budget.ts
T030 schemas.ts   T031 errors.ts   T032 server catalog   T033 web catalog
T037 ports/*   T038 ids.ts   T041 roles.ts   T047 deployment-admin.ts
```

### User Story 1

```text
Tests:  T056  T057  T058  T059  T060  T061
Impl:   T062  T063  T066  T072  T075  T076
```

### User Story 3

```text
Tests:  T092  T093  T094  T095  T096  T097
Impl:   T100  T103  T101  T106  T111  T112  T113  T114  T115
```

### User Story 6

```text
Tests:  T120  T121  T122  T123  T124
Impl:   T125  T133
```

### User Story 4

```text
Tests:  T137  T138  T139  T140  T141  T142
Impl:   T143  T152
```

### User Story 5, 7 and 8

```text
US5:  T155  T156  T157  T158  T159  T160  T167  T168
US7:  T169  T170  T171  T174
US8:  T176  T177  T178  T184  T185
```

---

## Implementation Strategy

### MVP first

1. Phase 1, including both spikes. Apply any fallback before going further.
2. Phase 2. Stop and confirm `pnpm test` and `pnpm openapi:check` pass.
3. US1. Validate on its own: claim, onboarding, setup gone.
4. US2 and US3, then the P1 journey test (T119). **This is the first usable version.**

### Incremental delivery

5. US6 (live channel), then US4, then US5: each one is a demo-able increment.
6. US7, then US8.
7. Polish: the security matrices, budget coverage, timing and the quickstart walk-through.

### Risk spikes and fallbacks

| Spike | Task | Fallback |
|---|---|---|
| scrypt CPU and memory (R9) | T017 | PBKDF2-SHA256 at 100,000 iterations with a format prefix |
| `toMatchFileSnapshot` under the plugin (R18) | T018 | Node script `scripts/openapi-check.ts` |
| organization plugin without `owner` (R7) | T091 | map `owner` to `admin` internally |
| `serverContext` through the OAuth callback (R6) | T136 | short-lived signed cookie |

---

## Requirement Coverage

| Requirement | Tasks |
|---|---|
| FR-001, FR-002, FR-003 | T056, T057, T062, T063, T065, T073, T075, T191 |
| FR-003a | T071, T074, T118 |
| FR-004, FR-007 | T043, T045, T078, T086, T088 |
| FR-005, FR-006 | T044, T064, T108, T162, T186 |
| FR-008 | T081, T082, T083, T077 |
| FR-008a, FR-008b | T030, T085, T068, T072, T089, T117 |
| FR-009 | T102, T104, T096, T069, T098, T099, T105, T113, T114, T110 |
| FR-010, FR-011, FR-012 | T101, T107, T109, T115, T116, T093, T094 |
| FR-013 | T041, T091, T046 |
| FR-014, FR-015 | T126, T127, T129, T130, T132, T124, T179 |
| FR-016, FR-016a | T046, T095, T110 |
| FR-017, FR-018 | T143, T147, T148, T149, T152, T188 |
| FR-019, FR-019a | T145, T146, T150, T151, T154 |
| FR-020, FR-021, FR-021a | T160, T161, T162, T163, T164, T165, T166 |
| FR-022 | T172, T173, T174 |
| FR-023, FR-023a | T179, T180, T183 |
| FR-024 | T039, T181, T182, T184, T185, T187 |
| FR-025 | T016, T032, T033, T034 |
| SC-001 … SC-007 | T119, T186, T124, T190, T194, T188, T187 |

---

## Notes

- [P] tasks touch different files and don't depend on unfinished tasks.
- Every constrained field in data-model.md is cited by at least one implementing task; the
  migration tasks (T020, T021) cite all `CHECK`ed columns.
- `apps/server/src/db/types.ts` and `apps/server/openapi.json` are generated; regenerate, never hand-edit.
- Constitution IV: no plugin-catalog events in this feature (research R15).
- Upgrade-from-previous-release test: not applicable, because this is the first release.
