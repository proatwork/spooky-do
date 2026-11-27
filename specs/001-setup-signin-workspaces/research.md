# Research: Deployment Setup, Sign-In, and Workspaces

Phase 0 output for `/speckit-plan`, 2026-11-27. Two research agents checked these findings against
primary docs (developers.cloudflare.com, better-auth.com and its source, and npm/GitHub release
data). ⚠️ marks inference, or something not confirmed in the docs.

## R1. Toolchain and versions

**Decision**: pin these stable versions. Per the constitution's minimum-release-age rule, each is
at least 7 days old.

| Tool | Version |
|---|---|
| TypeScript | 7.0.x |
| Wrangler | 4.168.x |
| Hono | 4.13.19, because 4.13.23 is too new |
| `@hono/zod-openapi` | 1.6.x |
| zod | 4.6.x |
| better-auth | **1.7.27**, because 1.7.28 is too new. It includes its Kysely adapter. |
| Kysely | 0.29.9 |
| React | 19.3.x |
| Vite | 8.4.x |
| TanStack Router | 1.170.x |
| TanStack Query | 5.108.x |
| Tailwind | 4.3.x |
| Vitest | 4.1.x |
| `@cloudflare/vitest-plugin` | pinned exact |
| Playwright | 1.65.x |
| pnpm | 12.x |
| Biome | 2.6.x |

**Installed versions (2026-11-27, phase 1).** pnpm's `minimumReleaseAge` (7 days) rejected
several of the versions above, which were only hours too new on install day. These were pinned
instead: better-auth and `auth` **1.7.26**, Wrangler **4.165.0**, Vite **8.3.8**,
`@cloudflare/vitest-plugin` **1.8.5** (the plan's "`@cloudflare/vitest-plugin`"; it accepts
Vitest 4.1 or 5), Vitest **4.1.12**, TanStack Query **5.108.1**, i18next-cli **1.91.3**,
`@hookform/resolvers` **7.0.7**, pnpm **12.22.0**. kysely-codegen 0.20.0 needs
`better-sqlite3` below 13, so **12.11.1** is used. Build scripts are also allowed for
`esbuild` and `workerd`, Wrangler's own toolchain, whose postinstall verifies their binaries.
pnpm 12 reads `minimumReleaseAge` and `allowBuilds` from `pnpm-workspace.yaml`, not `.npmrc`.

**Additional packages from the dependency review (constitution XVII)**: **approved by the owner
on 2026-11-27**.

| Package | Purpose | Kind |
|---|---|---|
| partysocket@1.3.0 | Live-channel client reconnect (R10) | runtime, browser |
| react-easy-crop@6.2.5 | Avatar square-crop UI (R11) | runtime, browser |
| i18next-cli@1.93.0 | `i18n:check` (R18) | dev only |
| kysely-codegen@0.20.0 | Kysely types from the migrated schema (R16). Pulls in `better-sqlite3`, a native addon, as a dev-only dependency. | dev only |
| `auth`@1.7.27 | better-auth's command-line tool, used to generate the auth table SQL (R16) | dev only |

**Dropped**: drizzle-orm, drizzle-kit and `@better-auth/drizzle-adapter`, because the owner chose
Kysely.

**Rationale**:
- TypeScript 7 is the stable release.
- better-auth 1.8 is still in beta.
- Vitest 4.1 is what Cloudflare documents for its test plugin.
- `@cloudflare/vitest-plugin` depends on a beta miniflare build, so it is pinned exact.
- **pnpm build scripts:** allow them only for `better-sqlite3` and `@swc/core` (the latter comes in
  through i18next-cli), using `onlyBuiltDependencies`. Build scripts stay blocked for everything
  else.

**Alternatives**:
- oxfmt: still 0.x.
- Drizzle: replaced by Kysely at the owner's choice.
- arctic: no longer supported.
- reconnecting-websocket: last released in 2020.
- kysely-d1: no release in more than 12 months (R16).

## R2. Auth library: better-auth on Workers and D1

