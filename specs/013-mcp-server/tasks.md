---
description: "Task list for feature 013: MCP server"
---

# Tasks: MCP Server

**Input**: plan.md, spec.md, research.md (R1–R11), data-model.md, contracts/http-api.md,
contracts/mcp.md, quickstart.md.

**Tests:**
- Tests are required (constitution XI). They are unit and integration tests only; there is no
  E2E (owner, 2026-11-30). Auth and isolation tests use the real D1, never mocks.
- Each new endpoint gets an `expectBudget` test (`apps/server/test/support/query-budget.ts`) with
  its literal path.
- Every new route goes into `PLUGIN_ROUTE_SCOPES` (closed to plugins), `MCP_ROUTES`, the
  isolation matrix and the living contract.
- Run pnpm as in the toolchain notes: Node 26 on `PATH`, nvm's pnpm 12, sandbox off.

## Phase 1: Setup

- [x] T001 Install the approved packages in `apps/server/package.json`, exact versions:
  `@better-auth/oauth-provider@1.7.26` and `@modelcontextprotocol/server@2.4.x` (latest 2.4
  patch, pinned). Add `@better-auth/mcp@1.7.26` only if T003 shows it's needed. `better-auth`
  stays at 1.7.26 (research R1).
- [x] T002 [P] Add AI client and Connected app to `GLOSSARY.md`; copy
  [contracts/http-api.md](./contracts/http-api.md) into the living contract
  (`specs/001-setup-signin-workspaces/contracts/http-api.md`) under "MCP (feature 013)".

## Phase 2: Spike (research R11)

- [x] T003 Throwaway test `apps/server/test/mcp/spike.test.ts`: prove each R11 fact in workerd
  with D1 (provider and `jwt()` at 1.7.26 with the Kysely adapter, whether `mcp()` is needed,
  the verify helper outside Next.js, token rows deleted with the consent, `createMcpHandler`
  answering `initialize` with `instructions`, issuer and metadata following the request
  origin). Write each outcome and the fallback taken into research.md R11, then delete the
  test. If the provider doesn't work at all, stop and ask the owner.

## Phase 3: Foundational

- [x] T004 Add `oauthProvider()` and `jwt()` to `apps/server/src/auth/instance.ts` and the same
  plugins to `apps/server/auth.cli.config.ts` (research R1): PKCE S256 only, dynamic client
  registration on, scope `ppm` plus `offline_access`, access tokens 1 hour, refresh tokens
  30 days with rotation, consent page `/oauth/consent`, login page `/sign-in`,
  `disabledPaths: ["/token"]`, `jwt({ disableSettingJwtHeader: true })`. Run
  `pnpm --filter @ppm/server auth:generate`.
- [x] T005 Migration `apps/server/migrations/0016_mcp.sql`: the provider's generated tables with
  `[BA]` markers, plus an index on `oauthConsent (userId, clientId)` if missing (data-model.md
  "better-auth provider tables"). Run `pnpm db:migrate:local` and `pnpm db:types`. Migration
  test `apps/server/test/repositories/migration-0016.test.ts`: existing rows kept, the new
  tables present.
- [x] T006 [P] Whitelist the provider's endpoints (`/api/auth/oauth2/*`, `/api/auth/jwks`) in
  `apps/server/src/http/auth-routes.ts` (research R6). Test that they answer and that other
  `/api/auth` paths stay 404. In `apps/server/src/index.ts`, let the answers of these paths
  through without `mapAuthErrorResponse`, so clients see OAuth error codes (`invalid_grant`),
  not ours (research R11).
- [x] T007 [P] `apps/server/src/mcp/access.ts`: `MCP_ROUTES`, every route key `true` or
  `false`, closed as listed in research R4. Test in `apps/server/test/mcp/access.test.ts` that
  every route of the app is classified (as `apps/server/test/plugins/access.test.ts` does).
- [x] T008 `apps/server/src/mcp/token.ts` (research R3, R5): verify the JWT against the JWKS
  cached per isolate (10 minutes, early refresh on an unknown `kid`), checking `iss`, `exp` and
  `aud` = `{origin}/mcp`. It resolves no principal. Then, in `apps/server/src/http/session.ts`
  next to `resolvePrincipal` (constitution VII, one principal module), `resolveMcpPrincipal`:
  the token check, one query for the consent joined to `user`, and a principal with
  `mcp: { clientId }`, `isDeploymentAdmin: false` and `sessionId: "mcp:{consentId}"`, or 401;
  plus the `mcpAuth` middleware for `/mcp`. Tests: good token, wrong `aud`, expired, other
  origin, no consent, banned user, deployment admin flag cleared.
