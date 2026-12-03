---
description: "Task list for feature 016: sidebar and settings layout"
---

# Tasks: Sidebar and Settings Layout

**Input**: plan.md, spec.md, research.md (R1–R13), data-model.md, contracts/ui-routes.md,
quickstart.md.

**Tests:**
- Tests are required (constitution XI).
- `settings-nav` is written test-first (T004), from the switch table in contracts/ui-routes.md.
- **No new e2e tests (owner, 2026-12-03)**, as in 014. The existing e2e specs still get the new
  paths (T030), so they still work when someone runs them. e2e runs only on demand (owner,
  2026-12-03): no gate here runs `pnpm test:e2e`. The browser-only checks (the a11y scan and the 30-project
  layout, SC-004) are manual quickstart steps 15–16. plan.md Complexity Tracking records the
  exception to constitution XI.
- workerd tests and e2e run outside the sandbox (use nvm Node 22's pnpm 12).

**Path rule:** only web page routes move. API paths (`/api/admin/*`), server route modules and
the `components/admin/` and `components/profile/` folders keep their names (research R1).

## Phase 1: Setup

- [X] T001 [P] Add `"version": "0.1.0"` to the root `package.json`. Create
  `apps/web/src/lib/version.ts` exporting `APP_VERSION` through
  `import { version } from "../../../../package.json"` (research R8, data-model.md "App version").
- [X] T002 [P] Create `packages/shared/src/app-paths.ts` with `ACCOUNT_SETTINGS_PATH`,
  `workspaceSettingsPath(id, page)` and `deploymentSettingsPath(page)`, per the
  contracts/ui-routes.md "Links outside the router" table. Export it from
  `packages/shared/src/index.ts`. Add `packages/shared/test/app-paths.test.ts`: the values, and
  that the id is URL-encoded.
- [X] T003 [P] Add to `GLOSSARY.md`: **Settings** (the area), **My account**, **Workspace
  settings** (the switcher item) and **Deployment** (the heading only deployment admins see). Each
  term matches the words on the screen. Each is one row in the existing table style (research
  R12).

## Phase 2: Foundational

**⚠️ No story work starts before this phase is done. After T009, every page lives at its new
address.**

- [X] T004 Write `apps/web/test/settings-nav.test.ts` against the public functions of
  `apps/web/src/lib/settings-nav.ts` (research R3, R4; data-model.md "Navigation model"). Cover:
  - `workspaceSettingsPages` for admin, member and viewer (order, and General and Audit log for
    admin only);
  - `firstWorkspaceSettingsPage` per role;
  - `isSettingsPath` for `/settings`, `/settings/account`, `/settingsx` and `/workspace/x`;
  - every row of the contracts/ui-routes.md "Switch targets" table, including the Audit log →
    Members fallback and the template page → Workflows list.

  Run `pnpm --filter @ppm/web test settings-nav` and watch it fail.
- [X] T005 Implement `apps/web/src/lib/settings-nav.ts`, plus `DEPLOYMENT_PAGES` in the
  data-model.md order. T004 passes.
- [X] T006 [P] Extract the collapsible group and its remembered state from
  `apps/web/src/components/shell/WorkspaceNav.tsx` into `apps/web/src/components/shell/NavGroup.tsx`.
  The key `ppm.sidebar.groups` keeps its name; its value is in data-model.md "Browser state".
  Read the old `overview` field and ignore it. Test: an old value, a broken value and a
  round-trip, in `apps/web/test/nav-group.test.tsx`.
- [X] T007 [P] Extract the guard, the header and the archived banner from
  `apps/web/src/routes/_app/workspace/$id/route.tsx` into
  `apps/web/src/components/shell/WorkspaceLayout.tsx` (research R2). The old route renders it.
  Existing tests still pass.
- [X] T008 Move the account and workspace pages with `git mv` (research R1, contracts/ui-routes.md
  "Page addresses"):
  - `routes/_app/profile.tsx` → `routes/_app/settings/account.tsx`;
  - `routes/_app/workspace/$id/{settings→general,members,labels,plugins,audit}.tsx` and
    `workflows/{index,$templateId}.tsx` → `routes/_app/settings/workspace/$id/…`.

  Then:
  - update each `createFileRoute` id and the in-page `to:` links;
  - add `settings/index.tsx` (→ `/settings/account`);
  - add `settings/workspace/$id/route.tsx`, which renders `WorkspaceLayout`;
  - add `settings/workspace/$id/index.tsx`, which redirects to `firstWorkspaceSettingsPage(role)`.
- [X] T009 Move `routes/_app/admin/*` to `routes/_app/settings/deployment/*` with `git mv`.
  `route.tsx` keeps the deployment-admin `beforeLoad` redirect and `BackupOverdueNotice`.
  `index.tsx` redirects to `/settings/deployment/workspaces`. Update the `to:` links in
  `workflows/index.tsx` and `workflows/$templateId.tsx`. Delete the now-empty `routes/_app/admin/`.
- [X] T010 Point the remaining web links at the new routes:
  - `routes/_app/index.tsx` (`/admin/workspaces`);
  - `routes/_app/change-password.tsx` (`/profile`);
  - `routes/unsubscribe/$token.tsx`;
  - `components/admin/BackupOverdueNotice.tsx`;
  - `components/workflows/ProjectWorkflow.tsx`;
  - `components/ui/inline-markdown.tsx` (mention link via `workspaceSettingsPath(id, "members")`).

  Temporarily point `WorkspaceNav.tsx`, `AdminNav.tsx`, `AccountMenu.tsx` and `Sidebar.tsx` at the
  new routes; US1 to US4 replace them. Run `pnpm --filter @ppm/web build`, which regenerates
  `routeTree.gen.ts`, then `pnpm typecheck`. Both must pass.
- [X] T011 Server links (research R10), each through `@ppm/shared` `app-paths`:
  - `apps/server/src/routes/me.ts` `PROFILE_PATH`;
  - `apps/server/src/email/digest.ts`;
  - `apps/server/src/jobs/plugins.ts`;
  - `apps/server/src/jobs/backups.ts`.

  Update the assertions in `apps/server/test/email/digest.test.ts`,
  `apps/server/test/plugins/webhooks.test.ts` and the backup and `me` link tests that check these
  links. Run `pnpm --filter @ppm/server test` (outside the sandbox).
- [X] T012 Repoint the existing web unit tests to the new routes and paths. These files include:
  `app-routes`, `account-menu`, `admin-*`, `appearance-section`, `audit`, `digest-settings`,
  `domains`, `guards`, `labels`, `labels-page`, `members`, `mcp-oauth`, `my-tasks-and-settings`,
  `plugins`, `project-workflow`, `providers`, `shell`, `states`, `unsubscribe` and `workflows`
  in `apps/web/test/`, plus `test/support/projects.ts`. Run `pnpm --filter @ppm/web test`; it
  passes.

**Checkpoint:** every page opens at its new address with unchanged content and permissions
(FR-015, FR-017, FR-020). The old addresses show "not found".

## Phase 3: US1 A short sidebar for daily work (P1) 🎯 MVP

**Goal:** the main sidebar shows only the daily items, plus the search box, the Settings link and
the version and theme row.

**Independent test:** quickstart steps 1–3 and 12. Shell tests show the order and the missing
links.

- [X] T013 [P] [US1] Add a `compact` option to `apps/web/src/components/ui/segmented-control.tsx`:
  the label becomes screen-reader-only, and each option shows only its icon, with the option
  label as its accessible name and title (research R7). Test it in
  `apps/web/test/segmented-control.test.tsx`.
- [X] T014 [US1] Create `apps/web/src/components/shell/ThemeSwitch.tsx`, a compact
  `SegmentedControl` on `setAppearance`. In `apps/web/src/lib/appearance.ts`, rename the source
  `"menu"` to `"sidebar"`. Move `AppearanceMenuError` from `Sidebar.tsx` next to the switch. Hide
  the switch while `mustChangePassword` is set (FR-006). Test it in
  `apps/web/test/theme-switch.test.tsx`: the pick saves, a failure shows the existing message,
  and the switch is hidden while a password change is pending.
- [X] T015 [P] [US1] Create `apps/web/src/components/shell/SearchButton.tsx`: a button styled as
  an input, named "Search", showing the `/` hint (FR-002). In `routes/_app.tsx`, pass
  `openSearch` to `AppShell` as `onSearch`. In `components/shell/AppShell.tsx`, pass it to
  `Sidebar`. In the drawer, close the drawer first, then call `onSearch` (research R6). Test it
  in `apps/web/test/search-button.test.tsx`.
- [X] T016 [US1] Slim `apps/web/src/components/shell/WorkspaceNav.tsx` to Home and My tasks as
  plain links, then the Projects group through `NavGroup` (FR-003, FR-004). Remove the Overview
  group and the other links.
- [X] T017 [US1] Rebuild the main view of `apps/web/src/components/shell/Sidebar.tsx`:
  - the top row: `WorkspaceSwitcher`, `BellButton`, `AccountMenu` (FR-001);
  - `SearchButton`;
  - `WorkspaceNav`;
  - the Settings link to `workspaceSettingsPath(current.id, firstWorkspaceSettingsPage(role))`,
    or `/settings/account` with no workspace (FR-005);
  - the bottom row: `v{APP_VERSION}` and `ThemeSwitch` (FR-006, FR-007).

  Remove the Admin link (FR-004).
- [X] T018 [US1] Update `apps/web/test/shell.test.tsx` for US1 AS1 to AS3 and AS6, SC-001 and
  the drawer case. Assert the accessible names and roles of the search box, the theme switch
  (a labelled radio group, the checked segment) and the Settings link (FR-021).

## Phase 4: US2 One Settings area with clear headings (P1)

**Goal:** under `/settings`, the sidebar shows the Settings menu with My account and Workspace
headings.

**Independent test:** quickstart steps 4–8.

- [X] T019 [US2] Create `apps/web/src/components/shell/SettingsNav.tsx` (FR-009, FR-010, FR-011):
  - "← Back to {workspace}" (or "Back to your workspaces");
  - a **My account** `NavGroup` with Account;
  - a **Workspace · {name}** `NavGroup` listing `workspaceSettingsPages(role)`.

  Long names are cut with an ellipsis and carry a `title`. Delete
  `apps/web/src/components/shell/AdminNav.tsx`.
- [X] T020 [US2] In `apps/web/src/components/shell/Sidebar.tsx`, show `SettingsNav` in place of
  the main menu when `isSettingsPath(pathname)` is true. The workspace comes from the address on
  workspace pages, else the last used one (FR-012). Hide the Settings link there (FR-008). The
  top block and the bottom row stay.
- [X] T021 [US2] Rename the workspace "Settings" page to "General": the page title and the i18n
  key in `routes/_app/settings/workspace/$id/general.tsx` (FR-014).
- [X] T022 [US2] Test it in `apps/web/test/settings-nav-component.test.tsx`: the headings and
  links for admin, member and viewer, the Back link with and without a workspace, collapse
  remembered, the current page marked with `aria-current`, and each heading toggle's
  `aria-expanded` (US2 AS1–AS5, FR-021).

## Phase 5: US3 Menus lead to the right Settings page (P2)

**Goal:** the account menu and the switcher menu each open the right Settings page.

**Independent test:** quickstart step 9 and the US2 AS6 switch (step 5).

- [X] T023 [P] [US3] Rework `apps/web/src/components/shell/AccountMenu.tsx` (research R9, FR-018):
  - an avatar-only trigger that opens downward, aligned to the end;
  - a `MenuGroup` label with the name and email;
  - "Account settings" → `/settings/account`;
  - "Sign out".

  Remove the theme radio group and the "Profile" item. Update
  `apps/web/test/account-menu.test.tsx`.
- [X] T024 [P] [US3] In `apps/web/src/components/WorkspaceSwitcher.tsx`:
  - `pick` navigates to `switchTarget(pathname, workspace)` (FR-013);
  - add a "Workspace settings" item that opens the first page for the current role (FR-019).

  Update `apps/web/test/workspace-switcher.test.tsx`: the same-page switch, the role fallback,
  the template page, and the item target.

## Phase 6: US4 Deployment admin pages in the same Settings area (P2)

**Goal:** deployment admins see a Deployment heading. Others can't reach those pages.

**Independent test:** quickstart step 10.

- [X] T025 [US4] In `apps/web/src/components/shell/SettingsNav.tsx`, add the **Deployment**
  `NavGroup` with `DEPLOYMENT_PAGES` for `me.user.isDeploymentAdmin` only. With no workspace, show
  My account and Deployment only (US4 AS3).
- [X] T026 [US4] Tests:
  - in `apps/web/test/settings-nav-component.test.tsx`: the heading shows for a deployment admin
    and is absent otherwise, and the no-workspace case;
  - in `apps/web/test/guards.test.ts`: `/settings/deployment/users` redirects a
    non-deployment-admin to `/` (US4 AS2).

## Phase 7: Polish

- [X] T027 Edit the i18n keys in `apps/web/src/i18n/en.json` (research R11):
  - add `settings.*`, `shell.settings` and `shell.version`;
  - remove `shell.admin`, `sidebar.overview`, `userMenu.admin` and `common.profile` if unused.

  Before removing a key, grep the Communication tables in `specs/*/spec.md` for its text. In
  `specs/005-board-ui-refresh/spec.md`, replace the quoted "Overview" in the "Sidebar groups" row
  with an unquoted note: "superseded by 016". Run `pnpm i18n:check`; it passes.
- [X] T028 [P] Update the docs paths per research R12: `MANUAL.md`, `README.md` and
  `docs/self-hosting.md`.
- [X] T029 Run the SC-005 grep from quickstart.md over `apps/web/src`, `apps/server/src`,
  `packages` and `plugins`. Fix any page link left on an old path.
- [X] T030 Repoint the e2e specs that use old paths. These files are in `apps/web/e2e/`:
  `a11y`, `appearance`, `archive`, `comments`, `email`, `keyboard`, `labels`, `notifications`,
  `same-origin`, `shell`, `subtasks`, `task-drawer`, `us2-sign-in`, `us3-invitations`,
  `us4-providers`, `us5-domains`, `us7-reset` and `us8-oversight`. Where a spec used the account
  menu's theme item, use the bottom switch.
- [X] T031 Run all the gates and fix what fails:
  - `pnpm --filter @ppm/web build`
  - `pnpm typecheck`
  - `pnpm check`
  - `pnpm i18n:check`
  - `pnpm test`

  `pnpm test:e2e` is not a gate; the owner runs it on demand.
- [X] T032 Run the reviewers per CLAUDE.md: group the changed files by reviewer and run one
  subagent per reviewer, in parallel. Fix the real issues and list what was skipped.
- [X] T033 Owner: walk through quickstart.md steps 1–16 in `pnpm dev`. Done 2026-12-03 by a
  throwaway Playwright script (Chromium) on a fresh local deployment: steps 1–13, 15 and 16 pass.
  Step 15 found the avatar button named "Account menu" while it showed initials (WCAG 2.5.3); the
  initials now lead its name. Step 14 (digest email link) needs a mail stand-in, so it rests on
  `apps/server/test/email/digest.test.ts`.

## Dependencies

- Setup (T001–T003) → Foundational (T004–T012) → the stories.
- T004 → T005. T005 is needed by T008 (index redirect), T017, T019, T020 and T024.
- T006 → T016 and T019. T007 → T008. T008 and T009 → T010 → T011 and T012.
- US1 (T013–T018) and US2 (T019–T022) both edit `Sidebar.tsx`: do T017 before T020.
- US3 needs T005 only. It can run in parallel with US2 after Foundational.
- US4 needs T019.
- Polish comes last. T031 comes after T027–T030.

## Parallel examples

- Setup: T001, T002 and T003 together.
- Foundational: T006 and T007 together, after T005.
- US1: T013 and T015 together, then T014, T016, T017.
- US3: T023 and T024 together (different files).
- Polish: T028 alongside T027.

## Implementation strategy

1. **MVP = Foundational + US1 + US2.** The pages live under `/settings`, the main sidebar is
   short, and the Settings menu makes account and workspace clear. That covers all three of the
   owner's goals.
2. Then add US3 (the menus as a second way in) and US4 (the Deployment heading, which replaces
   today's Admin view).
3. Polish: the strings, docs, e2e, gates and reviewers.