**Decision**: use better-auth 1.7.27 with its **built-in Kysely adapter**. `betterAuth({ database:
env.DB })` detects D1 by itself, loads a bundled D1 dialect and **turns transactions off on its
own** (`@better-auth/kysely-adapter`, `dist/index.mjs` lines 103–107). Plugins:
- **organization:** workspaces, members and invitations
- **admin:** deactivation (ban) and session revocation

**Instance lifecycle**:
- The `betterAuth()` instance is built **once per isolate for each `config_version`**, not once per
  request. Building it runs `createAuthContext` (plugin setup, provider factories), and provider
  configuration is read only at that moment, so a configuration change needs a new instance
  (R3).
- Bindings and `waitUntil` are imported from `cloudflare:workers` (`import { env, waitUntil }`),
  with `advanced.backgroundTasks.handler = waitUntil`.
- D1 doesn't hold open connections, so a cached instance is safe.
- `telemetry: { enabled: false }` is set explicitly. It's already off by default, but setting it
  keeps our "the only outbound calls go to Google and Microsoft" claim true.

**Rationale**: constitution VII and XVII. The library covers most of the spec, and our glue code is
bounded (R3–R8).

**What to watch**:
- Multi-step better-auth writes are **not atomic** on D1. Our own multi-statement writes use
  `env.DB.batch()` (R16).
- Set `advanced.ipAddress.ipAddressHeaders: ["cf-connecting-ip"]`.
- On workerd, better-auth skips its verification-consume lock, so the setup claim and invitation
  acceptance take their own guard rows (R5, R6).
- **Never call better-auth's `getMigrations` or `migrate` at runtime or during deploy.** Schema
  changes go only through Wrangler migrations (R16).

**Alternatives**: hand-rolled auth (violates VII and XVII), or a hosted identity provider (an
external dependency for every deployment).

## R3. Runtime-configurable Google and Microsoft sign-in

**Decision**:
- **Storage:** provider configuration lives in D1 (`sign_in_provider`), and client secrets are
  encrypted (R12).
- **Building providers:** the `socialProviders` configuration is built from D1 when the cached auth
  instance is built (R2).
- **Picking up changes:** isolates check `config_version` at most every 30 seconds, and rebuild the
  instance when it changes. That's a small memo of about 15 lines.
- **Sign-up control (defect fix from the dependency review):** both providers set
  **`disableImplicitSignUp: true`**, and **never `disableSignUp: true`**.
  - With `disableSignUp`, better-auth refuses to create a user before
    `databaseHooks.user.create.before` even runs (`callback.mjs:153`, `link-account.mjs:297`). That
    would break social invitations and auto-join.
  - Instead, only our own routes start a provider sign-in that may create an account. They do it
    by calling `auth.api.signInSocial` with `requestSignUp: true`.
  - The single gate stays `user.create.before` (R6).

**The "Test" action** reuses better-auth's own provider code from `better-auth/social-providers`:
- `google({...})` / `microsoft({...})` with `createAuthorizationURL`, then
  `validateAuthorizationCode`, then `getUserInfo`
- `generateRandomString` from `better-auth/crypto` for the state and PKCE verifier

So the Test exercises exactly the endpoints, PKCE and client authentication that a real sign-in
uses. For Microsoft, `getUserInfo` also returns the `tid`, which confirms the configured tenant ID.

**The Test uses the real callback path.** A Hono route mounted *before* the better-auth handler
catches callbacks on the real `/api/auth/callback/{provider}` that carry a test-only `state`. That
proves the real redirect URI is registered with the provider. Every other callback passes through
to better-auth. The separate `/test/callback` URI is dropped.

**Alternatives**:
- arctic: npm marks it as no longer supported.
- oauth4webapi: a second OAuth implementation next to better-auth's.
- Environment-variable providers: the owner requires runtime configuration.

## R4. Microsoft and Google email verification

**Finding**: better-auth's Microsoft provider sets `emailVerified` from the `email_verified` claim.
Entra doesn't send that claim by default, so **Microsoft emails count as unverified by default**.
better-auth's own docs say Microsoft's email is "tenant-mutable and never verified by Microsoft"
(the nOAuth class of attack). 1.7 uses `oid` as the account id.

