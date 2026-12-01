# Research: MCP Server

Sources for the library and protocol facts are in [research-sources.md](./research-sources.md)
(fetched 2026-12-01). Facts marked ⚠️ were not confirmed from a primary source; R11 proves them
before anything builds on them. The shape follows Kaneo's MCP server (`kaneo-study.md`): one
streamable HTTP endpoint, its own OAuth 2.1 with dynamic client registration and PKCE, tools
that call the API as the person.

## R1 OAuth 2.1 authorization server

- **Decision:** `@better-auth/oauth-provider` (`oauthProvider()`) with the `jwt()` plugin it
  needs (in core), plus `@better-auth/mcp` (`mcp()`) only if R11 shows the provider alone lacks
  what MCP clients need (protected resource metadata, challenge helper). Owner (2026-12-01):
  dependencies approved; `better-auth` stays at 1.7.26 and every `@better-auth/*` package is
  pinned to exactly 1.7.26 (that release's peers require `^1.7.26`). The docs describe the latest
  release, so option names are checked against the installed types.
  - Authorization code + PKCE S256 only; `allowDynamicClientRegistration: true`; one scope
    `ppm` plus `offline_access`; consent page `/oauth/consent` in the web app; login page the
    existing `/sign-in` with a return address.
  - Access tokens 1 hour; refresh tokens 30 days, rotated on every refresh (Claude requires
    `invalid_grant` for a dead one). A client unused for 30 days signs in again (owner).
  - `jwt({ disableSettingJwtHeader: true })` and the provider's `disabledPaths: ["/token"]`, as
    the provider docs ask.
- **Rationale:** constitution VII names better-auth's OAuth 2.1 provider; users, sessions and
  consents stay in the one D1 (II). The in-core `mcp` plugin is documented as "will soon be
  deprecated"; `oidcProvider` has no current docs page.
- **Alternatives:** `@cloudflare/workers-oauth-provider` keeps its own token store in KV: a
  second store and a second user model, against II and VII.

## R2 MCP server library

- **Decision:** `createMcpHandler` from `@modelcontextprotocol/server` (2.4.x), called as
  `handler.fetch(request)` from a Hono route `POST /mcp` (`GET` and `DELETE /mcp` answer 405). A
  new server object per request, `legacy: "stateless"` (the default), so both `initialize`-era
  clients (spec 2025-11-25, what Claude and ChatGPT send today) and `server/discover` clients
  (spec 2026-07-28) work.
  - ‼️ better-auth's own MCP example uses `legacy: "reject"`, which refuses today's clients. Do
    not copy it.
- **Rationale:** the official SDK; stateless; no Durable Object and no Node `http`; its zod
  dependency is `^4.2.0`, so it shares our zod 4.6.
- **Alternatives:** Cloudflare's `agents` package pulls in much more; `McpAgent` is deprecated
  and needs a Durable Object.

## R3 The MCP principal

- **Decision:** constitution VII's one middleware: `apps/server/src/http/session.ts` gains
  `resolveMcpPrincipal` next to `resolvePrincipal`, and an `mcpAuth` middleware in the same
  module that the `/mcp` route uses. `requireSession` and `mcpAuth` share the module, the
  `Principal` shape and the handoff, so every credential type still resolves in one place. The
  JWT and JWKS helpers live in `apps/server/src/mcp/token.ts` and resolve nothing themselves.
  `resolveMcpPrincipal`:
  1. Read the `Authorization: Bearer` value.
  2. Verify the JWT: signature against the JWKS (cached per isolate, R5), `iss`, `exp`, and
     `aud` equal to `{origin}/mcp` (R6).
  3. **One** query (the token check): the provider's consent row for this user and client,
     joined to `user` (`banned`, name, the fields `resolvePrincipal` already reads). No consent
     row (disconnected), a banned user, or a person who must set a new password (feature 001)
     → 401 at once (FR-004, FR-005, SC-004).
  4. The principal gets `mcp: { clientId }`, `isDeploymentAdmin: false` whatever the person's
     role (FR-003: `resolveScope` would otherwise let a deployment admin into every workspace),
     and `sessionId: "mcp:{consentId}"`, so the person's own browser tabs still receive the live
     update (constitution X excludes only the session that made the change).
- **MCP tokens work only at `/mcp`.** A bearer on `/api/*` that isn't a plugin token gets 401.
  `requireSession` reads an MCP principal only from the in-process handoff (R8), so the token is
  checked once per call.
- **Rationale:** a JWT alone can't see a disconnect or a deactivation; one indexed lookup can.
- **Alternatives:** opaque tokens looked up in `oauthAccessToken`: the same one query, but the
  provider issues JWTs whenever the client sends `resource`, which MCP clients do.

## R4 Route access for MCP: deny by default

- **Decision:** `MCP_ROUTES` in `apps/server/src/mcp/access.ts`, the same shape as
  `PLUGIN_ROUTE_SCOPES`: every route key maps to `true` (open to MCP) or `false` (closed).
  `requireSession`, holding an MCP principal from the handoff, refuses a closed or unclassified
  route with `MCP_NOT_AVAILABLE`. A test fails when any route of the app is missing from the map
  (as for plugins). Closed: every `/api/admin/*` route; workspace settings, member roles,
  invitations; label create, edit and delete; workflow and template changes; plugins, webhooks,
  share links; task and project archive; comment delete; file upload, download and removal;
  avatars; Connected apps' own routes.
- **Rationale:** the rule holds at the API, not only in the tool list, so a generator bug can't
  open an admin or destructive route (FR-006, FR-011). Viewer, archived and isolation rules
  still come from `workspaceAccess` (FR-003, FR-007).

## R5 Token verification cost

- **Decision:** the provider's resource client verifies tokens; it keeps the JWKS in process for
  5 minutes and refetches early when a token names an unknown `kid` (R11). Zero queries in steady
  state; the budget tests seed the cache first.
- **Rationale:** the spec's budget is "the API request it wraps, plus the token check (one
  query)".

