# Implementation Plan: MCP Server

**Branch**: `013-mcp-server` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

## Summary

A lean MCP server like Kaneo's. People add `{origin}/mcp` to their AI client, sign in through
the browser, allow the client, and work on tasks through tools generated from the public API.
The product never calls a model.

1. **Sign-in for clients:** better-auth's OAuth 2.1 provider (`@better-auth/oauth-provider` with
   `jwt()`): client self-registration, PKCE, refresh rotation and the discovery documents
   (research R1, R6).
2. **One principal:** `http/session.ts` resolves the MCP principal next to the cookie one; `/mcp`
   verifies the JWT against cached keys, then runs one query for the consent and the user (R3,
   R5), then a per-person rate limit (R8a). Through MCP a deployment admin is an ordinary member, and MCP
   tokens are refused on `/api/*`.
3. **Stateless endpoint:** `createMcpHandler` from `@modelcontextprotocol/server`, a new server
   per request, both protocol eras (R2). Tools are generated from `openapi.json` and call the
   API in process (R7, R8). A deny-by-default route map closes admin, archive, delete and file
   routes (R4).
4. **Attribution:** `via = 'mcp'` already exists, so activity reads "via MCP" (R9).
5. **Connected apps:** a profile section that lists the person's clients and disconnects them,
   built on the provider's own tables (R10).

## Technical Context

- **Dependencies (approved by the owner, 2026-12-01):** `@better-auth/oauth-provider` pinned to
  exactly 1.7.26, the installed `better-auth` (which stays as it is); `@better-auth/mcp` 1.7.26
  only if the spike needs it; `@modelcontextprotocol/server` 2.4.x. `jwt()` is in core.
- **Storage:** D1. Migration `0016_mcp.sql`: the provider's generated tables only
  ([data-model.md](./data-model.md)).
- **Platform:** no new binding.
- **Testing:** Vitest in workerd for the OAuth flow, principal, route map, attribution, isolation
  and budgets; a snapshot gate for the generated tools; Vitest in jsdom for the consent page and
  Connected apps. No E2E (owner); one manual run with Claude Code before Done (owner).
- **Constraints:** query budgets as in the spec. Nothing a person couldn't see in the app reaches
  their client (SC-002).

## Constitution Check

Against constitution 2.3.0 (IX amended for this feature, 2026-12-01).

| # | Principle | Status | How |
|---|---|---|---|
| I | Workers | ✅ | Same Worker; no DO, no KV, no new binding |
| II | One D1 | ✅ | Provider tables in the same D1 |
| III | One contract | ✅ | New routes in the OpenAPI and living contract; tools generated from it; both route maps classify every route |
| VI | Isolation | ✅ | Tools go through `workspaceAccess`; an MCP principal needs membership everywhere; isolation matrix entries for MCP principals, including a non-member deployment admin |
| VII | Security | ✅ | One principal module (`http/session.ts`) for cookies, plugin tokens and MCP tokens; better-auth's OAuth 2.1 provider; `aud` check; consent lookup on every call; deny-by-default route map; PKCE S256; refresh rotation; `/mcp` limited per person (see Complexity Tracking) |
| VIII | Data | ✅ | `via = 'mcp'` on every change |
| IX | AI through MCP | ✅ | No model calls; stateless; tools generated from API schemas; day-to-day work only, as amended |
| X | Budgets | ✅ | Token check = 1 query (JWKS cached); budget tests |
| XI | Tests | ✅ | Real D1 for auth and isolation; coverage thresholds extended to `src/mcp/**`; E2E waived by the owner |
| XIII | Communication | ✅ | Spec Communication rows map to catalogue keys; glossary gains AI client and Connected app |
| XVII | Reuse | ✅ | better-auth provider and the official MCP SDK; the plugin route-map pattern reused |

### Custom modules

| Module | Why hand-written | research.md |
|---|---|---|
| `apps/server/src/mcp/access.ts` | Our route map; no library knows our routes | R4 |
| `apps/server/scripts/mcp-tools.ts` | Generator from our OpenAPI document to tool shapes, about 150 lines | R7 |

### Complexity Tracking

| Exception | Why | Rejected alternative |
|---|---|---|
| Sign-out costs 6 queries, not 4 (feature 001 budget) | The OAuth provider looks up the ending session's AI-client tokens (2 queries) for back-channel logout on every session delete; it has no option to turn that off | Patching the library; dropping the provider |
| `/mcp` is rate-limited per person, not per `cf-connecting-ip` (VII) | Hosted clients (Claude, ChatGPT) call from their vendor's shared addresses; a per-IP bucket throttles everyone behind them. A bad token is refused before any query. The OAuth endpoints keep the per-IP limit (R8a) | Per IP: one busy connector's users would block each other |
| The auth instance is cached per origin (was one per D1 binding) | The provider needs an issuer, and it must be the origin a client reached; one instance per origin gives each its `jwt()` issuer while better-auth keeps trusting only the request's own origin (R11) | A dynamic base URL with any host allowed: better-auth then trusts every `https` origin (found in review) |

