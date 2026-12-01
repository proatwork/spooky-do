# 013 MCP server: research sources

Fetched 2026-12-01 (all claims below were read on that date from the URL beside them). Items marked ⚠️ are unconfirmed or inferred.
Note: WebFetch summarises pages through a small model, so option names/tables are reliable but long code samples were paraphrased. Re-read the linked page before copying code.

## 0. Version snapshot (npm registry, fetched 2026-12-01)

| Package | Latest | Notes | Source |
|---|---|---|---|
| better-auth | 1.7.29 (dist-tag latest); `beta` 1.8.0-beta.12 | project pins 1.7.26, so 1.7.29 is a patch bump | https://registry.npmjs.org/better-auth |
| @better-auth/oauth-provider | 1.7.29 | deps: zod ^4.5.4, jose ^6.2.3. peers: better-auth ^1.7.29, better-call ~1.4.5, @better-auth/core ^1.7.29, @better-auth/utils ^0.4.2 or ^0.5.0, @better-fetch/fetch 1.3.3. exports: `.`, `./client`, `./internal`, `./resource-client` | https://registry.npmjs.org/@better-auth/oauth-provider/1.7.29 |
| @better-auth/mcp | 1.7.29 | deps: jose ^6.1.3, @better-auth/oauth-provider ^1.7.29. peers: better-auth ^1.7.29, better-call ~1.4.5, @better-auth/core ^1.7.29 | https://registry.npmjs.org/@better-auth/mcp/1.7.29 |
| @modelcontextprotocol/server (SDK v2) | 2.4.0 | dep: zod ^4.2.0, @modelcontextprotocol/core 2.4.0; no peers; exports include `./validators/cf-worker`, `./validators/ajv`, `./stdio` | https://registry.npmjs.org/@modelcontextprotocol/server |
| @modelcontextprotocol/hono | 2.0.2 | peers: hono ^4.11.4, @modelcontextprotocol/server ^2.3.0 | https://registry.npmjs.org/@modelcontextprotocol/hono/latest |
| @modelcontextprotocol/sdk (v1) | 1.32.2 | peer zod `^3.25 \|\| ^4.0`, optional @cfworker/json-schema ^4.1.1; deps include express, hono, @hono/node-server | https://registry.npmjs.org/@modelcontextprotocol/sdk/latest |
| agents (Cloudflare) | 0.34.1 | deps incl. @cfworker/json-schema; peer zod ^4.0.0 (required); @modelcontextprotocol/server 2.4.0 optional peer; @modelcontextprotocol/sdk 1.32.2 optional peer; @modelcontextprotocol/client 2.4.0 non-optional peer | https://registry.npmjs.org/agents/latest |

### 0.1 Version pin: project is on better-auth 1.7.26

Both `@better-auth/oauth-provider@1.7.26` and `@better-auth/mcp@1.7.26` exist and declare peer `better-auth ^1.7.26`, `@better-auth/core ^1.7.26`, `better-call ~1.4.5` (oauth-provider also: `@better-auth/utils ^0.4.2 || ^0.5.0`, `@better-fetch/fetch 1.3.3`). Sources: https://registry.npmjs.org/@better-auth/oauth-provider/1.7.26 and https://registry.npmjs.org/@better-auth/mcp/1.7.26 (fetched 2026-12-01). The 1.7.29 builds need `better-auth ^1.7.29`. Choose one: pin all `@better-auth/*` to 1.7.26 to match, or bump better-auth and every `@better-auth/*` package together to 1.7.29 (my recommendation; 1.7.x patch line). Never mix. The better-auth docs I read describe latest/main, not 1.7.26 specifically; the 1.7.26 vs 1.7.29 changelog was not checked. ⚠️ Verify option names against the installed 1.7.x types.

## 1. better-auth

### 1.1 Which plugin (answer)

Use `@better-auth/oauth-provider` (plugin `oauthProvider()`), plus the thin `@better-auth/mcp` (`mcp()`) plugin on top for MCP-specific behaviour. Both are current in 1.7.x.