**Decision**:
- **Account linking** is never implicit: `accountLinking.disableImplicitLinking: true` and
  `trustedProviders: []`.
  - Linking happens only from the person's profile while they're signed in (`linkSocial`), or
    automatically when the provider's email is verified *and* trusted per the rules below.
- **When a Microsoft email counts as verified**: only when the admin has entered the company's own
  **tenant ID** and the sign-in comes from that tenant.
  - In the company's own tenant, the company's IT controls the email addresses.
  - Accounts from any other tenant, and personal accounts, are treated as unverified. They can still
    **accept invitations**, which the grilling session allowed for any account. They can't
    auto-join or auto-link.
- **When a Google email counts as verified**: when Google reports `email_verified`. ⚠️ Confirm the
  claim mapping in better-auth's Google provider source during implementation.
- **Domain enforcement uses verified emails only.** While "Require company email domains" is
  on, a provider email counts as on a company domain only when it is verified under the rules
  above. Otherwise anyone could create a Microsoft tenant, set `ana@acme.com` as an email, and
  pass enforcement with a forwarded invitation link. An unverified provider email is treated as
  outside the domains.
- **Spec impact**: this refines the spec assumption "Google and Microsoft are trusted to confirm
  verified email addresses". The spec's Assumptions section has been updated to match.

**Alternatives**:
- Trusting Microsoft's email everywhere: an account-takeover risk. Rejected.
- Requiring an email-link check: needs email, which isn't configured in this feature.

## R5. Setup code and claiming the deployment

**Decision**:
- `SETUP_CODE` is an **optional** Worker secret. It is not listed in `secrets.required`, so a
  missing code shows the explanation screen (FR-003) instead of failing the deploy.
- `AUTH_SECRET` and `SECRETS_KEY` **are** listed in `secrets.required`, so a deploy without them
  fails (constitution VII).
- **Comparing the code**: take the SHA-256 of both the entered and the stored code, then compare
  with `crypto.subtle.timingSafeEqual`. Hashing first gives equal lengths and hides the code's
  length.
- **Claiming exactly once**:
  1. `INSERT INTO deployment_state (id, claim_started_at) VALUES (1, ?) ON CONFLICT DO NOTHING
     RETURNING id`. Only the request that gets a row back proceeds.
  2. That request creates the admin through better-auth's server API.
  3. It then marks the deployment claimed.
  4. If user creation fails, the guard row is deleted so the deployment can be claimed again. ⚠️
     If the Worker dies between steps 1 and 4, a stale guard older than 2 minutes is ignored.

**Alternatives**: a code printed in the deploy output. Rejected in grilling, because it leaks
through CI logs.

## R6. Account creation: invitations, auto-join and the setup claim

**Finding**: the organization plugin's `acceptInvitation` needs an **already signed-in user whose
email matches**. Nothing in the docs creates an account from an invitation.

**Decision**: one server-side "account creation gate" covers all three ways an account can be
made.
- **Password invitee**:
  1. `POST /api/invitations/{id}/accept` checks the invitation (pending, not expired, and allowed
     by domain enforcement).
  2. It creates the user through the admin plugin's `createUser`, with the invited email and the
     chosen password.
  3. It adds the membership through `addMember`, which is server-only.
  4. It marks the invitation accepted and signs the person in.
- **Google/Microsoft invitee**: the invitation ID travels inside better-auth's own OAuth state.
  - Our route validates the invitation first, then calls `addOAuthServerContext({ invitationId })`
    in a `hooks.before` on `/sign-in/social`.
  - During the callback, `user.create.before` reads it back with `getOAuthState().serverContext`.
    Both functions come from `better-auth/api`.
  - The state is signed, single-use and expires after 10 minutes, and the client can't fake it.
    That replaces the custom encrypted cookie.
  - **Spike result (2026-11-27):** proven by apps/server/test/auth/oauth-server-context.test.ts.
    The test runs a real callback with only the provider's token endpoint mocked. The invitation
    ID set by `addOAuthServerContext` is read back on the callback, client-supplied
    `additionalData` can't stand in for it, and a sign-in without it is refused with `NO_ACCESS`.
    The signed-cookie fallback isn't needed.
  - The rest of the gate is unchanged: The callback handler runs the same gate, then creates the user and
  account. Any provider email is accepted unless domain enforcement is on.
