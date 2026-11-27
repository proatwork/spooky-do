# Quickstart: Validating Feature 001

These steps prove the feature works end to end. The commands assume the repository layout in
[plan.md](./plan.md). The scripts are created during implementation and listed in the root
`package.json`.

## Prerequisites

- Node 24 or later and pnpm 12. Node is used only for tooling; the app runs on Workers.
- A Cloudflare account on the **Workers Paid** plan, needed for remote deploys only.
- For the Google and Microsoft checks: an OAuth client in each provider console, with the redirect
  URI `{origin}/api/auth/callback/{provider}`. The "Test" button uses the same URI, so a passing
  test proves it's registered. For Microsoft, also note the company tenant ID.

## Local setup

```bash
pnpm install
cp apps/server/.dev.vars.example apps/server/.dev.vars
# then fill in AUTH_SECRET and SECRETS_KEY (32+ random bytes each); SETUP_CODE is optional
pnpm db:migrate:local      # apply D1 migrations to the local database
pnpm dev                   # builds the web app and runs the Worker locally (wrangler dev)
```

## Automated checks (the CI gates in the constitution)

```bash
pnpm check        # Biome: format and lint, including the repository-only DB import rule
pnpm typecheck    # tsc (TypeScript 7)
pnpm openapi:check
pnpm i18n:check
pnpm test         # Vitest inside the Workers runtime (D1, R2, Durable Objects)
pnpm test:e2e     # Playwright against `wrangler dev`
```

`pnpm test` must cover the 100% refusal matrix for SC-002 and every query budget in
[contracts/http-api.md](./contracts/http-api.md).

## Manual validation scenarios

Each scenario maps to a spec story. "Expected" quotes the wording from the spec's Communication
table.

1. **No setup code (User Story 1, scenario 6):** start without `SETUP_CODE` and open `/`.
   - Expected: "This deployment has no setup code yet…", and no form.
2. **Claim the deployment (User Story 1):** set `SETUP_CODE=test-code-123`, restart, and open `/`.
   - A wrong code shows "That setup code isn't valid…".
   - The right code plus your name, email and a 12+ character password signs you in and starts
     onboarding.
   - Create the workspace "Engineering", skip the invite step, and see "You're all set."
   - Opening `/setup` again redirects to sign-in.
3. **Claim race (edge case):** with a fresh database, send two `POST /api/setup/claim` requests at
   once (the script is `pnpm e2e:claim-race`).
   - Expected: exactly one 201 and one 409 `ALREADY_CLAIMED`.
4. **Invitation without email (User Story 3):** as admin, invite `ana@example.com` as Member.
   - Expected: the "Email isn't set up, so send this link…" dialog, with a link.
   - Open the link in a private window, enter a name and a password, and land in Engineering.
   - The workspace switcher shows only Engineering.
5. **Sign-in lockout (User Story 2):** enter a wrong password 5 times, then try a 6th.
   - Expected: "Too many attempts. Try again in 15 minutes."
   - From another network address (a second browser profile using a VPN), sign-in still works.
6. **Live removal (User Story 6, SC-003):** keep Ana's window open, and remove her from
   Engineering as admin.
   - Expected: within 5 seconds her window shows "You no longer have access to Engineering…".
7. **Deactivation (User Story 8):** deactivate Ana.
   - Expected: the confirmation says "…This ends N active sessions…", Ana's window goes to
     sign-in, and her next sign-in shows "Your account is deactivated…".
   - The audit log lists `user.deactivated`.
8. **Google or Microsoft (User Story 4):** in Admin → Sign-in, paste the credentials (and, for
   Microsoft, the company tenant ID).
   - Run "Test": it should report "Google sign-in works." "Enable" is blocked until a test
     passes.
   - Sign-in shows the Google button within 30 seconds, with no redeploy.
   - Viewing the settings again shows "secret saved", not the secret.