## R6 MCP address and discovery

- **Decision:**
  - The MCP address is `{origin}/mcp`, where `origin` is the request's origin. Workers answer
    only the hosts their routes name, so the origin can't be forged. A token minted for one
    origin (`aud`) is refused at another.
  - Issuer: `{origin}/api/auth`. Discovery documents at the Worker root, before the SPA
    catch-all: `/.well-known/oauth-protected-resource` and
    `/.well-known/oauth-protected-resource/mcp` (RFC 9728),
    `/.well-known/oauth-authorization-server/api/auth` (RFC 8414 path-inserted form), with CORS
    without credentials. `issuer` and `authorization_servers[0]` are the same string.
  - The provider's endpoints (`/api/auth/oauth2/*`, `/api/auth/jwks`) join the `auth-routes.ts`
    whitelist; everything else under `/api/auth` stays 404.
  - An unauthenticated `/mcp` call answers 401 with `WWW-Authenticate: Bearer
    resource_metadata="…"`, exposed through `Access-Control-Expose-Headers`.
  - `auth.cli.config.ts` lists the same new plugins, so `pnpm auth:generate` doesn't drift.
- **Rationale:** the MCP authorization spec (RFC 9728, 8707, 8414); Claude ignores
  `WWW-Authenticate` on a 200 and uses only the first authorization server; ChatGPT checks
  `aud`.

## R7 Tools generated from the API