- **Auto-join**: on a provider sign-in with no existing account, the gate allows creation only if:
  - the email is verified (R4)
  - its domain is a company domain
  - at least one workspace has auto-join on

  The person is then added to every workspace that has auto-join on.
- **Enforcement point**: `databaseHooks.user.create.before` refuses every creation that doesn't
  carry a gate approval in request context. ⚠️ The docs don't say whether the hook fires for every
  creation path, so tests cover each path.
- **Domain checks** in the gate always use the verified-email rule from R4. An unverified email
  never satisfies a company-domain check, whether for auto-join or for enforcement.
- **The `rejected` status:** the organization plugin's `rejectInvitation` writes
  `status='rejected'`. We don't expose that endpoint, but `rejected` is still added to the
  `CHECK`, so the column accepts every value the plugin can write.
- **Preventing double acceptance**: invitation acceptance takes a guard (`UPDATE invitation SET
  status='accepting' WHERE id=? AND status='pending'`, which must change exactly 1 row).

**Alternatives**: `emailAndPassword` sign-up left open with hooks. Rejected: closed sign-up is
safer, because only explicit gate paths can create users.

## R7. Deployment admins as Admin in every workspace

**Finding**: the organization plugin has no superuser bypass.

**Decision**:
- A deployment admin is a user whose admin-plugin `role` is `deployment_admin`. Everyone else has
  `user`.
- Our authorization layer (Hono middleware plus the repository) treats `deployment_admin` as Admin
  in every workspace, **without member rows** (FR-016a). For everyone else it calls the
  organization plugin's permission check.
- Our own endpoints wrap the organization plugin's endpoints, so the bypass is enforced in one
  place. The plugin's client routes are not exposed directly.
- **Creating a workspace**: whoever creates it, even a deployment admin, becomes an explicit
  `admin` member (`creatorRole: "admin"`). A new workspace therefore always has at least one
  workspace admin (FR-015). The creator can then appoint others, and leave once someone else is
  admin.
- **Roles**: `admin`, `member` and `viewer`, defined with `createAccessControl`. The built-in `owner` role is never assigned. ⚠️ Test that the plugin
  works without `owner`.
- **Spike result (2026-11-27):** the plugin accepts admin, member and viewer, answers permission
  checks for each and rejects `owner` (apps/server/test/auth/org-roles.test.ts). No fallback needed.
- **Implementation note:** invitations, acceptance and direct adds write the plugin's `member` and
  `invitation` tables through our repositories instead of calling the plugin's endpoints. Those
  endpoints require an explicit membership, so they would refuse deployment admins (FR-016a), and
  our writes go in one `batch()` with their audit entry.

**Alternatives**: automatically adding member rows for deployment admins in every workspace.
Rejected: those rows aren't atomic on D1 and need a reconcile job.

## R8. Sign-in lockout (5 failures per account + IP, 15 minutes)

**Finding**:
- The Workers Rate Limiting binding allows only 10-second or 60-second periods, and it counts per
  location.
- better-auth's limiter counts requests per IP and path, not failures per account.

**Decision**:
- A `login_attempt` table in D1, keyed by `(email_lower, ip)`. The IP comes from `getIP(request, options)`
  in `better-auth/api`, which applies the same `ipAddressHeaders` and IPv6 /64 grouping as
  better-auth's own limiter, so we don't write a second IP parser.
- `hooks.before` on `/sign-in/email` rejects with 429 and a `retryAfter` while the key is locked.
- `hooks.after` counts each failure with a single statement (`INSERT … ON CONFLICT DO UPDATE`),
  which is atomic without a transaction. It locks the key at 5 failures, and deletes the row on
  success.
