# Implementation Plan: UI Foundation and Personal Appearance

**Branch**: `002-ui-foundation` | **Date**: 2026-11-27 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-ui-foundation/spec.md`

## Summary

Feature 002 replaces 001's bare header-and-tabs layout with a calm app shell. A left sidebar holds
the workspace switcher, the workspace's pages, an Admin entry that swaps to an admin view, and the
account menu with a theme switch; on narrow screens it becomes a drawer. Every 001 screen is
restyled on shared, token-based components, without changing behaviour. People choose Light, Dark
or Auto and one of 8 accent presets. The choice is stored on two new `user` columns that arrive
with the existing session lookup, and remembered in the browser so an inline boot script paints
the right colours before anything loads. The product name comes from an optional `APP_NAME`
deployment variable, which the Worker writes into the HTML. Every accent's contrast is computed
and tested at 7:1 in both themes.

## Decisions Recorded (2026-11-27)

- **No shadcn.** 001's plan named it, but it was never built. 002 keeps building directly on Base
  UI 1.9 (research R1), because shadcn would bring four new dependencies.
- **Appearance lives on `user`** (`theme`, `accent`), not in a separate table, so reading it costs
  no query (research R4).
- **`APP_NAME` is a deployment variable written into the HTML by the Worker**, so link previews
  show it too (research R6).
- **One API contract:** 002 amends 001's `contracts/http-api.md` rows for `GET /me` and
  `PATCH /me` in place. [contracts/http-api.md](./contracts/http-api.md) records the change.
- **Approved by the owner:** `@axe-core/playwright` as a development dependency for SC-002
  (research R10). 7:1 is kept for every accent, including light-theme Orange and Teal (R5).

## Decisions Made During Implementation (2026-11-27)

- **New wording kept** (not in the spec's Communication table): "Your details" (profile section),
  "Find a workspace" and "No workspace matches that name." (switcher filter), "Accent" (accent
  group label), "Admin" (sidebar entry).
- **Company domains keeps one column.** It's a single group, and a section title would repeat the
  page heading, so FR-010's two-column layout adds nothing there.
- **The switcher stays in the admin view**, naming no workspace, so 001's "switch workspace from an
  admin page" flow keeps working. "Back to {workspace}" reads `lastWorkspaceId` from the session.
- **Section saves are secondary** on settings pages, keeping one primary action per page (FR-009).
- **The switcher and account-menu buttons' names start with their visible text**, e.g.
  "Engineering Switch workspace" (WCAG 2.5.3, found by the axe scan).
- **The axe scan runs in Chromium and WebKit.** Firefox's page process crashes under axe on
  `aria-labelledby` name computation (Base UI markup, 001's included).

## Technical Context

**Language/Version**: TypeScript 7.0, as in 001.

**Primary Dependencies**: no new runtime dependencies. The feature uses what 001 installed:
- React 19
- TanStack Router and Query
- Tailwind 4
- `@base-ui/react` 1.9.0 (`drawer`, `menu`, `radio-group`, `toggle-group`, `combobox`, `tooltip`)
- i18next 27.2.2 (`interpolation.defaultVariables`)
- Hono with `@hono/zod-openapi`
- better-auth 1.7.26
- Kysely

Approved development-only dependency: `@axe-core/playwright` (research R10).

**Storage**: D1. Migration `0002_appearance.sql` adds `user.theme` and `user.accent`. The browser
keeps `localStorage["ppm.appearance"]`.

**Testing**: Vitest in workerd for the server, Vitest in jsdom for the web app, and Playwright in
Chromium, Firefox and WebKit, all as in 001.

**Target Platform**: Cloudflare Workers; current Chromium, Firefox and Safari, at 320 px wide and
up.

**Project Type**: web application. The SPA and the API are served by one Worker.

**Performance Goals**:
- an appearance change is visible within 0.1 s (SC-005);
- first paint already uses the remembered appearance (SC-004);
- no extra server requests per navigation inside the shell.

**Constraints**:
- `GET /me` stays at 3 D1 queries, `PATCH /me` at 2 and get-session at 2;
- the HTML rewrite uses no database;
- no new runtime dependencies;
- WCAG 2.2 AA, plus 7:1 for body text and accent labels (FR-024).

**Scale/Scope**:
- the switcher handles 200 workspaces;
- about 15 existing screens to restyle;
- 2 new shell components (the sidebar and the account menu) and about 10 shared UI components.

## Constitution Check

*GATE: passed before Phase 0, and re-checked after Phase 1 against constitution 2.0.0.*

| # | Principle | Status | How this plan complies |
|---|---|---|---|
| I | Built for Workers | ✅ | The `HTMLRewriter` and the `ASSETS` binding are Workers APIs. There's no Node-only code. |
| II | One D1 database | ✅ | Two columns on `user`, added by a forward-only migration `0002` with `NOT NULL DEFAULT` and `CHECK`. No new tables. |
| III | One API contract | ✅ | `PATCH /me` is extended through `@hono/zod-openapi`, and `openapi:check` is updated. 001's contract is amended in place, so one contract remains. |
| IV | Plugins and event hooks | N/A | No catalog events. A preference change isn't a domain event. |
| V | Plugin reference | N/A | No extension points. [contracts/ui-contract.md](./contracts/ui-contract.md) documents the shell tokens for later features. |
| VI | Workspace isolation | ✅ | Nothing workspace-owned changes. The sidebar shows only workspaces `/me` already returns, and admin pages still answer not-found to non-admins. |
| VII | Identity and sign-in | ✅ | `theme` and `accent` are `input: false` additional fields, so better-auth can't write them, and only the owner's `PATCH /me` can. Sign-in flows are unchanged. |
| VIII | Data model first | ✅ | [data-model.md](./data-model.md) is written before code. `CHECK` enums are kept in step with `packages/shared` by a test. |
| IX | AI through MCP | N/A | |
| X | Scale within one database | ✅ | Spec budgets: reading costs 0 extra queries and saving at most 3 (the plan's design uses 2). Asserted with `expectBudget`. The 200-workspace switcher uses data already loaded. |
| XI | Tests are part of done | ✅ | Server, web and end-to-end tests per research R11; the contrast test; the no-raw-colour and no-literal-name tests. All 001 tests stay green. |
| XII | Task hierarchy | N/A | |
| XIII | Communication | ✅ | The new Communication rows become catalogue keys, checked by `i18n:check`. The product name is a single `{{appName}}` variable. Glossary entries are added for Appearance, Theme and Accent. |
| XIV, XV, XVI | | N/A | |
| XVII | Reuse before building | ✅ | Base UI covers every primitive. Custom modules are listed below. One development dependency was approved rather than hand-building a checker (R10). |
| Platform | Constraints | ✅ | `APP_NAME` is validated at startup. No secrets change. |

### Custom modules (constitution XVII)

| Module | Size | Justification |
|---|---|---|
| Appearance boot script (inline in `index.html`) | about 20 lines | R3: it must run before any bundle loads; no library does this without a dependency |
| Appearance store (`lib/appearance.ts`) | about 60 lines | Domain logic: apply, remember, revert on failure, follow Auto |
| OKLCH-to-contrast helper (test only) | about 30 lines | R5: `culori` would be a dependency to check 16 colour pairs |
| `HTMLRewriter` page handler (`src/http/page.ts`) | about 25 lines | R6: a platform API; this file only wires it up |
| Icons (`components/icons.tsx`) | 8 SVGs | R8: `lucide-react` would be a dependency for 8 icons |
| UI wrappers (`components/ui/*`) | about 10 thin files | R1: styling over Base UI primitives, not reimplementing them |

**Gate result: PASS.** There are no violations, and no open decisions.

## Project Structure

### Documentation (this feature)

```text
specs/002-ui-foundation/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R11
├── data-model.md        # user.theme, user.accent, the remembered appearance, APP_NAME
├── quickstart.md        # validation scenarios
├── contracts/
│   ├── http-api.md      # changes to GET/PATCH /me and the page responses
│   └── ui-contract.md   # tokens, landmarks, accessible names, shared components
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (files this feature touches)

```text
packages/shared/src/appearance.ts      # THEMES, ACCENTS, zod schemas (new)

apps/server/
├── wrangler.jsonc                     # vars.APP_NAME; run_worker_first ["/*", "!/assets/*", ...]
├── migrations/0002_appearance.sql     # user.theme, user.accent (new)
├── src/env.ts                         # APP_NAME validation
├── src/auth/options.ts                # userAdditionalFields: theme, accent (input: false)
├── src/http/page.ts                   # ASSETS fetch + HTMLRewriter for HTML (new)
├── src/index.ts                       # routes non-/api requests to page.ts
├── src/routes/me.ts                   # GET /me appearance; PATCH /me theme, accent
├── src/repositories/profile.ts        # updateProfile accepts theme, accent
├── src/db/types.ts                    # regenerated (pnpm db:types)
└── test/                              # appearance routes, budgets, page rewrite, migration↔shared

apps/web/
├── index.html                         # inline appearance boot script; empty <title>
├── src/styles.css                     # tokens per theme × accent, dark variant, motion, forced colours
├── src/i18n/index.ts                  # defaultVariables.appName from <html data-app-name>
├── src/i18n/en.json                   # new keys; {{appName}}
├── src/lib/appearance.ts              # store: apply, remember, revert, Auto listener (new)
├── src/components/ui/                 # Button, Field, Select, Dialog, Drawer, Menu, RadioCards,
│                                      #   SegmentedControl, SettingsSection, PageHeader, Skeleton,
│                                      #   EmptyState, ErrorState, FileButton
├── src/components/icons.tsx           # 8 SVG icons (new)
├── src/components/shell/              # AppShell, Sidebar, WorkspaceNav, AdminNav, AccountMenu,
│                                      #   AuthLayout (new; replaces the _app header)
├── src/components/profile/AppearanceSection.tsx   # (new)
├── src/routes/**                      # restyled; layouts swapped; behaviour unchanged
├── test/                              # appearance, shell, contrast, no-raw-colour, no-literal-name
└── e2e/                               # appearance.spec, shell.spec, keyboard.spec, a11y.spec

docs/self-hosting.md                   # APP_NAME, keep_vars note, future-CSP note
GLOSSARY.md                            # Appearance, Theme, Accent
MANUAL.md                              # APP_NAME
```

**Structure Decision**: the same monorepo as 001. There are no new packages or Workers. Shell
components live under `apps/web/src/components/shell/`, and reusable primitives under
`components/ui/`.

## Phases (handed to `/speckit-tasks`)

1. **Foundation:**
   - the shared `THEMES` and `ACCENTS` lists;
   - migration `0002` and regenerated types;
   - the `userAdditionalFields`;
   - `APP_NAME` validation, the `HTMLRewriter` page handler and the `run_worker_first` change,
     with a spike first to confirm the SPA fallback through `ASSETS` (see Risks);
   - the design tokens in `styles.css`, with the contrast test;
   - the inline boot script;
   - i18next `appName`;
   - the base UI components;
   - the no-raw-colour guard.
2. **User Story 2, appearance (P1):** `PATCH /me` and `GET /me`; the appearance store; the
   Appearance section; the theme radio in the account menu; the end-to-end tests for following the
   account and for no flash.
3. **User Story 1, shell (P1):** `AppShell`, `Sidebar` (workspace and admin variants), the switcher
   combobox, the account menu, the drawer, `AuthLayout`, and swapping the layouts in `_app` and
   on the signed-out routes. Shell unit tests and the end-to-end test at 375 px.
4. **User Story 3, screens (P2):** restyle every 001 screen with `PageHeader`, `SettingsSection`
   and the shared states; the keyboard end-to-end tests; the accessibility scan.
5. **Polish:**
   - every 001 test green (SC-006);
   - the docs (`self-hosting.md`, `MANUAL.md`, `GLOSSARY.md`);
   - the quickstart run, with manual screen-reader results recorded.

User Story 2 comes before User Story 1 because the shell's account menu uses the appearance
store. Both are P1.

## Risks

| Risk | Mitigation |
|---|---|
| `env.ASSETS.fetch` from the Worker may not apply the SPA fallback for deep links once the Worker runs first | A spike at the start of phase 1. Fallback: for `GET` requests that accept `text/html` and get a 404, fetch `/index.html` from `ASSETS` and rewrite that. |
| Running the Worker on every navigation could change caching or headers for HTML | Pass `ASSETS` response headers through unchanged. HTML isn't cached at the edge today (single-page fallback), so nothing regresses. Checked in e2e. |
| 001 e2e selectors break because of layout changes (for example, a second `nav`) | One `nav` landmark, and accessible names kept (ui-contract.md). Any selector change must be layout-only, and each one is listed in the PR. |
| Light-theme Orange and Teal look darker than expected at 7:1 | The owner kept 7:1 (research R5) and reviews them in the running app. Fallback: AA (4.5:1) for those two, as an explicit spec change, not a silent one. |
| A forced-colours mode or screen-reader regression that axe can't see | The manual pass in quickstart scenario 13 is recorded. |
| The inline boot script conflicts with a future CSP | Noted in `docs/self-hosting.md`: a CSP must include the script's hash. |

## Complexity Tracking

No constitution violations to justify.