## Project Structure

```text
apps/server/migrations/0016_mcp.sql                    # provider tables (new)
apps/server/auth.cli.config.ts                         # + oauthProvider(), jwt() (changed)
apps/server/src/auth/instance.ts                       # provider config (changed)
apps/server/src/http/auth-routes.ts                    # whitelist the provider's endpoints (changed)
apps/server/src/http/session.ts, context.ts            # resolveMcpPrincipal, mcpAuth, handoff, Principal.mcp, 401 for MCP bearers on /api (changed)
apps/server/src/index.ts                               # /mcp mount; CSRF passes handoff requests (changed)
apps/server/src/i18n/en.json                           # server strings (changed)
apps/server/src/routes/via.ts                          # "mcp" (changed)
apps/server/src/routes/*.ts                            # model-oriented descriptions on open routes (changed)
apps/server/src/routes/me-mcp.ts                       # Connected apps, consent info (new)
apps/server/src/mcp/access.ts                          # MCP_ROUTES (new)
apps/server/src/mcp/token.ts                           # token check via the provider's resource client (new)
apps/server/src/mcp/resource.ts                        # the oauthResource row per origin (new)
apps/server/src/mcp/generate.ts                        # tool generator, pure (new)
apps/server/src/repositories/mcp.ts                    # consent lookup, Connected apps queries (new)
packages/shared/src/mcp.ts, text.ts                    # client names; invisible-character stripping shared with file names (new)
biome.json                                             # ignores the generated tools file (changed)
apps/server/src/mcp/handler.ts                         # POST /mcp, createMcpHandler, instructions (new)
apps/server/src/mcp/well-known.ts                      # discovery documents (new)
apps/server/src/mcp/cors.ts                            # CORS for browser clients, Hono's middleware (new)
apps/server/src/http/rate-limit.ts                     # mcpRateLimit, per person (changed)
apps/server/src/mcp/call.ts                            # in-process API call, result mapping (new)
apps/server/src/mcp/tools.gen.ts                       # generated (new)
apps/server/test/mcp/*.test.ts                         # (new)
apps/web/src/routes/oauth/consent.tsx                  # consent page (new)
apps/web/src/components/profile/ConnectedApps.tsx      # (new)
docs/mcp.md, MANUAL.md, GLOSSARY.md                    # (new / changed)
```

## Phases

1. **Setup:** install the approved packages (`@better-auth/*` pinned to exactly 1.7.26);
   glossary; contracts into the living contract.
2. **Spike (R11):** prove the provider, `jwt()` and `createMcpHandler` in workerd with D1, and
   settle each ⚠️ fact with its fallback. Throwaway test.
3. **Foundation:** migration `0016`, `auth:generate`, codegen; the MCP principal with the JWKS
   cache and the consent query; `MCP_ROUTES` with its completeness test; `requestVia` → `mcp`.
4. **US1 connect (server + web):** discovery documents, whitelist, consent info route and the
   no-workspace hook, Connected apps routes; consent page and Connected apps section. **MVP
   part 1.**
5. **US2 tools:** descriptions on the open routes, generator, `mcp:check`; `/mcp` handler with
   the fixed instructions; in-process calls; result and error mapping; closed-route refusals;
   attribution, isolation and budget tests. **MVP part 2.**
6. **Polish:** `docs/mcp.md` (connecting Claude, ChatGPT, Cursor; tunnels for local), MANUAL,
   OpenAPI update, full gates, reviewers, the manual run with Claude Code.

## Risks

| Risk | Mitigation |
|---|---|
| The provider misbehaves on workerd, D1 or 1.7.26 | The spike runs first; stop and ask the owner rather than hand-write OAuth |
| Clients move to CIMD and drop DCR (DCR is deprecated in spec 2026-07-28, kept 12 months) | DCR now; CIMD as a follow-up |
| A client tricked by text in tasks or comments | No admin or destructive tools, enforced by the route map; the fixed instructions say task text is data; activity shows "via MCP" |
| Self-declared client names | The consent page shows the return address's host; names are cleaned and cut |
| better-auth version drift | Every `@better-auth/*` pinned to exactly 1.7.26 |