- Rows older than 15 minutes are deleted opportunistically on write.
- ~~better-auth's own limiter stays on, with `storage: "database"`, as a coarse flood guard.~~
  **Changed in implementation (2026-11-27):** that limiter cost 2 D1 queries on every
  `/api/auth` request. The coarse per-IP flood guard is the **Workers Rate Limiting binding**
  (`AUTH_RATE_LIMITER` in wrangler.jsonc, 30 requests per 60 s per IP and path, keyed by
  `cf-connecting-ip`), which uses no D1 queries. Its per-location counting is acceptable for a
  flood guard; the per-account lockout above remains the real defence. better-auth's limiter is
  off and there is no `rateLimit` table. better-auth's runtime schema check is also off
  (`advanced.database.validateSchema: false`), because it introspected every table on each new
  isolate; kysely-codegen `--verify` and the test suite check the schema instead.

**Alternatives**:
- Locking per account only: anyone could lock a colleague out on purpose. Rejected in grilling.
- A Durable Object counter: needless for this volume.

## R9. Password hashing

**Finding**:
- better-auth's default is scrypt with N=16384, r=16, p=1, which uses about 32 MB per hash. It
  uses `node:crypto` scrypt, which is native on Workers via `nodejs_compat`, or falls back to
  `@noble/hashes` in pure JS. ⚠️ Which branch workerd resolves is unverified.
- PBKDF2 through WebCrypto is native, but capped at 100,000 iterations on Workers. That is below
  OWASP's 600,000 for PBKDF2-SHA256.

**Spike result (2026-11-27, local workerd via `@cloudflare/vitest-plugin`)**:
- One hash takes about **30 ms**, one verify about **28 ms**, and 10 concurrent verifies about
  **280 ms** in total. They run one after another, so peak memory stays near one scrypt buffer
  (about 32 MB).
- That timing points to native `node:crypto` scrypt, not the pure-JS fallback.
- workerd can't report peak memory from inside a test, so the 32 MB figure comes from the
  scrypt parameters, not a measurement. Production CPU time can differ from local timing.
- **Decision: keep scrypt.** The PBKDF2 fallback isn't needed. The benchmark stays in CI as
  `apps/server/test/bench/password-hash.test.ts` with a 200 ms assertion (constitution VII).

**Original decision**:
- Keep scrypt. In the first implementation phase, a **spike task** benchmarks the CPU time and peak
  memory of hash and verify in workerd (constitution VII).
- Fall back to PBKDF2-SHA256 at 100,000 iterations, with a format prefix, only if scrypt exceeds
  200 ms of CPU or risks the 128 MB isolate limit under concurrent sign-ins.
- Set `minPasswordLength: 12`, with no complexity rules (FR-008a).

**Alternatives**: Argon2 through `@node-rs/argon2` uses native bindings and won't run on Workers.

## R10. Live connection (per-user channel)

**Decision**:
- **One Durable Object per user** (`UserChannel`, addressed by `getByName(userId)`), using
  WebSocket Hibernation (`ctx.acceptWebSocket`).
- The `GET /ws/user` upgrade first passes through Hono. Hono checks the session cookie and the
  `Origin` header, then forwards to the user's channel.
- The server pushes through an RPC call: `await env.USER_CHANNEL.getByName(userId).notify(msg)`.
- Pings are answered automatically by `setWebSocketAutoResponse`, without waking the object.
- The client reconnects with backoff. On reconnect, and on every API call, it re-checks the
  session, so a missed push can't leave access open.

**Rationale**:
- Revocation always targets one person, so a per-user channel needs no filtering.
- Hibernated sockets cost almost nothing.
- Project-level hubs (constitution X) come in feature 002, alongside this one.

**Testing caveat**: the Workers test runner doesn't support WebSockets with per-file isolation.
- `UserChannel` logic is tested through `runInDurableObject` and direct RPC.
- The full "screen locks within 5 seconds" flow is tested in Playwright (SC-003).

## R11. Avatars

