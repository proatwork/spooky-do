# Implementation Plan: Sidebar and Settings Layout

**Branch**: `016-sidebar-settings` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/016-sidebar-settings/spec.md`

## Summary

This is a web-app layout change, with four link fixes on the server. No API change and no
database change.

1. **Main sidebar.** The top row has the switcher, the bell and the avatar (account menu). Under
   it come a search box that opens the existing palette (R6), Home and My tasks, and the
   Projects group. A Settings link sits at the bottom, above a row with `v{version}` (R8) and a
   compact Light / Dark / Auto switch built on `SegmentedControl` (R7).
2. **Settings area.** The page routes move under `/settings/…`: `account`,
   `workspace/$id/{general,members,labels,workflows,plugins,audit}` and `deployment/{nine pages}`
   (R1). The layout guards move with them (R2). Under `/settings` the sidebar shows `SettingsNav`
   in place of the main menu. It has three collapsible headings, remembered in the existing
   browser key (R5).
3. **One navigation model.** `lib/settings-nav.ts` holds the pure functions for the role-filtered
   page lists, the first page and the switch target (R3, R4). The Sidebar, SettingsNav, the
   switcher, the Settings link and the index routes all use it.
4. **Links outside the router.** `@ppm/shared` `app-paths.ts` holds the page paths that the server
   (`me.ts`, `digest.ts`, `jobs/plugins.ts`, `jobs/backups.ts`) and the mention HTML use (R10).
5. **Words and docs.** New and removed i18n keys, the 005 spec's "Overview" row (R11), glossary
   terms, and MANUAL, README and self-hosting paths (R12).

## Technical Context

- **Language/Version**: TypeScript 7 (tsgo), React 19.3, TanStack Router 1.170 (file routes,
  generated `routeTree.gen.ts`), TanStack Query 5, i18next 27, Tailwind 4, Base UI 1.9.
- **Primary Dependencies**: none new.
- **Storage**: none. There's a browser `localStorage` key change only (data-model.md).
- **Testing**:
  - Vitest in jsdom for the web: settings-nav functions test-first, then the shell parts;
  - Vitest in workerd for the server link changes;
  - Playwright: the existing e2e specs get the new paths. No new e2e test (owner; Complexity
    Tracking). workerd tests and e2e run outside the sandbox.
- **Target Platform**: browser SPA served as Workers static assets, unchanged.
- **Project Type**: web app (pnpm monorepo: `apps/web`, `apps/server`, `packages/shared`).
- **Performance Goals**: there are no new requests (SC-006). The sidebar uses only `/me` and
  the projects query it uses today.
- **Constraints**:
  - no redirects from old addresses;
  - the pages' content and permissions don't change (FR-020);
  - WCAG 2.2 AA on the new controls (FR-021).
- **Scale/Scope**:
  - about 22 route files move (no content change);
  - about 8 shell and component files change, and 2 small modules are new;
  - 4 server files change;
  - about 35 test and e2e files get path updates;
  - 4 docs change.

## Constitution Check

| # | Principle | Status | How |
|---|---|---|---|
| I | Workers | ✅ | No runtime change |
| II | One D1 | ✅ | No data change |
| III | One contract | ✅ | No endpoint added or changed. The OpenAPI file doesn't change |
| VI | Isolation | ✅ | The server's permission checks don't change. Hidden links are not the protection (FR-020) |
| VII | Identity | ✅ | Deployment pages keep the deployment-admin guard (R2) |
| X | Scale / budgets | ✅ | No endpoint, no query (SC-006) |
| XI | Tests | ⚠️ | Unit tests for the nav model and shell. Server tests for the link paths. The existing e2e are repointed. No new e2e test: see Complexity Tracking |
| XIII | Communication | ✅ | The spec Communication table matches the catalogs (`pnpm i18n:check`). GLOSSARY gains the Settings terms. Docs say the new paths |
| XVII | Reuse | ✅ | `SegmentedControl`, `Menu`/`MenuGroup`, `NavLink`, `SearchPalette`, `setAppearance`, the `useWorkspace` guard, the `SHARE_PATH` pattern |

### Custom modules

| Module | Why hand-written | research.md |
|---|---|---|
| `apps/web/src/lib/settings-nav.ts` | Our own page lists and roles. No library knows them | R3, R4 |
| `packages/shared/src/app-paths.ts` | Three path builders for our own routes | R10 |

Post-design re-check: still ✅, except XI (below).

### Complexity Tracking

| Exception | Why | Rejected alternative |
|---|---|---|
| No new e2e test for the new sidebar and Settings flow (XI) | Owner decision, 2026-12-03, as in 014. jsdom tests cover the behaviour. Quickstart steps 15–16 cover the a11y scan and the 30-project layout by hand | A new `shell.spec.ts` flow (owner declined) |

## Project Structure

### Documentation (this feature)

```text
specs/016-sidebar-settings/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/ui-routes.md
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
package.json                                   # + "version": "0.1.0"
packages/shared/src/app-paths.ts               # new (R10), exported from index
apps/server/src/
├── routes/me.ts                               # PROFILE_PATH → ACCOUNT_SETTINGS_PATH
├── email/digest.ts                            # profile link
├── jobs/plugins.ts                            # plugins notification link
└── jobs/backups.ts                            # backups notification link
apps/web/src/
├── lib/settings-nav.ts                        # new (R3, R4)
├── lib/version.ts                             # new (R8)
├── lib/appearance.ts                          # source "menu" → "sidebar"
├── routes/_app.tsx                            # pass openSearch to AppShell
├── routes/_app/settings/                      # moved pages + layouts + index routes (R1, R2)
│   ├── index.tsx, account.tsx
│   ├── workspace/$id/{route,index,general,members,labels,plugins,audit}.tsx
│   ├── workspace/$id/workflows/{index,$templateId}.tsx
│   └── deployment/{route,index,workspaces,users,sign-in,email,files,backups,domains,audit}.tsx
│       └── workflows/{index,$templateId}.tsx
├── routes/_app/workspace/$id/route.tsx        # uses WorkspaceLayout
├── routes/_app/{index,change-password}.tsx    # links to new paths
├── routes/unsubscribe/$token.tsx              # link to /settings/account
├── components/shell/
│   ├── AppShell.tsx                           # onSearch → Sidebar; drawer closes first
│   ├── Sidebar.tsx                            # new top row, search, bottom row, nav switch
│   ├── WorkspaceNav.tsx                       # Home + My tasks + Projects only
│   ├── SettingsNav.tsx                        # new, replaces AdminNav.tsx (deleted)
│   ├── NavGroup.tsx                           # extracted collapsible group + remembered state
│   ├── WorkspaceLayout.tsx                    # extracted guard + header (R2)
│   ├── AccountMenu.tsx                        # avatar trigger, name/email, Account settings
│   ├── SearchButton.tsx                       # new (R6)
│   └── ThemeSwitch.tsx                        # new, compact SegmentedControl (R7)
├── components/ui/segmented-control.tsx        # + compact option
├── components/WorkspaceSwitcher.tsx           # switchTarget + "Workspace settings" item
├── components/ui/inline-markdown.tsx          # mention link via app-paths
├── components/admin/BackupOverdueNotice.tsx   # link
├── components/workflows/ProjectWorkflow.tsx   # link
└── i18n/en.json                               # keys added / removed (R11)
apps/web/test/**, apps/web/e2e/**, apps/server/test/**   # path updates + new tests
GLOSSARY.md, MANUAL.md, README.md, docs/self-hosting.md   # R12
specs/005-board-ui-refresh/spec.md             # "Overview" row superseded (R11)
```

**Structure Decision**: existing monorepo layout. Moved pages keep their component folders
(`components/admin/`, `components/profile/`). Only route files and shell parts move or change.

## Risks

| Risk | Handling |
|---|---|
| A missed old link leads to "not found" | Typed router links fail `tsc` once routes move. The raw-string grep in quickstart catches the rest (SC-005) |
| `i18n:check` fails on removed keys quoted by old specs | Grep every spec's Communication table before removing a key. The 005 row gets a superseded note (R11) |
| `routeTree.gen.ts` out of date breaks typecheck | Build with the router plugin before `pnpm typecheck`. Never hand-edit it |
| Drawer and palette both modal → focus fights | Close the drawer first, then open the palette (R6) |
| Switch target wrong for an edge role or a template page | Pure function, test-first, with the table in contracts/ui-routes.md |
| e2e churn (about 18 specs) | Mechanical path updates in one pass. Run the full e2e outside the sandbox |

## Phases

1. **Setup:** root version, `app-paths.ts`, glossary terms.
2. **Foundation:** `settings-nav.ts` (test-first), `NavGroup` and `WorkspaceLayout` extraction,
   compact `SegmentedControl`.
3. **US2 Settings area (P1):** route moves, layouts, index routes, `SettingsNav`, nav switch in
   `Sidebar`, internal links, server links. **MVP with US1.**
4. **US1 Main sidebar (P1):** top row with the avatar, search box, slim `WorkspaceNav`, Settings
   link, bottom row with the version and theme switch.
5. **US3 Menus (P2):** account menu content, switcher item and switch target.
6. **US4 Deployment heading (P2):** heading, guard, no-workspace case.
7. **Polish:** i18n keys and the 005 row, docs, e2e repointing, full gates
   and reviewers.