9. **Auto-join and enforcement (User Story 5):** set the company domain `example.com`, and turn on
   auto-join for Engineering.
   - A new person from that domain signing in with Google lands in Engineering as Member.
   - Turn on "Require company email domains". The preview lists any outside accounts. After
     confirming, a Gmail account can't sign in.
10. **Admin password reset (User Story 7):** with email not configured, `/reset-password` says to
    ask an admin.
    - The admin sets a temporary password. The person's sessions end, and their next sign-in
      forces a new password.

## Success criteria checks

| SC | How it's checked |
|---|---|
| SC-001 (10 minutes) | Time scenarios 2 and 4 by hand, using only in-app guidance |
| SC-002 (100% refused) | The Vitest refusal matrix covers every way an account could be created |
| SC-003 (5 seconds) | The Playwright test for scenario 6 asserts it takes at most 5 s |
| SC-004 (sign-in p95 under 2 s) | A Playwright timing test over 20 sign-ins, plus measured CPU per hash (research R9) |
| SC-006 (no secrets shown) | API tests assert that responses never include a secret |
| SC-007 (audit completeness) | A test runs every admin endpoint and asserts one entry each |

## Results (2026-11-27)

Every scenario above was run as an automated test, not by hand. The browser tests ran against a
real `wrangler dev` with a fresh local D1, in Chromium, Firefox and WebKit, three times in a row
with no failures.

| # | Scenario | How it was checked | Result |
|---|---|---|---|
| 1 | No setup code | `apps/web/test/setup-page.test.tsx` (jsdom), `apps/server/test/routes/setup.test.ts` | Pass |
| 2 | Claim the deployment | `e2e/us1-claim.spec.ts` | Pass |
| 3 | Claim race | `pnpm e2e:claim-race` against `wrangler dev`; `test/routes/setup-race.test.ts` | Pass: one 201, one 409 `ALREADY_CLAIMED` |
| 4 | Invitation without email | `e2e/us3-invitations.spec.ts`, `e2e/p1-journey.spec.ts` | Pass |
| 5 | Sign-in lockout | `e2e/us2-sign-in.spec.ts`, `test/auth/lockout.test.ts` (other address, IPv6 /64, expiry) | Pass |
| 6 | Live removal | `e2e/us6-live-removal.spec.ts` (two browsers, 5 s assertion) | Pass |
| 7 | Deactivation | `e2e/us8-oversight.spec.ts` | Pass |
| 8 | Google or Microsoft | `e2e/us4-providers.spec.ts` (settings UI, test popup, enable gating, button); the OAuth round trip in Vitest with only the provider's token endpoint mocked (`test/auth/*.test.ts`) | Pass, but **not against a live Google or Microsoft tenant** |
| 9 | Auto-join and enforcement | `e2e/us5-domains.spec.ts`, `test/auth/auto-join.test.ts`, `test/auth/enforcement.test.ts` | Pass (provider sign-ins mocked as in 8) |
| 10 | Admin password reset | `e2e/us7-reset.spec.ts` | Pass. The emailed self-service reset is covered only with a fake email sender, because email isn't configurable until a later feature. |

| SC | Result |
|---|---|
| SC-001 | `e2e/p1-journey.spec.ts`: claim done; invited a colleague at 1.4 s, the colleague joined at 1.7 s and signed in at 3.1 s, all through the UI. That's automated timing; a human first run with in-app guidance only hasn't been timed. |
| SC-002 | `test/security/account-creation-matrix.test.ts`: 15 creation paths, all refused. |
| SC-003 | `e2e/us6-live-removal.spec.ts` and `e2e/us8-oversight.spec.ts` assert 5 s or less. |
| SC-004 | `e2e/perf-sign-in.spec.ts`: p95 under 2 s over 20 sign-ins, on local `wrangler dev`. Production latency isn't measured. |
| SC-006 | `test/security/no-secrets.test.ts`: every GET endpoint scanned. |
| SC-007 | `test/security/audit-completeness.test.ts`: every one of the 25 audit actions, exactly one entry per action. |