**Decision**:
- **Upload:** through the Worker to the R2 binding, with `PUT /api/me/avatar`.
- **Size limit:** Hono's `bodyLimit({ maxSize: 2 MiB })` returns `AVATAR_TOO_LARGE` (413).
- **Type check:** a magic-byte allowlist for PNG, JPEG and WebP, in about 15 lines of our own
  code. A library such as `file-type` brings over 100 formats to check 3.
  - `Content-Type` is always set from the sniffed type, never taken from the client.
  - Responses add `X-Content-Type-Options: nosniff`.
- **Cropping:** the square crop happens in the browser with **react-easy-crop**.
  A canvas then produces the image (`createImageBitmap` plus `OffscreenCanvas.convertToBlob`).
- **Serving:** `GET /api/avatars/{key}` uses R2's conditional `get(key, { onlyIf: request.headers
  })`, `httpEtag` and `writeHttpMetadata`, and answers 304 when nothing changed. Keys are content
  hashes, so responses carry `Cache-Control: private, max-age=31536000, immutable`.
- **Provider avatars** stay as the provider's image URL until the person uploads their own.

**Alternatives**:
- Hono `etag()`: it hashes the body, while R2 already has an ETag.
- Presigned uploads: they don't work on custom domains.
- The Cloudflare Images binding: revisit later if we need real image decoding or EXIF
  stripping.

## R12. Secrets at rest

**Decision**:
- **Encryption:** `symmetricEncrypt` / `symmetricDecrypt` from `better-auth/crypto`, called with
  `key: { keys: new Map([[1, env.SECRETS_KEY]]), currentVersion: 1 }`.
  - That's XChaCha20-Poly1305 (via `@noble/ciphers`), with a versioned output of the form
    `$ba$1$<hex>`. Key rotation is built in.
  - The key must always be passed as that object. A plain string key gives an *unversioned*
    payload.
  - This replaces the hand-written AES-GCM envelope (constitution XVII).
- **Write-only:** secrets are never returned by the API. Responses only say `hasSecret: true`
  (FR-018).
- **Changing an enabled provider's credentials:** the new credentials are saved as *pending*. The
  current ones keep working until the pending ones pass "Test", and then replace them. Disabling a
  provider is always an explicit action, with the spec's "{n} people sign in only with…" dialog.

## R13. Static assets, SPA and API on one Worker

**Decision**: one Worker, configured with:

```text
assets: {
  directory: "../web/dist",
  binding: "ASSETS",
  not_found_handling: "single-page-application",
  run_worker_first: ["/api/*", "/ws/*"],
}
```

Everything else is served from static assets without running the Worker.

## R14. Email in this feature

**Decision**:
- There is an `EmailSender` port with a single adapter in this feature, `NotConfigured`, whose
  `isConfigured()` returns false. Every email-dependent branch (invitation email, self-service
  password reset) is written against the port and tested with a fake adapter.
- **Admin password reset**: the admin sets a temporary password. All of the person's sessions end,
  and `must_change_password` forces a new password at the next sign-in.

## R15. Live-update events and the outbox

**Decision**:
- This feature emits **no plugin-catalog events**. The outbox, dispatcher and plugin runtime arrive
  in feature 006, so nothing would consume the events yet.
- Feature 006 adds outbox writes for `member.joined` and `member.removed`. There's no
  Complexity Tracking entry, because constitution IV's outbox rule applies once events exist.
- Live notices, such as access revoked, go straight to the per-user channel (R10). They are UI
  signals, not catalog events.
## R16. Kysely on D1: queries, batches, migrations and types

**Decision**:
- **Dialect:** we keep our own D1 dialect for Kysely, about 60 lines in
  `src/repositories/d1-dialect.ts`. It's modelled on kysely-d1 (MIT, attribution kept), using
  Kysely's `SqliteQueryCompiler`, and its transaction methods throw.
  - Why not a library: better-auth's bundled D1 dialect isn't exported, kysely-d1@0.4.0 has had
    no release since 2025-04-19 (which fails XVII's 12-month rule), and its forks have tiny
    user bases.
  - It returns `numAffectedRows` as a `BigInt` even when it's 0. kysely-d1 returns `undefined`
    there, and the invitation guard needs exactly 1.
- **Atomic batches:** a roughly 15-line helper compiles the Kysely queries and runs them as one
  `env.DB.batch(...)`, a single transaction per the D1 docs. No library does this.
  - Batch results skip Kysely's result plugins, so rows are mapped by hand.
  - `undefined`, BigInt and Date are never bound. Timestamps are epoch-millisecond numbers, and
    booleans are 0 or 1.
- **Migrations:** plain SQL files in `apps/server/migrations/`, applied by `wrangler d1
  migrations apply`.
  - better-auth's tables come from `auth@1.7.27 generate --adapter kysely --dialect sqlite`,
    using a Node-safe auth config because the app config imports `cloudflare:workers`.
  - Our `CHECK` constraints are **added to the generated SQL before the first commit**. SQLite
    can't add constraints later without rebuilding the table.
  - Later upgrades of better-auth produce the full schema, not a diff, so each upgrade's migration
    is written by hand from the difference.
- **Types:** kysely-codegen reads the migrated local D1 file under
  `.wrangler/state/v3/d1/` and generates `src/db/types.ts`.
  - CI runs it with `--verify`, so the types can't drift from the SQL.
  - Overrides type the `CHECK` enums as unions and booleans as `0 | 1`.
- **Lint rule:** Biome's `noRestrictedImports` bans `kysely` and the dialect outside
  `src/repositories/**` and `src/auth/adapter.ts`.

## R17. CSRF protection

**Decision**: Hono's built-in `csrf()` middleware (no new package) runs on every cookie-authenticated
POST, PUT, PATCH and DELETE outside `/api/auth/*`, where better-auth has its own origin checks. It
is configured with the deployment's origin. *(Gap found by the dependency review.)*

## R18. Small reuse decisions (constitution XVII)

| Need | Decision |
|---|---|
| IDs | better-auth's default `generateId` (32 base62 characters, about 190 bits) for its tables. `generateRandomString(32, "a-z","A-Z","0-9")` from `better-auth/crypto` for ours. **Never** `generateId: "uuid"`, whose 122 bits are below the 128 bits that invitation link tokens need. |
| Cursor pagination | Kysely row-value comparison (`refTuple("at","id") < tuple(at,id)`), with composite indexes `(at,id)` and `(workspace_id,at,id)`. The cursor is base64url JSON. |
| Domain validation | `new URL("http://"+d).hostname` normalizes the domain, including internationalized names, then `z.regexes.domain` checks it. Known limitation: punycode top-level domains such as `xn--p1ai` are rejected. |
| Email normalization | `z.string().trim().toLowerCase().pipe(z.email())` in `packages/shared`. Dots and `+tags` are kept, and the domain is the part after the **last** `@`. |
| `i18n:check` | `i18next-cli extract --ci`, plus `types --ci`. Server error messages also use i18next `t()`, so extraction finds them. The check that the spec's Communication table matches the catalog stays a small script of ours. |
| `openapi:check` | A Vitest test in the Workers pool that compares `app.getOpenAPI31Document()`, merged with better-auth's `openAPI()` output, to the committed file. **Spike (2026-11-27): `toMatchFileSnapshot` works under the Cloudflare plugin.** It writes the file locally, and with `CI=1` a mismatch fails instead of overwriting, so the Node-script fallback isn't needed. |
| Query-budget assertions | Our own test-only wrapper, about 30 lines, around the `DB` binding that counts `prepare().first/all/run/raw`, `exec` and `batch` (one batch counts as 1). The same wrapper is passed to better-auth, so its queries are counted too. |
| Live-channel client | partysocket's `ReconnectingWebSocket`, configured with a 1 s minimum delay, ×2 growth and a 30 s maximum. It is `close()`d on `SESSIONS_ENDED`, `ACCOUNT_DEACTIVATED` and 401/403 upgrades, because it otherwise retries forever. The 30 s ping timer is ours. |
| Durable Object server | Cloudflare's own hibernation API, about 40 lines. partyserver is pre-1.0, and doesn't use `setWebSocketAutoResponse`. Revisit it for feature 002's project hubs. |
| Setup-code comparison | `crypto.subtle.timingSafeEqual` after hashing both values with SHA-256 (R5). |
