---
description: "Task list for feature 002: UI foundation and personal appearance"
---

# Tasks: UI Foundation and Personal Appearance

**Input**: Design documents from `/specs/002-ui-foundation/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/http-api.md,
contracts/ui-contract.md, quickstart.md

**Tests**: required. Constitution XI makes tests part of done, and the spec's success criteria
(SC-001 to SC-007) are verified by automated tests.

**Organization**: grouped by user story. User Story 2 (appearance) comes before User Story 1 (the
shell), because the shell's account menu uses the appearance store; both are P1 (plan.md Phases).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: US1, US2 or US3 from spec.md
- Paths are relative to the repository root. Run commands with pnpm 12 (MANUAL.md).

---

## Phase 1: Setup

**Purpose**: the approved development dependency, the one risky platform assumption, and the
glossary.

- [X] T001 Add `@axe-core/playwright` (the newest release at least 7 days old, pinned exactly) as a devDependency in `apps/web/package.json` and run `pnpm install` (research R10, approved 2026-11-27)
- [X] T002 Spike: with `run_worker_first: ["/*", "!/assets/*"]` in `apps/server/wrangler.jsonc`, confirm under `wrangler dev` that a Worker calling `env.ASSETS.fetch(request)` gets `index.html` for a deep link such as `/workspace/x/members`, and that `/assets/*` files skip the Worker. Record the result and any fallback used under research R6 in `specs/002-ui-foundation/research.md` (plan Risks)
- [X] T003 [P] Add the terms Appearance, Theme and Accent, with their code names, to `GLOSSARY.md` (constitution XIII)

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: the shared appearance values, storage, the product name, the design tokens, the boot
script and the base components. Every story needs them.

**⚠️ No user-story work starts until this phase is done.**

### Shared values and storage

- [X] T004 [P] Create `packages/shared/src/appearance.ts` exporting `THEMES`, `ACCENTS`, `themeSchema`, `accentSchema`, `DEFAULT_THEME` and `DEFAULT_ACCENT`; export them from `packages/shared/src/index.ts`; test them in `packages/shared/test/appearance.test.ts`
- [X] T005 Write migration `apps/server/migrations/0002_appearance.sql` adding data-model.md `user.theme` and `user.accent`, with their CHECK lists and defaults exactly as specified there
- [X] T006 Run `pnpm db:migrate:local` and `pnpm db:types` to regenerate `apps/server/src/db/types.ts` (depends on T005; never edit it by hand)
- [X] T007 Declare `theme` and `accent` as `userAdditionalFields` with `input: false` in `apps/server/src/auth/options.ts`, and carry them on the principal in `apps/server/src/http/session.ts` (research R4)
- [X] T008 [P] Test that the CHECK lists in `0002_appearance.sql` for data-model.md `user.theme` and `user.accent` equal `THEMES` and `ACCENTS`, in `apps/server/test/repositories/appearance-schema.test.ts`

### Product name (`APP_NAME`)

- [X] T009 Add data-model.md deployment setting `APP_NAME`: a `vars.APP_NAME = "PPM"` entry in `apps/server/wrangler.jsonc`, and validation in `apps/server/src/env.ts`. Test missing, blank, too long and valid values in `apps/server/test/env.test.ts`
- [X] T010 Create `apps/server/src/http/page.ts`, which fetches from `ASSETS` and runs `HTMLRewriter` on HTML responses to set `<title>` and `<html data-app-name>` (escaped) and pass other responses through unchanged. Route every non-`/api`, non-`/ws` request to it in `apps/server/src/index.ts`, and set `run_worker_first` as the T002 spike decided (contracts/http-api.md "Page responses")
- [X] T011 [P] Test the page handler in `apps/server/test/http/page.test.ts`: the title and `data-app-name` come from `APP_NAME`, HTML special characters are escaped, non-HTML passes through byte for byte, deep links get the SPA page, and it makes 0 D1 queries

### Design tokens and no-flash boot

- [X] T012 Rewrite `apps/web/src/styles.css`:
  - neutral tokens per theme (`surface`, `surface-raised`, `ink`, `muted`, `line`, `danger`, `danger-ink`, `notice`);
  - accent tokens per theme and preset (`accent`, `accent-ink`, `accent-soft`, `focus`) using the research R5 values;
  - `@custom-variant dark` on `[data-theme="dark"]`, and `color-scheme`;
  - the system font stack and the rem type scale (R8);
  - a global `prefers-reduced-motion` rule and a `forced-colors` block (R9).
- [X] T013 [P] Write the OKLCH-to-WCAG-contrast helper in `apps/web/test/support/contrast.ts`, and `apps/web/test/contrast.test.ts`. The test parses `styles.css?raw` and checks every FR-024 pairing for all 8 accents in both themes (SC-001)
- [X] T014 Add the inline appearance boot script and an empty `<title>` to `apps/web/index.html`. The script reads the data-model.md remembered appearance (`localStorage["ppm.appearance"]`), resolves Auto, sets `data-theme`, `data-accent` and `color-scheme` before first paint, and falls back to Auto and Blue on any error (research R3)
- [X] T015 [P] Set i18next `interpolation.defaultVariables.appName` from `document.documentElement.dataset.appName`, defaulting to "PPM" only in tests, in `apps/web/src/i18n/index.ts`. Add `apps/web/test/catalogue.test.ts`, which fails if any catalogue value contains "PPM" literally (FR-008a)
- [X] T016 [P] Add `apps/web/test/no-raw-colours.test.ts`, which fails on raw Tailwind palette classes (`white`, `black`, `gray-*` and the named colours) anywhere in `apps/web/src` (contracts/ui-contract.md)
- [X] T017 Replace raw colour classes with tokens in `apps/web/src/components/ui/menu.tsx`, `components/ui/dialog.tsx`, `components/ui/confirm-dialog.tsx`, `components/AvatarCropper.tsx`, `components/UserAvatar.tsx` and the other files T016 reports, so that T016 passes

### Base components (`apps/web/src/components/ui/`)

- [X] T018 [P] Draw the 8 SVG icons (menu, close, check, chevron, sun, moon, monitor, back) with `currentColor`, in `apps/web/src/components/icons.tsx` (R8)
- [X] T019 Restyle `Button` in `apps/web/src/components/ui/button.tsx`:
  - variants `primary`, `secondary`, `danger` and `ghost`;
  - a `pending` state that keeps the width, sets `aria-busy` and refuses presses;
  - hover, focus-visible, pressed and disabled states, with targets of at least 24 px (FR-011, FR-028).

  Test it in `apps/web/test/ui-button.test.tsx`
- [X] T020 [P] Restyle `Field` and `Input`, and add a `Select`, in `apps/web/src/components/ui/field.tsx` and `apps/web/src/components/ui/select.tsx` (states as in FR-011)
- [X] T021 [P] Restyle `Dialog` and `ConfirmDialog`, and add `Drawer` (Base UI `drawer`) with "Close menu" and focus return, in `apps/web/src/components/ui/dialog.tsx`, `confirm-dialog.tsx` and `drawer.tsx`
- [X] T022 [P] Extend `Menu` with radio items and groups (Base UI `Menu.RadioGroup`) in `apps/web/src/components/ui/menu.tsx`
- [X] T023 [P] Add `RadioCards` (swatch, name as text, check mark when selected, arrow keys) and `SegmentedControl` in `apps/web/src/components/ui/radio-cards.tsx` and `segmented-control.tsx` (FR-022)
- [X] T024 [P] Add `PageHeader` (the one `h1` plus an optional primary action) and `SettingsSection` (title and description on the left, controls on the right, stacked below `md`) in `apps/web/src/components/ui/page-header.tsx` and `settings-section.tsx` (FR-009, FR-010)
- [X] T025 [P] Add `Skeleton`, `EmptyState` and `ErrorState` (the error sentence plus "Try again" calling `refetch`) in `apps/web/src/components/ui/states.tsx` (FR-012, FR-013)
- [X] T026 [P] Add `FileButton` (a "Choose image" button, then the file name or "No image chosen") in `apps/web/src/components/ui/file-button.tsx` (FR-014)

**Checkpoint:** the migration is applied, types are generated, the page handler is tested, the
tokens pass the contrast test, the boot script is in place and the components exist. `pnpm test`
passes.

---

## Phase 3: User Story 2 – Choose how the app looks for me (Priority: P1)

**Goal:** Light, Dark or Auto and 8 accents, applied instantly, saved on the account, remembered in
the browser with no flash.

**Independent test:** change the appearance in one browser, sign in from a second, and reload
both. The choice applies everywhere and no page draws other colours first.

### Tests for User Story 2

- [X] T027 [P] [US2] Server tests in `apps/server/test/routes/appearance.test.ts`:
  - `PATCH /me` accepts every theme and accent and refuses others with `VALIDATION_FAILED`;
  - it changes only the caller's row;
  - `POST /api/auth/update-user` can't change `theme` or `accent`;
  - `GET /me` returns `appearance`, and get-session carries the values;
  - budgets: `GET /me` 3, `PATCH /me` 2, get-session 2 (contracts/http-api.md).
- [X] T028 [P] [US2] Web store tests in `apps/web/test/appearance.test.ts`:
  - applying sets the attributes and remembers the choice;
  - a failed save reverts, re-remembers and shows the error;
  - Auto follows a `matchMedia` change;
  - bad storage falls back to Auto and Blue;
  - the account's value replaces the remembered one;
  - sign-out keeps the key.
- [X] T029 [P] [US2] Appearance section tests in `apps/web/test/appearance-section.test.tsx`:
  - it's the first section on the profile;
  - Light, Dark and Auto (match this device) are offered;
  - 8 named swatches, operated with the arrow keys, the selected one marked with a check;
  - there's no Save button;
  - the `PATCH /me` bodies are correct.
- [X] T030 [P] [US2] End-to-end tests in `apps/web/e2e/appearance.spec.ts`:
  - Dark and Teal set in context A apply in context B after sign-in;
  - no flash: with `/api/*` delayed by 2 s, `<html>` already has the remembered `data-theme` and `data-accent`, and the body background equals the token, before any API answer, the sign-in page included;
  - Auto follows `page.emulateMedia({ colorScheme })`;
  - a forced `PATCH` failure reverts and shows the error.

### Implementation for User Story 2

- [X] T031 [US2] Add `appearance` to `GET /me` and accept `theme` and `accent` (the shared schemas) in `PATCH /me`, in `apps/server/src/routes/me.ts`. Extend `updateProfile` in `apps/server/src/repositories/profile.ts` to write data-model.md `user.theme` and `user.accent` and return them
- [X] T032 [US2] Run `pnpm --filter @ppm/server openapi:update` and check the snapshot diff shows only the `/me` changes
- [X] T033 [US2] Write the appearance store in `apps/web/src/lib/appearance.ts`:
  - apply, remember (data-model.md remembered appearance) and the Auto listener;
  - `setAppearance()`: optimistic apply, `PATCH /me`, and revert with the error on failure;
  - `syncFromAccount()`.
- [X] T034 [US2] Call `syncFromAccount()` whenever the `/api/me` query resolves, from `apps/web/src/routes/_app.tsx`, or from the `meQuery` consumer in `apps/web/src/lib/workspaces.ts` if that's where `/me` is loaded
- [X] T035 [US2] Build `apps/web/src/components/profile/AppearanceSection.tsx` (theme `SegmentedControl` and accent `RadioCards`) and place it first in `apps/web/src/routes/_app/profile.tsx`
- [X] T036 [P] [US2] Add the spec's Communication rows for Appearance, theme choices, accent names and the save error to `apps/web/src/i18n/en.json`, using `{{appName}}`

**Checkpoint:** T027–T030 pass. Appearance works on the existing layout.

---

## Phase 4: User Story 1 – Find my way around (Priority: P1) 🎯 MVP (with US2)

**Goal:** the sidebar shell: switcher, workspace pages, Admin as its own view, the account menu
with the theme switch, a drawer on phones, and centred signed-out pages.

**Independent test:** as a member of two workspaces and as a deployment admin, reach every
signed-in page from the sidebar alone, at 1280 px and 375 px wide.

### Tests for User Story 1

- [X] T037 [P] [US1] Shell tests in `apps/web/test/shell.test.tsx`:
  - a member sees Home and Members; a workspace admin also sees Settings and Audit log; a deployment admin sees Admin;
  - the current link has `aria-current="page"`;
  - the admin view lists only the 5 admin pages, with "Back to {workspace}" (or "Back to your workspaces" without one);
  - the no-workspace state; an archived current workspace;
  - exactly one `navigation` landmark named "Main";
  - "Skip to content" is the first focusable element.
- [X] T038 [P] [US1] Account menu tests in `apps/web/test/account-menu.test.tsx`: Profile, the Theme radio group (applies and saves through the store, current one checked), and Sign out
- [X] T039 [P] [US1] Switcher tests in `apps/web/test/workspace-switcher.test.tsx`: 200 workspaces, typing filters the list, picking one opens its Home, archived ones are hidden, and the accessible name is "Switch workspace"
- [X] T040 [P] [US1] End-to-end tests in `apps/web/e2e/shell.spec.ts`:
  - member navigation;
  - an admin swapping to Admin and back;
  - at 375 px: "Open menu", picking a page closes the drawer, Escape closes it and focus returns to the button;
  - 001 URLs open the same pages.

### Implementation for User Story 1

- [X] T041 [US1] Build the workspace variant of `apps/web/src/components/shell/Sidebar.tsx` and `WorkspaceNav.tsx` (one `nav` "Main"; links Home, Members, Settings and Audit log by role; `aria-current`; ellipsis with the full name available on hover and to screen readers)
- [X] T042 [US1] Build `apps/web/src/components/shell/AdminNav.tsx` and switch the sidebar to it on `/admin/*`. "Back to {workspace}" uses `lastWorkspaceId` from `/api/me` (clarification, 2026-11-27)
- [X] T043 [US1] Rebuild `apps/web/src/components/WorkspaceSwitcher.tsx` on Base UI `Combobox` with type-to-filter, keeping the name "Switch workspace"
- [X] T044 [US1] Replace `apps/web/src/components/UserMenu.tsx` with `apps/web/src/components/shell/AccountMenu.tsx` (avatar and name; Profile, the Theme radio group through the appearance store, Sign out; the button keeps the name "Account menu") and update its imports
- [X] T045 [US1] Build `apps/web/src/components/shell/AppShell.tsx`:
  - the sidebar column from `md` up;
  - a `Drawer` holding the same sidebar below `md`;
  - "Skip to content" and `main#content`;
  - `AccessNotice` placement.

  Use it in `apps/web/src/routes/_app.tsx`, with `/onboarding` excluded (FR-001)
- [X] T046 [US1] Remove the old tab bar from `apps/web/src/routes/_app/workspace/$id/route.tsx` and the old side nav from `apps/web/src/routes/_app/admin/route.tsx`; the shell now provides both
- [X] T047 [US1] Build `apps/web/src/components/shell/AuthLayout.tsx` (centred single column with the `{{appName}}` header) and use it in `apps/web/src/routes/setup.tsx`, `sign-in.tsx`, `invitation/$id.tsx`, `reset-password/index.tsx`, `reset-password/$token.tsx` and `_app/onboarding.tsx` (FR-008)
- [X] T048 [P] [US1] Add "Open menu", "Close menu", "Back to {{workspace}}", "Back to your workspaces", "Skip to content", "Main", "Theme" and "{{appName}}" to `apps/web/src/i18n/en.json`
- [X] T049 [US1] Update the 001 web unit tests that depended on the old header, `apps/web/test/header.test.tsx` and `apps/web/test/app-routes.test.tsx`. Change layout-only assertions and keep every behavioural one (SC-006)

**Checkpoint:** T037–T040 pass, and with US2 the MVP (shell plus appearance) is demonstrable.

---

## Phase 5: User Story 3 – Every screen is calm, consistent and accessible (Priority: P2)

**Goal:** restyle every 001 screen on the shared components, with complete states, without
behaviour changes.

**Independent test:** every 001 flow by keyboard only, in both themes and with each accent, plus
an axe scan of every screen.

### Tests for User Story 3

- [X] T050 [P] [US3] An axe scan (WCAG 2.2 AA rule set) in `apps/web/e2e/a11y.spec.ts` of setup, sign-in, invitation, reset password, onboarding, workspace home, members, workspace settings, workspace audit, profile and the 5 admin pages, in Light and in Dark, requiring 0 violations (SC-002)
- [X] T051 [P] [US3] Keyboard-only end-to-end tests in `apps/web/e2e/keyboard.spec.ts`: sign in, open a workspace with the switcher, invite someone, change a role, save the profile, change the appearance, search admin users and sign out, with a visible focus ring asserted at each step (SC-003)
- [X] T052 [P] [US3] State tests in `apps/web/test/states.test.tsx`:
  - a pending button can't be pressed twice;
  - lists show skeletons while loading;
  - `ErrorState` "Try again" refetches;
  - every routed page renders exactly one `h1` and at most one primary button.

### Implementation for User Story 3

- [X] T053 [P] [US3] Restyle sign-in and password reset (`apps/web/src/components/sign-in/*`, `apps/web/src/components/reset-password/*`) inside `AuthLayout`, keeping every label and message
- [X] T054 [P] [US3] Restyle setup (`apps/web/src/components/setup/*`) and switch `apps/web/src/components/AvatarField.tsx` to `FileButton`
- [X] T055 [P] [US3] Restyle the invitation screens (`apps/web/src/components/invitation/*`)
- [X] T056 [P] [US3] Restyle onboarding (`apps/web/src/components/onboarding/*`)
- [X] T057 [P] [US3] Restyle the workspace home and `apps/web/src/components/ArchivedBanner.tsx` with `PageHeader` and `EmptyState`, in `apps/web/src/routes/_app/workspace/$id/index.tsx` and `apps/web/src/routes/_app/index.tsx`
- [X] T058 [P] [US3] Restyle Members (`apps/web/src/components/workspace/*`, `InviteDialog.tsx`, `InviteLinkNotice.tsx`, `RoleSelect.tsx`, `apps/web/src/routes/_app/workspace/$id/members.tsx`) with skeleton rows, `ErrorState` and one primary action ("Invite people")
- [X] T059 [P] [US3] Restyle workspace settings and the workspace audit log as `SettingsSection` and `PageHeader` (`apps/web/src/routes/_app/workspace/$id/settings.tsx`, `audit.tsx`, `apps/web/src/components/AuditLog.tsx`)
- [X] T060 [P] [US3] Restyle the profile and change-password pages as `SettingsSection` groups (`apps/web/src/components/profile/*`, `apps/web/src/routes/_app/change-password.tsx`), with `FileButton` for the avatar
- [X] T061 [P] [US3] Restyle admin Workspaces (`apps/web/src/routes/_app/admin/workspaces.tsx`, `components/admin/WorkspaceNameDialog.tsx`, `AddMemberDialog.tsx`)
- [X] T062 [P] [US3] Restyle admin Users (`apps/web/src/routes/_app/admin/users.tsx`, `components/admin/ResetPasswordDialog.tsx`), with row actions as secondary buttons and destructive ones as danger
- [X] T063 [P] [US3] Restyle admin Sign-in methods (`apps/web/src/routes/_app/admin/sign-in.tsx`, `components/admin/ProviderCard.tsx`)
- [X] T064 [P] [US3] Restyle admin Company domains and Audit log (`apps/web/src/routes/_app/admin/domains.tsx`, `audit.tsx`, `index.tsx`, `components/admin/EnforcementDialog.tsx`)
- [X] T065 [P] [US3] Restyle the live notices (`apps/web/src/components/AccessNotice.tsx`) so their text doesn't depend on colour
- [X] T066 [P] [US3] Add "Choose image", "No image chosen" and "Try again" to `apps/web/src/i18n/en.json`

**Checkpoint:** T050–T052 pass, and every 001 test still passes.

---

## Phase 6: Polish and cross-cutting

- [X] T067 Run every 001 unit and end-to-end test. Fix only layout-dependent selectors, and list each changed selector with its reason in `specs/002-ui-foundation/quickstart.md` under Results (SC-006)
- [X] T068 [P] Document `APP_NAME` in `docs/self-hosting.md`: setting it in `wrangler.jsonc` `vars`, the dashboard and `keep_vars` warning, and that a future CSP must include the boot script's hash (research R3, R6)
- [X] T069 [P] Add `APP_NAME` to `MANUAL.md` (how to set it locally and what it changes)
- [X] T070 Run the full gates: `pnpm check`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm openapi:check`, `pnpm db:types --verify`, `pnpm test`, `pnpm --filter @ppm/server test:coverage` and `pnpm test:e2e`. Fix any failures
- [X] T071 Visual review: screenshot every screen in Light and Dark with Blue, Orange and Graphite at 1280 px and 375 px, and fix spacing, hierarchy and state issues (impeccable polish against PRODUCT.md)
- [X] T072 Run the quickstart scenarios and record the results in `specs/002-ui-foundation/quickstart.md`. Scenario 13 (screen reader) is manual and stays marked unverified until a person runs it
- [X] T073 Review: one reviewer subagent per reviewer type over the changed files, fix the real findings, and re-run T070

---

## Dependencies and execution order

- **Setup (T001–T003)** comes first. T002 decides the T010 wiring.
- **Foundational (T004–T026):**
  - T005 → T006 → T007;
  - T009 → T010 → T011;
  - T012 → T013 and T017;
  - T016 → T017;
  - the component tasks T018–T026 depend on T012.
- **US2 (T027–T036)** needs Foundational. T031 → T032. T033 → T034 and T035.
- **US1 (T037–T049)** needs Foundational and T033 (the account menu's theme radio). T041 → T042, and T041 → T045 → T046 and T047.
- **US3 (T050–T066)** needs US1 (screens restyled inside the shell). Its restyle tasks T053–T066 touch separate files and run in parallel.
- **Polish (T067–T073)** comes after all the stories.

## Parallel examples

- **Foundational:** T004, T008, T011, T013, T015, T016, T018 and T020–T026 together, once T012 is done.
- **US2 tests:** T027, T028, T029 and T030 together, then T031 and T033 in parallel (server and web).
- **US1 tests:** T037–T040 together, then T043 and T044 alongside T041.
- **US3:** T053–T066 are independent file groups, best split across two or three agents by area (signed-out screens, workspace screens, admin screens).

## Implementation strategy

1. **MVP:** Setup, Foundational, US2 and US1. This ships the shell and appearance on the existing screens. Validate with quickstart scenarios 1–9 and 12.
2. **Then US3:** restyle the screens with full states and accessibility checks (scenarios 10, 11 and 13).
3. **Then Polish:** all gates, the visual review, the docs, and the reviewers.