- [x] T009 `apps/server/src/http/context.ts` and `session.ts` (research R3, R4, R8): add
  `Principal.mcp`; a module-level `WeakMap<Request, Principal>` handoff that `requireSession`
  reads first; refuse routes `MCP_ROUTES` closes with `MCP_NOT_AVAILABLE`; answer 401 to a
  non-plugin bearer on `/api/*`. In `apps/server/src/index.ts`, let the `/api/*` CSRF
  middleware pass a request that has a handoff principal (research R8). Tests in
  `apps/server/test/mcp/session.test.ts`, including a cookie-less write through the handoff and
  a forged request without one (still CSRF-checked).
- [x] T010 [P] `apps/server/src/routes/via.ts`: `requestVia` returns `"mcp"` for an MCP principal
  (research R9). Test.
- [x] T011 [P] Error codes `MCP_NOT_AVAILABLE` (403) and `NO_WORKSPACE` (403) in
  `packages/shared/src/errors.ts`, with their sentences from contracts/http-api.md, and the
  fixed instructions text from the spec's Communication table, in
  `apps/server/src/i18n/en.json`.

**Checkpoint:** an MCP principal can be built and handed to the API; nothing is reachable yet.

## Phase 4: US1 Connect an AI client (P1) 🎯 MVP part 1

**Goal:** a client registers, the person signs in and allows it, Connected apps lists it, and
Disconnect ends it. **Independent test:** spec US1.

- [x] T012 [US1] `apps/server/src/mcp/well-known.ts`: the discovery documents (research R6,
  contracts/mcp.md), mounted in `apps/server/src/index.ts` before the SPA catch-all, with CORS
  without credentials. `ensureMcpResource(d1, origin)`: insert-or-ignore the `oauthResource` row
  for `{origin}/mcp`, once per isolate per origin, before `/oauth2/authorize` and
  `/oauth2/token` reach the provider (research R11). Tests: both protected-resource paths, the path-inserted authorization
  server path, `issuer` equal to `authorization_servers[0]`.
- [x] T013 [US1] `apps/server/src/routes/me-mcp.ts` (contracts/http-api.md, research R10):
  `GET /api/me/mcp-clients`, `DELETE /api/me/mcp-clients/{clientId}` (one batch: consent,
  access and refresh tokens) and `GET /api/me/oauth/consent`. Client names cleaned and cut to
  40 characters. Add them to both route maps as closed. Tests: own clients only, someone
  else's client 404, budgets (2 each).
- [x] T014 [US1] A `before` hook on the provider's consent endpoint in
  `apps/server/src/auth/instance.ts` that refuses a person with no workspace
  (`NO_WORKSPACE`). Test.
- [x] T015 [US1] OAuth flow test `apps/server/test/mcp/oauth-flow.test.ts`: register a client,
  authorize while signed in, accept consent, exchange the code (form-urlencoded, PKCE S256),
  call `/mcp` with the token, refresh (rotation), reuse the old refresh token (`invalid_grant`),
  cancel consent (no code), disconnect (next call 401), deactivate (next call 401).
- [x] T016 [P] [US1] Consent page `apps/web/src/routes/oauth/consent.tsx` outside the signed-in
  shell: "{client} wants to use PPM as you", "It will return to {host}.", Allow, Cancel, and
  the no-workspace sentence. Calls `/api/auth/oauth2/consent` with `accept` and the page's
  query as `oauth_query`, then follows the returned `url`. On `/sign-in`, when the address
  carries a signed OAuth query (`sig`), send it as `oauth_query` with the sign-in and follow the
  returned `url` (research R11). Tests in `apps/web/test/`.
- [x] T017 [P] [US1] `apps/web/src/components/profile/ConnectedApps.tsx` in
  `apps/web/src/routes/_app/profile.tsx`: list ("Connected {date}"), "Disconnect" with the
  confirmation "{client} will lose access at once.", empty state. Tests in `apps/web/test/`.
- [x] T018 [US1] Catalogue keys for the spec Communication rows shown in the web app (consent,
  not a member anywhere, Connected apps, disconnect confirmation) in
  `apps/web/src/i18n/en.json`; the server rows are in T011. Run `pnpm i18n:check`.

**Checkpoint:** a real client can sign in and be disconnected; it has no tools yet.

## Phase 5: US2 Work on tasks through the AI client (P1) 🎯 MVP part 2

**Goal:** the client lists the tools and does day-to-day work as the person. **Independent
test:** spec US2.

- [x] T019 [US2] Model-oriented descriptions on every route `MCP_ROUTES` opens: `description` in
  each `createRoute` and `.describe()` on its parameters, in `apps/server/src/routes/*.ts`
  (research R7): when to use it, what the arguments mean, the filter syntax for search, how to
  page. Run `pnpm --filter @ppm/server openapi:update`.
- [x] T020 [US2] Generator `apps/server/src/mcp/generate.ts` and the `mcp:generate` script in
  `apps/server/package.json` (the tools test with `-u`): reads `openapi.json` and `MCP_ROUTES`, writes
  `apps/server/src/mcp/tools.gen.ts` (names, merged input schema, method, path, annotations as
  in contracts/mcp.md). Fails when an open route has no description.