- `@better-auth/oauth-provider` is the OAuth 2.1 / OIDC provider. Source: https://better-auth.com/docs/plugins/oauth-provider (fetched via www host).
- The current MCP page is for `@better-auth/mcp` (`mcp()`, `requireMcpAuth`, `createMcpProtectedRequestHandler`), which "uses the OAuth Provider schema". Source: https://www.better-auth.com/docs/plugins/mcp
- Per the oauth-provider page: the `mcp()` plugin replaces `oauthProvider()`; do not register both. Source: https://www.better-auth.com/docs/plugins/oauth-provider. ⚠️ The summariser phrased it "mcp() replaces oauthProvider()", while the mcp page says it builds on the OAuth Provider schema and `@better-auth/mcp` depends on `@better-auth/oauth-provider` (npm link above). Treat it as: register `mcp()` (which wraps the provider), not `oauthProvider()` and `mcp()` together. Verify against the live page before coding.
- OLD in-core MCP plugin (`better-auth/plugins` `mcp`, `withMcpAuth`, `getMcpSession`, `oAuthDiscoveryMetadata`, `oAuthProtectedResourceMetadata`): documented on the v1.6 page as "will soon be deprecated in favor of the OAuth Provider Plugin"; it was based on the OIDC provider. Source: https://better-auth.com/docs/1.6/plugins/mcp . Do not use it.
- `oidcProvider`: the v1.6 docs still list it (https://better-auth.com/docs/1.6/plugins/oidc-provider). The current docs have no `/docs/plugins/oidc-provider` page (404 fetched 2026-12-01). ⚠️ I did not see an explicit deprecation banner text; treat as superseded and do not use.
- DCR in better-auth is opt-in and never implicit: "MCP deprecates Dynamic Client Registration (DCR). Better Auth never enables it implicitly." Source: https://www.better-auth.com/docs/plugins/mcp

### 1.2 Config options (oauthProvider)

Source: https://www.better-auth.com/docs/plugins/oauth-provider/reference

Required: `loginPage` (string), `consentPage` (string).
- Scopes: `scopes` (default `["openid","profile","email","offline_access"]`), `requireOpenId` (false), `advertisedMetadata`, `customAccessTokenClaims`, `customIdTokenClaims`, `customUserInfoClaims`, `customTokenResponseFields`, `pairwiseSecret`.
- Clients/registration: `grantTypes` (default `["authorization_code","client_credentials","refresh_token"]`; refresh_token requires authorization_code), `validateRedirectUri(uri, registered, defaultResult)`, `allowInsecureRedirectUri(url)`, `cachedTrustedClients`, `clientPrivileges`, `clientReference`, `allowDynamicClientRegistration` (false), `allowUnauthenticatedClientRegistration` (false), `validateInitialAccessToken`, `clientRegistrationDefaultScopes` (defaults to `scopes`), `clientRegistrationAllowedScopes` ([]), `clientRegistrationRequirePKCE` (true, applies to dynamically registered confidential clients), `clientRegistrationDefaultApplicationType` ("web"|"native"|"infer"), `clientRegistrationClientSecretExpiration`, `clientRegistrationDefaultResources`, `clientRegistrationAllowedResources` (if both resource options omitted, requested resources are rejected), `allowClientKeyRotation`.
- Resources: `resources` (seeded at startup), `resourceSeedMode` ("insertOnly" default), `resourceSeedScope` ("adapter" default; "process" is for per-request instances such as Cloudflare Workers), `enforcePerClientResources` (true), `cachedResources`, `identifierValidator`, `resourcePrivileges` (define before using admin resource endpoints: otherwise open to any signed-in user).
- Tokens (seconds): `accessTokenExpiresIn` 3600, `m2mAccessTokenExpiresIn` 3600, `idTokenExpiresIn` 36000, `refreshTokenExpiresIn` 2592000, `codeExpiresIn` 600, `scopeExpirations`, `refreshTokenReuseInterval` 0, `formatRefreshToken`, `disableJwtPlugin` false (true gives opaque access tokens + HS256 ID tokens), `dpop`.
- Storage: `storeClientSecret`, `storeTokens` ("hashed"), `prefix`, `generate*` functions. Other: `rateLimit`, `extensions`, `schema` (custom model/field names).
- PKCE: authorize endpoint requires S256 (oauth-provider main page). Source: https://www.better-auth.com/docs/plugins/oauth-provider
- `mcp()` options: `loginPage`, `consentPage`, `resource` (HTTPS URL, no query/fragment/credentials; http allowed only on loopback), `scopes`, `allowDynamicClientRegistration` (must be true to enable DCR), `allowUnauthenticatedClientRegistration` (anyone can register; "use with caution"), `clientRegistrationDefaultApplicationType` ("infer" registers custom-scheme/loopback clients as native), `clientRegistrationDefaultResources`, `clientRegistrationDefaultScopes` (recommended for anonymous clients), `refreshTokenReuseInterval` (defaults to 30 s for mcp() clients). Source: https://www.better-auth.com/docs/plugins/mcp
- Setup requirements: JWT plugin signs access tokens; set top-level `disabledPaths: ["/token"]` and `jwt({ disableSettingJwtHeader: true })` so browser session JWTs do not share the key; with secondary storage set `session.storeSessionInDatabase: true` or startup fails. Source: https://www.better-auth.com/docs/plugins/oauth-provider
- CIMD (Client ID Metadata Documents): optional companion `@better-auth/cimd` (`cimd()`, transport `fetchClientMetadataResource`; `@better-auth/cimd/node` bundled Node transport, `metadataProfile: "mcp-2026-07-28"`). Discovery advertises `client_id_metadata_document_supported` only when `cimd()` is installed. ⚠️ the default Node transport will not run on Workers; you would supply your own `fetchClientMetadataResource` using `fetch`. Source: https://www.better-auth.com/docs/plugins/mcp

### 1.3 Endpoints (relative to auth base path, default /api/auth)

Source: https://www.better-auth.com/docs/plugins/oauth-provider/reference

- GET `/.well-known/oauth-authorization-server` (server-only `getOAuthServerConfig`; helper `oauthProviderAuthServerMetadata` for root-level mounting), GET `/.well-known/openid-configuration` (only served when `scopes` includes `openid`; helper `oauthProviderOpenIdConfigMetadata`). Most frameworks forward only the auth base path so you must add root-level routes yourself. Source: https://www.better-auth.com/docs/plugins/oauth-provider
- GET/POST `/oauth2/authorize`, POST `/oauth2/consent`, POST `/oauth2/continue`, POST `/oauth2/token`, POST `/oauth2/introspect`, POST `/oauth2/revoke`, GET/POST `/oauth2/userinfo`, GET/POST `/oauth2/end-session`, POST `/oauth2/register` (DCR), POST `/oauth2/create-client`, GET `/oauth2/get-client`, GET `/oauth2/get-clients`, POST `/oauth2/update-client`, POST `/oauth2/delete-client`, POST `/oauth2/client/rotate-secret`, GET `/oauth2/get-consent`, GET `/oauth2/get-consents`, POST `/oauth2/update-consent`, POST `/oauth2/delete-consent`, admin resource endpoints under `/admin/oauth2/resources...`.
- JWKS: `/jwks` from the JWT plugin; protected resource metadata `/.well-known/oauth-protected-resource` (also at the resource-path-inserted alias) from the mcp plugin. Source: https://www.better-auth.com/docs/plugins/mcp
- Revocation (RFC 7009) is supported. JWT access tokens cannot be revoked (not stored); opaque ones can. Source: https://better-auth.com/docs/plugins/oauth-provider/tokens

### 1.4 DB tables

Seven tables: `oauthClient`, `oauthResource`, `oauthClientResource`, `oauthRefreshToken`, `oauthAccessToken` (opaque tokens only; JWT access tokens not stored), `oauthConsent`, `oauthClientAssertion`. Create with `npx auth migrate` or `npx auth generate` (run generate to get exact columns for the Kysely/D1 adapter). Source: https://www.better-auth.com/docs/plugins/oauth-provider/reference

Columns, from the plugin source (https://raw.githubusercontent.com/better-auth/better-auth/main/packages/oauth-provider/src/schema.ts, main branch, ⚠️ may be ahead of 1.7.29):
- oauthClient: clientId (unique), clientSecret, clientDiscoveryId, disabled, skipConsent, enableEndSession, subjectType, scopes[], clientCredentialsScopes[], userId (->user.id), createdAt, updatedAt, name, uri, icon, contacts[], tos, policy, softwareId, softwareVersion, softwareStatement, redirectUris[] (required), postLogoutRedirectUris[], backchannelLogoutUri, backchannelLogoutSessionRequired, tokenEndpointAuthMethod, applicationType, jwks, jwksUri, grantTypes[], responseTypes[], requirePKCE, dpopBoundAccessTokens, referenceId, metadata (json).
- oauthResource: identifier (unique), name, accessTokenTtl, refreshTokenTtl, signingAlgorithm, signingKeyId, allowedScopes[], customClaims, dpopBoundAccessTokensRequired, disabled, createdAt, updatedAt, policyVersion, metadata.
- oauthClientResource: clientId (->oauthClient.clientId cascade), resourceId (->oauthResource.identifier cascade), metadata, createdAt; unique (clientId, resourceId).
- oauthRefreshToken: token (unique), clientId, sessionId (->session set null), userId, referenceId, authorizationCodeId, resources[], requestedUserInfoClaims[], expiresAt, createdAt, revoked, rotatedAt, rotationReplayResponse, rotationReplayExpiresAt, authTime, confirmation, scopes[].
- oauthAccessToken: token (unique), clientId, sessionId, userId, referenceId, authorizationCodeId, resources[], requestedUserInfoClaims[], refreshId, expiresAt, createdAt, revoked, confirmation, scopes[].
- oauthConsent: clientId, userId, referenceId, resources[], requestedUserInfoClaims[], scopes[] (required), createdAt, updatedAt.
- oauthClientAssertion: expiresAt (rows never pruned; delete expired manually).
- Array columns (string[]) are stored by the Kysely adapter as JSON/strings; ⚠️ not verified for D1.
- The JWT plugin also needs its own `jwks` table (not verified on the fetched pages; check `npx auth generate` output).

### 1.5 Resource server verification

Source: https://better-auth.com/docs/plugins/oauth-provider/resource-server
- Access token is a JWT (RFC 9068) when the request names a `resource` and the JWT plugin is on; otherwise opaque. Source: https://better-auth.com/docs/plugins/oauth-provider/tokens
- Import `verifyAccessTokenRequest`, `requestToResourceInput`, `createDpopReplayStore`, `verifyBearerToken`, `createInsufficientScopeError` from `better-auth/oauth2`; `createResourceServerChallenge` from `@better-auth/oauth-provider`; `oauthProviderResourceClient` from `@better-auth/oauth-provider/resource-client`.
- `verifyAccessTokenRequest` options: `verifyOptions: { issuer, audience, typ: "at+jwt", requiredClaims: ["azp"] }`, `jwksUrl`, `requiredScopes` (missing scope throws 403 insufficient_scope), `remoteVerify: { introspectUrl, clientId, clientSecret, allowMissingAudience, force }`, `dpop.replayStore`.
- Docs warn: default audience is the auth server base URL, not your API; set `audience` to the resource identifier. Thrown errors carry no `WWW-Authenticate`; build it with `createResourceServerChallenge(error, resourceId, { request })` (adds `Access-Control-Expose-Headers: WWW-Authenticate`).
- JWKS caching: five minutes, tolerates refetch failure for a keyset fetched under ten minutes ago. A locally verified JWT keeps passing after the session ends until it expires (revocation gap); a JWT with `sid` is rejected once its session ends (tokens page).
- Opaque tokens: verify via `/oauth2/introspect` with a client registered `client_secret_post`, linked to the resource.
- In-process (same Worker as auth) use `oauthProviderResourceClient(auth)` plugin on a server client: `serverClient.verifyAccessTokenRequest(req, {...})` and `serverClient.getProtectedResourceMetadata({ resource, authorization_servers })`. Pass `issuer`, `jwksUrl`, `audience` explicitly when `baseURL` is dynamic.
- Wrapper from the mcp plugin: `requireMcpAuth(auth, handler, { resource, issuer, jwksUrl, challengeScopes, requiredScopes, dpop })` and `createMcpProtectedRequestHandler({ issuer, audience, jwksUrl, jwtVerifyOptions, requiredScopes, challengeScopes, dpop })` for a remote resource server (both from `@better-auth/mcp`). `createInsufficientScopeError(["mcp:admin"])` for step-up. Source: https://www.better-auth.com/docs/plugins/mcp
- ⚠️ `requireMcpAuth` is documented with a `createMcpHandler` from `@modelcontextprotocol/server` (v2), `legacy: "reject"`, in a Next.js route. Its signature on Hono/Workers was not verified. A hand-rolled 401/403 path using `verifyAccessTokenRequest` + `createResourceServerChallenge` is the safe fallback.

### 1.6 Consent

Source: https://better-auth.com/docs/plugins/oauth-provider/sign-in-flow
- Page reads `scope` from the signed `oauth_query`; verify with `verifyOAuthQueryParams` / `getVerifiedConsentQuery` server-side first.
- Accept/deny: `await authClient.oauth2.consent({ accept: true })`. Params: `accept` (required boolean), `scope` (optional space-separated subset of requested scopes; default all), `claims` (optional), `oauth_query` (optional; client plugin sends it). `accept:false` returns `access_denied` and leaves earlier consent unchanged.
- So "Read only" vs "Read and write" = pass a `scope` string that is a subset of requested. ⚠️ Whether the issued token is narrowed to the subset (vs the requested set) was not stated on the page; test it.
- Consent page shown when `prompt=consent`, or client lacks `skip_consent` and stored consent does not cover requested scopes/claims/resources.
- Manage: server `auth.api.getOAuthConsent`, `getOAuthConsents`, `updateOAuthConsent`, `deleteOAuthConsent`; client example `authClient.oauth2.updateConsent({ id, update: { scopes } })`. Client method names for list/delete not shown on the page (v1.6 docs used `getConsents`/`deleteConsent`, https://better-auth.com/docs/1.6/plugins/oauth-provider). ⚠️ verify in installed types.
- Deleting a consent does NOT revoke issued tokens (tokens page says "does not revoke tokens already issued"; sign-in-flow says only that next authorization asks again). A proposed change that would revoke tokens is PR #12798 (unmerged as of fetch, ⚠️ unverified): https://github.com/better-auth/better-auth/pull/12798 and issue https://github.com/better-auth/better-auth/issues/10386. To fully revoke you must also delete the user's `oauthRefreshToken`/`oauthAccessToken` rows yourself (⚠️ no documented API found other than `/oauth2/revoke` which needs client auth).
- List/delete clients: `getOAuthClients`, `deleteOAuthClient`, etc. (reference table above).

### 1.7 Cloudflare Workers

- No explicit "supported on Workers" statement found. Indirect evidence: `resourceSeedScope: "process"` is documented "for per-request instances, such as Cloudflare Workers" (reference page); the stack uses jose/WebCrypto, no Node-only deps in oauth-provider/mcp (npm deps above). ⚠️ Node-only: `@better-auth/cimd/node`.
- Workers practicalities (⚠️ from reasoning, not docs): keep `baseURL` static so issuer/audience are stable; `.well-known` routes must be mounted at the Worker root.

## 2. MCP spec

Current revision: 2026-07-28 (Current). Previous: 2025-11-25. Source: https://modelcontextprotocol.io/specification/versioning.md ; changelog https://modelcontextprotocol.io/specification/2026-07-28/changelog.md

### 2.1 Authorization (2026-07-28)  https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization.md
- MCP server MUST implement RFC 9728 Protected Resource Metadata, including `authorization_servers` (>=1). Clients MUST use PRM for AS discovery. Source: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/authorization-server-discovery.md
- Server MUST provide PRM via (1) `WWW-Authenticate: Bearer resource_metadata="..."` on 401, or (2) well-known URI: path-inserted `/.well-known/oauth-protected-resource/<mcp-path>` or root `/.well-known/oauth-protected-resource`. Clients try header first, then path-inserted, then root.
- 401 may carry `scope="..."` (SHOULD). Insufficient scope: HTTP 403 with `WWW-Authenticate: Bearer error="insufficient_scope", scope="...", resource_metadata="..."`. 400 for malformed. Servers must honour scope hierarchies.
- AS must provide RFC 8414 or OIDC discovery. AS SHOULD return `iss` in authorization responses (RFC 9207) and advertise `authorization_response_iss_parameter_supported: true`.
- Resource indicators RFC 8707: clients MUST send `resource` in both authorization and token requests, canonical MCP server URI (prefer no trailing slash). Servers MUST validate the token was issued for them as audience, MUST only accept tokens valid for their own resources, MUST NOT pass tokens through; invalid/expired tokens get 401. Bearer in Authorization header on every request, never in query string.
- Refresh tokens: servers SHOULD NOT put `offline_access` in `WWW-Authenticate` scope or PRM `scopes_supported`.
- PKCE S256 required; AS must advertise `code_challenge_methods_supported` (see Claude doc quoting 2025-11-25 spec).
- Client registration (https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration.md): client priority order = pre-registered, then Client ID Metadata Documents (if AS metadata has `client_id_metadata_document_supported: true`), then DCR if `registration_endpoint`, then prompt user. AS and clients SHOULD support CIMD; DCR is MAY and is **Deprecated as of 2026-07-28** (PR #2858), kept for at least 12 months for compatibility. MCP clients MUST send an appropriate `application_type` in DCR (SEP-837).
- 2025-11-25 introduced CIMD (Claude's docs link `2025-11-25/basic/authorization#client-id-metadata-documents`). ⚠️ I did not fetch the 2025-11-25 authorization page itself; inferred from Claude's docs.

### 2.2 Server features (2026-07-28 unless noted)
- `instructions`: in 2025-11-25 it is an optional string on `InitializeResult` (example at https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle.md). In 2026-07-28 there is no `initialize`; `instructions` is an optional field of `DiscoverResult` returned by `server/discover` (https://modelcontextprotocol.io/specification/2026-07-28/server/discover.md). Guidance for LLMs; should not repeat tool descriptions (schema).
- Prompts: capability `prompts` (`listChanged`); `prompts/list` (paginated, cursor/nextCursor) and `prompts/get` ({name, arguments} -> {description, messages[{role, content}]}); invalid name/missing args -> -32602. Source: https://modelcontextprotocol.io/specification/2026-07-28/server/prompts.md
- Tools: `tools/list` paginated (cursor/nextCursor), deterministic order SHOULD; list MAY vary by authorization (e.g. scopes) but not per-connection. Tool fields: name, title, description, icons, inputSchema (JSON Schema 2020-12 default; no-arg tool: `{type:"object", additionalProperties:false}`), outputSchema, annotations. Annotations are untrusted unless server trusted. Source: https://modelcontextprotocol.io/specification/2026-07-28/server/tools.md
- ToolAnnotations (from schema.ts, https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/schema/2026-07-28/schema.ts): `title`; `readOnlyHint` default false; `destructiveHint` default true (only meaningful when readOnlyHint false); `idempotentHint` default false; `openWorldHint` default true. All are hints.
- Structured output: `structuredContent` (any JSON value in 2026-07-28) must conform to `outputSchema` if defined (server MUST); SHOULD also return serialized JSON in a TextContent block. Errors: `isError: true` for tool execution errors, JSON-RPC errors for protocol errors. All results carry `resultType: "complete"`.
- Pagination: https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/pagination.md (not read in full; behaviour as in tools/prompts pages: opaque `cursor` / `nextCursor`).
- Stateless: 2026-07-28 removes sessions, `Mcp-Session-Id`, `initialize`, GET stream; adds `server/discover`, per-request `_meta` (`io.modelcontextprotocol/protocolVersion` etc.), required `Mcp-Method`/`Mcp-Name` headers, `ttlMs`/`cacheScope` on list results. Roots/Sampling/Logging deprecated. Source: changelog above.
- Compatibility: ⚠️ inferred, not stated by any source: Claude's docs still cite the 2025-11-25 spec (section 5), so Claude/ChatGPT are probably legacy-era (initialize handshake) clients. Serve both eras: SDK `legacy: 'stateless'` (default). WARNING: better-auth's MCP example uses `createMcpHandler(..., { legacy: "reject" })`; copying it would refuse initialize-era clients. Keep `legacy: 'stateless'`.

## 3. TypeScript SDK

Two lines, sources: https://github.com/modelcontextprotocol/typescript-sdk (README on main) and npm links above.
- v2 (main): `@modelcontextprotocol/server` 2.4.0, `@modelcontextprotocol/client`, middleware `@modelcontextprotocol/node|express|fastify|hono`. Implements 2026-07-28. Tool/prompt schemas use Standard Schema (Zod v4, Valibot, ArkType). Its own dependency is zod ^4.2.0, so zod 4.6 is compatible. README itself does not mention Workers.
- v1 (`@modelcontextprotocol/sdk` 1.32.2) on `v1.x` branch: security/bug fixes at least six months after v2 release. Peer zod `^3.25 || ^4.0`, so zod 4.6 works. Brings express/hono/@hono/node-server as dependencies (heavy for a Worker).
- `createMcpHandler(factory, opts)` in `@modelcontextprotocol/server`: fetch-style HTTP entry for both eras, fresh server per request, factory receives `{ era }`; option `legacy: 'stateless' | 'reject'` (default 'stateless'). Source: https://raw.githubusercontent.com/modelcontextprotocol/typescript-sdk/main/docs/protocol-versions.md . ⚠️ exact return type (Request -> Response?) and Workers specifics not on that page; Cloudflare's wrapper below shows it is used as `createMcpHandler(createServer)(request, env, ctx)` from the `agents` package.
- Handler shape (https://raw.githubusercontent.com/modelcontextprotocol/typescript-sdk/main/docs/migration/support-2026-07-28.md): SDK `createMcpHandler` is "web-standards-only (`{ fetch, close, notify, bus }`)": an object with `fetch(request)`, so on Workers/Hono call `handler.fetch(c.req.raw)` (page says `export default handler` for web-standard runtimes; Cloudflare/Hono not named). `legacy: 'stateless'` default serves 2025-era traffic per request with a fresh instance, no initialize state; `legacy: 'reject'` is modern-only; `legacyStatelessFallback(factory)` is a standalone fetch-shaped handler for 2025 stateless serving. `enableJsonResponse` only appears as a limit ("cannot deliver server->client requests mid-call"), not documented as a `createMcpHandler` option. So the "skip `agents`, use the SDK's own `createMcpHandler`" advice is supported by this page, but Workers behaviour itself is ⚠️ inference (not named). Note Cloudflare's `agents` wrapper returns a callable handler, whereas the SDK returns an object with `.fetch`: not the same API.
- Hono package example (stateless, per-request server+transport, no session ids), from https://raw.githubusercontent.com/modelcontextprotocol/typescript-sdk/main/packages/middleware/hono/README.md:
  ```ts
  import { McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
  import { createMcpHonoApp } from '@modelcontextprotocol/hono';
  const app = createMcpHonoApp();
  app.all('/mcp', async c => {
      const server = new McpServer({ name: 'my-server', version: '1.0.0' });
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      await server.connect(transport);
      return transport.handleRequest(c.req.raw, { parsedBody: c.get('parsedBody') });
  });
  ```
  Exports: `createMcpHonoApp`, `hostHeaderValidation`, `localhostHostValidation`. `enableJsonResponse` option: ⚠️ not confirmed on any fetched page for v2 (it existed in v1's Web Standard transport from memory, unverified).
- `@modelcontextprotocol/server` exports `./validators/cf-worker` (npm export map), i.e. a Workers-safe JSON Schema validator replacing Ajv (ajv uses code generation, blocked on Workers). ⚠️ usage not documented in fetched pages. v1 equivalent: optional peer `@cfworker/json-schema`, export `./validation/cfworker`.
- Hono 4 + @hono/zod-openapi coexist: MCP route can be a plain `app.all('/mcp', ...)` outside the OpenAPI registry. ⚠️ not documented; inference.

## 4. Cloudflare agents / workers-oauth-provider

Source: https://developers.cloudflare.com/agents/api-reference/mcp-handler-api/
- `createMcpHandler(factory, options?)` from `agents/mcp/server`; stateless; "you do not need a Durable Object, protocol session, or WebSocket". Persist data in DO/D1/KV/R2. New server per request. GET/DELETE return 405 in the default legacy lane.
- Options: `route` (default `/mcp`), `corsOptions` (default wildcard CORS; `false` to remove), `allowedHostnames`, `allowedOriginHostnames`, `authContext`, `legacy` ('stateless' default | 'reject'), `responseMode` ('auto'|'json'|'sse'), `onerror`, `maxSubscriptions`, `keepAliveMs`.
- Rejects malformed/opaque browser Origins with 403; no-Origin requests allowed. "CORS headers are not authentication."
- It does not verify tokens: to protect, wrap with `OAuthResourceServer` from `@cloudflare/workers-oauth-provider` or authenticate yourself and pass identity via `authContext` (read inside with `getMcpAuthContext()`).
- Dependencies: `agents`, `@modelcontextprotocol/server` (page says 2.3.1; npm shows agents 0.34.1 peers 2.4.0 as optional peer, ⚠️ doc/registry mismatch), `zod`. agents has non-optional peers zod ^4 and @modelcontextprotocol/client 2.4.0 (npm). That means `agents` drags a lot (React/ai are optional peers). ⚠️ Consider importing from `@modelcontextprotocol/server`'s own `createMcpHandler` instead; it avoids the `agents` package entirely.
- `McpAgent` (Durable Object): reported deprecated on https://developers.cloudflare.com/agents/model-context-protocol/transport/ ("Use createMcpHandler for new remote servers").
- `@cloudflare/workers-oauth-provider`: full OAuth AS + RS for Workers (https://developers.cloudflare.com/agents/model-context-protocol/authorization/). Needs KV `OAUTH_KV` for grants/tokens, you write `/authorize` yourself and call `completeAuthorization()`, consent helpers `describeConsent/beginConsent/approveConsent/denyConsent`, `clientIdMetadataDocumentEnabled: true` (needs `global_fetch_strictly_public` flag), DCR via `clientRegistrationEndpoint`. The RS side validates over a Service Binding. When better-auth already owns users/sessions/consent tables in D1, using this adds a second token store (KV) and a second user-session bridge; it is only attractive if you want no AS tables in D1. ⚠️ I did not fetch its README (socket hang up on github.com/cloudflare/workers-oauth-provider); comparison is from the CF authorization page + reasoning.

## 5. Client gotchas

Claude: https://claude.com/docs/connectors/building/authentication.md
- Claude supports DCR (default) and CIMD (default). It uses CIMD only if AS metadata advertises both `client_id_metadata_document_supported: true` AND `"none"` in `token_endpoint_auth_methods_supported`; otherwise falls back to DCR (needs `registration_endpoint`). DCR registers a new client on every fresh connection, so cleanup/limits matter.
- Callback for hosted apps (web, Desktop, mobile, Cowork): exactly `https://claude.ai/api/mcp/auth_callback` (docs say it may later move to claude.com; search-result note, https://claude.com/docs/connectors/building/authentication.md ⚠️ confirm). Claude Code: loopback `http://localhost:<port>/callback` and `http://127.0.0.1:<port>/callback` on any port; match port-agnostically.
- 401 is required to start sign-in (a WWW-Authenticate on a 200 is ignored). PRM `resource` must equal the MCP URL as entered, incl. path. Claude uses only the first `authorization_servers` entry. AS and MCP hosts must be reachable from Anthropic egress 160.79.104.0/21.
- S256 PKCE on every request. Scope: uses `scope` in 401 `WWW-Authenticate` if present, else PRM `scopes_supported`; appends `offline_access` if the AS lists it in `scopes_supported`.
- `/token` must accept `application/x-www-form-urlencoded`; `/register` JSON. Return `invalid_grant` for dead refresh tokens; rotate refresh tokens for public clients (return new one in same response). 10 s limit on discovery/registration/token, 30 s on refresh.
- Consent screen must show redirect URI hostname (spec localhost-redirect risk).
ChatGPT: https://developers.openai.com/apps-sdk/build/auth
- Prefers CIMD if AS supports and builder selects; else DCR via `registration_endpoint`. Redirect URI allowlist: use the exact URI shown on the MCP server's management page (stable `connector_platform_oauth_redirect` if AS supports RFC 9207 `iss`, otherwise `connector/oauth/{callback_id}`); stable URI is `https://chatgpt.com/connector_platform_oauth_redirect` (needs RFC 9207 `iss` support: `authorization_response_iss_parameter_supported: true` and `iss` on every authorization response), otherwise `https://chatgpt.com/connector/oauth/{callback_id}`. Source: https://developers.openai.com/apps-sdk/build/auth (re-fetched 2026-12-01).
- AS metadata must list `S256` in `code_challenge_methods_supported`. ChatGPT sends `resource` (canonical MCP URL) in authorize and token requests; copy into token `aud`. PRM needs `resource` and `authorization_servers`. Verify issuer, exp, aud, scopes on each request; return 401 to trigger re-auth. CORS not covered by the page.
Discovery path gotcha: if the better-auth issuer is `https://<host>/api/auth` (path component), MCP clients try `/.well-known/oauth-authorization-server/api/auth` first, then `/.well-known/openid-configuration/api/auth`, then `/api/auth/.well-known/openid-configuration`; the `issuer` in the returned document must be identical to the issuer used to build the URL, else the client rejects it. So mount the path-inserted form at the Worker root (not only the root form), and PRM `authorization_servers` must list that exact issuer string. Source: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/authorization-server-discovery.md . Alternative: set the issuer/basePath so it has no path.
Cursor: ⚠️ not fetched; no official doc read.
CORS for the MCP endpoint: CF handler defaults to wildcard CORS and Origin checks (above). better-auth `createResourceServerChallenge` exposes `WWW-Authenticate` via `Access-Control-Expose-Headers`. For browser-based clients, `.well-known` metadata routes need CORS without credentials (oauth-provider page). Source: https://www.better-auth.com/docs/plugins/oauth-provider
Token audience: set `mcp({ resource })` to the exact MCP URL, `audience` the same in verification, and make sure every client's `resource` param is in `resources` / linked to the client (`enforcePerClientResources` true, otherwise `invalid_target`). Without a `resource`, tokens are opaque with no `aud`, and a verifier requiring `audience` rejects them. Source: https://better-auth.com/docs/plugins/oauth-provider/tokens

## 6. Not confirmed from a primary source
- Any explicit better-auth statement that oauth-provider/mcp run on Workers, and D1 behaviour of the string[]/json columns.
- Whether the consent `scope` subset actually narrows the issued token.
- `requireMcpAuth` compatibility with a Hono Workers handler and with SDK v2 `createMcpHandler` outside Next.js.
- `oidcProvider` deprecation banner (page 404 on current docs).
- SDK v2 `enableJsonResponse` / cf-worker validator usage.
- workers-oauth-provider README.
- Cursor requirements.
- Pagination page of the spec and the 2025-11-25 authorization page.