- **Decision:**
  - `MCP_ROUTES` names each open route's tool (`"GET /api/workspaces/{id}/my-tasks":
    "list_my_tasks"`) and maps closed ones to `null`: people choose names models read well.
  - `generateTools` (`apps/server/src/mcp/generate.ts`, a pure function) reads the OpenAPI
    document and `MCP_ROUTES`; `test/mcp/tools.test.ts` writes its output to
    `apps/server/src/mcp/tools.gen.ts` as a file snapshot (`pnpm mcp:generate` runs it with `-u`),
    like `openapi:update`. One tool per open route,
    with its name, input schema (path, query and body merged, as JSON Schema from the OpenAPI
    document), method, path and annotations (`readOnlyHint` for `GET`,
    `destructiveHint: false`, `idempotentHint` for `GET` and `PUT`).
  - Model-oriented descriptions are written in each open route's `createRoute({ description })`
    and its parameters' `.describe()`, so they reach `openapi.json` and the generator reads them
    from there: one source, and IX's "generated from the API schemas" holds. The generator fails
    when an open route has no description.
  - `pnpm mcp:check` (the same test without `-u`) fails when the generated file is stale or an
    open route has no tool (SC-005).
  - No hand-written tool: `list_workspaces` is `GET /api/workspaces`, which lists only the
    person's memberships because an MCP principal is never a deployment admin (R3).
  - A path's `{id}` becomes an argument named after its collection (`workspaceId`,
    `notificationId`); tool arguments are validated with the SDK's Workers validator.
- **Rationale:** constitution IX; one source of truth for arguments; a gate for drift.

## R8 How a tool call runs

- **Decision:** the `/mcp` route resolves the principal once (R3). A tool handler builds a
  `Request` for the API route, without the bearer, and calls `app.fetch(request, env, ctx)` in
  process. The resolved principal travels on a module-level `WeakMap` keyed by that `Request`
  object, read by `requireSession` before anything else: no header carries it, so a client
  can't forge it. The `/api/*` CSRF middleware lets a request with a handoff principal through,
  as it does a plugin bearer without a cookie: no page can create one. The inner request copies
  `cf-connecting-ip`. The API's answer becomes the tool result: JSON as
  `structuredContent` plus a text block; an API error becomes `isError: true` with the error's
  code and sentence (FR-009).
- **Rationale:** permissions, validation, attribution and budgets stay in one place.
- **Alternatives:** calling repositories directly from tools: a second copy of every check.

## R8a Rate limit

- **Decision:** `POST /mcp` counts 100 calls a minute per person (`mcpRateLimit`, the
  `AUTH_RATE_LIMITER` binding keyed by path and user), after the token check. The OAuth
  endpoints keep the per-IP `authRateLimit`. No new binding.
- **Rationale:** hosted clients (Claude, ChatGPT) call from their vendor's shared addresses, so
  a per-IP bucket would throttle every person behind them at once (review finding). A request
  with a bad token is refused before any query, so it needs no per-IP bucket of its own.

## R9 Attribution

- **Decision:** `requestVia(c)` returns `"mcp"` for an MCP principal. `change_event.via`
  already allows `mcp`, and the web catalogue already has `timeline.via.mcp` ("via MCP"), so
  activity, notifications, plugin events and webhooks carry it with no schema change.
- **Rationale:** FR-007, SC-003; constitution IX's example is "Ana (via MCP)" since 2.3.0.

## R10 Connected apps

- **Decision:** no table of PPM's own. `GET /api/me/mcp-clients` lists the person's provider
  consents joined to `oauthClient` (name, redirect host, consent time). `DELETE
  /api/me/mcp-clients/{clientId}` deletes, in one `batch()`, the consent and the person's access
  and refresh tokens for that client: ⚠️ deleting a consent alone doesn't revoke tokens already
  issued. The token check (R3) needs the consent, so the next call is refused.
- **Consent page:** the provider's consent endpoint, called from `/oauth/consent` with
  `accept`. A person with no workspace gets `NO_WORKSPACE` and no consent (US1 scenario 3).
- **Client names:** registration is open, so the name is self-declared. It is cut to 40
  characters and stripped of control and direction characters for display; the consent page
  shows the redirect host next to it.

## R11 Spike before Foundation (done 2026-12-01)

A throwaway workerd test ran the whole flow against D1 at 1.7.26, then was deleted.

| Fact | Outcome |
|---|---|
| The provider and `jwt()` run in workerd with D1 | ✅ Register (201), authorize (302 to `/oauth/consent` with a signed query), consent (`{ redirect, url }` with the code and `iss`), token (form-urlencoded, PKCE S256) and refresh rotation all work |
| The provider needs an issuer | ⚠️ It refuses to start without a valid issuer URL. A dynamic `baseURL` (`allowedHosts: ["*"]`) was tried and dropped in review: it makes better-auth trust every `https` origin (CSRF and open redirects). Instead better-auth keeps no base URL (it trusts each request's own origin, as before), the auth instance is cached per origin, and each instance's `jwt()` gets `issuer: {origin}/api/auth`, which the provider uses. The provider's metadata helper then answers with paths, which `well-known.ts` makes absolute under the issuer |
| `mcp()` is needed | ❌ Not needed. The provider exports `oauthProviderResourceClient` (`verifyBearerToken`, `getProtectedResourceMetadata`), `createResourceServerChallenge` and `oauthProviderAuthServerMetadata`. `@better-auth/mcp` is not installed |
| Token verification outside Next.js | ✅ `oauthProviderResourceClient(auth).getActions().verifyBearerToken(token, { verifyOptions: { audience, issuer } })` reads the keys in process and caches them for 5 minutes (refetch on an unknown `kid`, 30 s cooldown). R5's cache is the library's, not ours |
| The access token | An EdDSA JWT (`typ: at+jwt`) with `sub` (user), `aud` (`{origin}/mcp`), `client_id`/`azp`, `scope`, `sid` (the approving browser session), `iss`, 1-hour `exp`. It is **not** stored in `oauthAccessToken`; only the refresh token is stored (with `sessionId`) |
| A resource must be registered | ⚠️ A `resource` not in `oauthResource` is refused (`invalid_target`). PPM inserts the row for `{origin}/mcp` (insert-or-ignore, once per isolate per origin) before the provider handles `/oauth2/authorize` and `/oauth2/token` |
| OAuth error answers | ⚠️ Our `/api/auth` error mapping turned `invalid_grant` into `VALIDATION_FAILED`. Responses of `/api/auth/oauth2/*` and `/api/auth/jwks` must pass through unmapped |
| Sign-in resumes the flow | The sign-in page sends the signed query as `oauth_query` in the sign-in body; the provider's `after` hook then answers with the next URL (consent) |
| `createMcpHandler` in workerd | ✅ `initialize` (2025-11-25) returns `instructions`; `tools/list` shows the JSON schema and annotations; `fromJsonSchema(schema, new CfWorkerJsonSchemaValidator())` validates arguments (bad input → `isError`); `GET` answers 405. Answers stream as SSE unless the client accepts only JSON |
| Discovery documents | The provider's own `/.well-known` path under `/api/auth` stays closed; PPM serves the root paths itself with the provider's metadata helper (R6) |

## Custom modules

| Module | Why hand-written |
|---|---|
| `apps/server/src/mcp/access.ts` | Our route map; no library knows our routes (R4) |
| `apps/server/src/mcp/generate.ts` | Generator from our OpenAPI document to tool shapes, about 150 lines (R7) |
