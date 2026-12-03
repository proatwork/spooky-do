# Quickstart: Validate Sidebar and Settings Layout

## Prerequisites

- nvm Node 22 with pnpm 12 (not the pnpm 8 on PATH).
- A local deployment with a deployment admin (Mihai), a workspace "Marketing" where Ana is Admin
  and Bo is Member, and a second workspace "Sales" where Bo is Member.

## Checks

```sh
pnpm --filter @ppm/web build   # also regenerates routeTree.gen.ts
pnpm typecheck
pnpm check
pnpm i18n:check                # catalogs + every spec's Communication table
pnpm test                      # web (jsdom) + server (workerd; run outside the sandbox)
pnpm test:e2e                  # outside the sandbox
```

Expected: all pass. `rg -n '"/profile"|/admin/|/workspace/\$id/(members|labels|workflows|plugins|settings|audit)' apps/web/src apps/server/src packages`
finds no page links. API paths under `/api/` don't count (SC-005).

## Manual walk-through (`pnpm dev`)

1. **Bo (Member), main sidebar.** Check the order: switcher, bell and avatar; search box; Home;
   My tasks; Projects; Settings; `v0.1.0` and the theme switch. There's no Members, Labels,
   Workflows, Plugins or Admin link. (US1 AS1–2, SC-001)
2. **Search box.** Click it: the palette opens. Close it, then press `/`: it opens again. (US1 AS4)
3. **Theme switch.** Pick Dark: the app turns dark at once. Reload: it stays dark. The account
   page's Appearance shows Dark. (US1 AS5)
4. **Settings as Bo.** Click Settings: the Members page of Marketing opens. The menu shows "Back to
   Marketing", "My account" / Account and "Workspace · Marketing" with Members, Labels,
   Workflows and Plugins only. (US2 AS2)
5. **Settings as Ana (Admin).** The Workspace heading also shows General and Audit log. Open
   Labels, then pick Sales in the switcher: Sales's Labels opens. (US2 AS1, AS6)
6. **Role fallback.** As Ana on Marketing's Audit log, pick a workspace where she's a Member:
   that workspace's Members page opens. (FR-013)
7. **Collapse.** Collapse "Workspace · Marketing" and reload: it stays collapsed. (US2 AS5)
8. **Back.** Click "Back to Marketing": Marketing's Home and the main sidebar return. (US2 AS4)
9. **Menus.** The avatar menu shows the name and email, Account settings and Sign out.
   "Workspace settings" in the switcher opens General (Ana) or Members (Bo). (US3 AS1–3)
10. **Mihai (deployment admin).** Settings shows a third heading "Deployment" with nine pages.
    As Bo, `/settings/deployment/users` sends you to `/`. (US4 AS1–2)
11. **Old addresses.** `/profile`, `/admin/users` and `/workspace/{id}/labels` show "not found".
12. **Narrow window (< 768 px).** Open the drawer and check the same sidebar. Click the search
    box: the drawer closes and the palette opens.
13. **Password change pending.** The theme switch is hidden. (US3 AS4)
14. **Email link.** Trigger a digest (MANUAL.md "Email"). Its settings link opens
    `/settings/account`. (FR-016)
15. **Keyboard and screen reader.** Run an accessibility scan (for example, the axe browser
    extension) on the main sidebar and on a Settings page, as Bo and as Mihai. There are no
    violations. Use Tab only: you reach the search box, every link, each heading toggle and the
    theme switch, and the focus is always visible. (FR-021)
16. **30 projects.** Seed 30 projects in Marketing and make the window 768 px tall. Home and My
    tasks stay visible, and only the project list scrolls. (SC-004)