- [x] T021 [US2] `mcp:check` in `apps/server/package.json` and root `package.json`
  (`apps/server/test/mcp/tools.test.ts`): the generated file is current, and every open route
  has a tool (SC-005).
- [x] T022 [US2] `apps/server/src/mcp/call.ts` (research R8): build the API `Request` without
  the bearer, copy `cf-connecting-ip`, register the principal in the handoff, `app.fetch` in
  process, map the answer to `structuredContent` plus a text block, or to `isError` with code
  and message. Tests.
- [x] T023 [US2] `apps/server/src/mcp/handler.ts`: `POST /mcp` with `createMcpHandler`
  (`legacy: "stateless"`), the fixed instructions from the spec's Communication table, the
  generated tools plus `list_workspaces`; `GET` and `DELETE /mcp` answer 405; 401 with
  `WWW-Authenticate` before any JSON-RPC; mounted in `apps/server/src/index.ts` behind
  `mcpAuth` and the per-person `mcpRateLimit` (research R8a). Tests for the 429 and for
  `initialize`, `server/discover` (if R11 confirmed it), `tools/list`, `ping`.
- [x] T024 [US2] Work tests `apps/server/test/mcp/tools.calls.test.ts` through `/mcp`: list "My
  tasks", search with `assignee:` and `status:`, get a task with ancestors and subtasks, create
  a subtask, move, assign, comment and reply, add a reaction, restore an archived task. Each
  change shows `via: "mcp"` in activity, notifications, plugin events and webhook payloads.
- [x] T025 [US2] Refusal and isolation tests (in `apps/server/test/mcp/tools.calls.test.ts`) and entries
  in `apps/server/test/isolation/workspace-matrix.test.ts`: a Viewer's writes refused; archived
  workspace and task writes refused with the app's errors; closed routes (archive, comment
  delete, an admin route) give `MCP_NOT_AVAILABLE`; a deployment admin who isn't a member gets
  `NOT_FOUND`; another workspace's data never returned (SC-002); a person removed from a
  workspace gets `NOT_FOUND` there on the next call, and a person changed from Member to Viewer
  gets their next write refused (FR-005).
- [x] T026 [US2] Budget tests (in `apps/server/test/mcp/connect.test.ts` and `tools.calls.test.ts`): `initialize` and
  `tools/list` cost 1 query with the JWKS cached; a `tools/call` costs the wrapped route's budget
  plus 1.
- [x] T027 [P] [US2] Add `"src/mcp/**": { lines: 90, branches: 75 }` to the coverage thresholds
  in `apps/server/vitest.config.ts`.

**Checkpoint:** quickstart steps 1–8 work against the local app.

## Phase 6: Polish

- [x] T028 [P] `docs/mcp.md` (connect Claude, ChatGPT, Cursor, Claude Code; a tunnel for local
  use; what the tools can't do) and a section in `MANUAL.md` with `mcp:generate` and
  `mcp:check`.
- [x] T029 Full gates: `pnpm check`, `pnpm typecheck`, `pnpm test`, `pnpm openapi:check`,
  `pnpm i18n:check`, `pnpm --filter @ppm/server mcp:check`, `pnpm build`. Fix what fails.
- [x] T030 Reviewers per CLAUDE.md: one subagent per reviewer, each file to exactly one; fix real
  issues and list what was skipped.
- [x] T031 Manual run with Claude Code against the local app, quickstart steps 1–8 (owner,
  2026-12-01). Record the result in the feature report.
  Result (2026-12-03, run with Codex instead of Claude Code): all steps pass. 37 tools, none
  for admin, archive, delete or file removal; create, move and comment on TEST-8 show in the
  activity as the signed-in person via MCP; no archive tool; after Disconnect the next call is
  refused and the client asks to sign in again (401 with WWW-Authenticate). Signed in as a
  workspace Admin, not a Member; role limits are covered by the server tests.

## Dependencies

- Setup (T001–T002) → Spike (T003) → Foundational (T004–T011) → US1 (T012–T018) → US2
  (T019–T027) → Polish (T028–T031).
- US2 needs US1's sign-in to get a token in tests (T015's helpers); its descriptions and
  generator (T019–T021) can start right after Foundational.
- Within Foundational: T004 → T005 → T008 → T009; T006, T007, T010 and T011 run in parallel.
- T023 uses T011's server strings and T009's `mcpAuth`.

## Parallel examples

- Foundational: T006, T007, T010, T011 together after T005.
- US1: T016 and T017 (web) alongside T012–T015 (server).
- US2: T019–T021 alongside T022 once Foundational is done; T027 any time.

## Implementation strategy

1. MVP: Phases 1–5. US1 alone gives sign-in with nothing to do, so US1 and US2 ship together.
2. Stop at the US1 checkpoint to try a real client's sign-in early (Claude Code on localhost)
   before writing the tools.
3. Polish ends with the manual run; 013 is Done only after it passes.
