# Quickstart: validating feature 002

Run from the repository root with pnpm 12. The commands are in [MANUAL.md](../../MANUAL.md).

## Automated gates

```bash
pnpm check && pnpm typecheck && pnpm i18n:check && pnpm openapi:check
pnpm db:migrate:local && pnpm db:types --verify
pnpm test        # server, web and shared, including the contrast and no-raw-colour tests
pnpm test:e2e    # Chromium, Firefox and WebKit
```

Expected: everything passes, and every 001 end-to-end test still passes (spec SC-006).

## Scenarios

| # | Scenario | Steps | Expected | Spec |
|---|---|---|---|---|
| 1 | Shell for a member | Sign in as a member of two workspaces | The sidebar shows the current workspace, Home and Members, and the account menu. The switcher changes workspace. There's no Admin entry. | US1 1–3, 5 |
| 2 | Shell for a deployment admin | Sign in as the admin, open Admin, then "Back to {workspace}" | The admin view lists only the 5 admin pages and returns to the workspace | US1 4 |
| 3 | Phone width | Resize to 375 px wide | "Open menu" shows the drawer. Picking a page closes it. Escape closes it and focus returns to the button. | US1 6 |
| 4 | Old links | Open a bookmarked 001 URL, such as `/workspace/<id>/members` | The same page opens, inside the shell | US1 8, FR-007 |
| 5 | Appearance follows the account | Pick Dark and Teal on the profile, then sign in from a second browser | Dark and Teal apply there once the account loads | US2 3–5 |
| 6 | No flash | With Dark and Teal remembered, reload with the network slowed (DevTools, "Slow 3G") | The very first frame is already dark and teal, the sign-in page included | US2 6, SC-004 |
| 7 | Auto | Choose Auto, then switch the operating system between light and dark | The app follows within a second, without a reload | US2 2 |
| 8 | Theme from the menu | Account menu → Theme → Light | The theme applies at once, and the profile shows Light | clarification, FR-005 |
| 9 | Save fails | Go offline, pick Rose | The app goes back to the previous accent and shows "We couldn't save your appearance, so it's back to how it was. Try again." | US2 7 |
| 10 | Keyboard only | Do every 001 flow without a mouse | Each one can be finished, the focus ring is always visible, and "Skip to content" comes first | US3 7, SC-003 |
| 11 | Reduced motion and forced colours | Turn on reduced motion, then Windows high contrast or Chrome DevTools' "forced-colors: active" | Nothing animates. The controls, the current page and the selected swatch stay visible. | US3 6, FR-027 |
| 12 | Product name | Set `APP_NAME = "Acme Projects"` in `apps/server/wrangler.jsonc` `vars` and restart `pnpm dev` | The tab title, the signed-out header and the Appearance text say "Acme Projects", even with JavaScript off for the title | FR-008a |
| 13 | Screen reader | VoiceOver (Safari) or NVDA (Firefox): go through the sidebar, the account menu and the accent choices | The landmarks are announced, the current page is announced as current, and each swatch reads its name and checked state | US2 8, US3 |

Scenarios 6, 7, 9 and 11 also have automated tests. Record the manual results in the table below.

## Results

| # | Date | Result | Notes |
|---|---|---|---|
| 1–4 | 2026-11-27 | Pass (automated) | `e2e/shell.spec.ts`, `test/shell.test.tsx`, in Chromium, Firefox and WebKit |
| 5–7, 9 | 2026-11-27 | Pass (automated) | `e2e/appearance.spec.ts`, `test/appearance*.test.ts*`, three browsers |
| 8 | 2026-11-27 | Pass (automated) | `test/account-menu.test.tsx` |
| 10 | 2026-11-27 | Pass (automated) | `e2e/keyboard.spec.ts`, three browsers (WebKit with Option+Tab, as Safari users do) |
| 11 | — | Unverified | The reduced-motion and forced-colours CSS is in `styles.css`; no one has looked at it in high-contrast mode yet |
| 12 | — | Unverified by hand | The rewrite and escaping are covered by `apps/server/test/http/page.test.ts` and the T002 spike under `wrangler dev`; a full `pnpm dev` run with a renamed `APP_NAME` hasn't been done |
| 13 | — | Unverified | Manual screen-reader pass, not run |
| SC-002 | 2026-11-27 | Pass (automated) | `e2e/a11y.spec.ts`: 0 WCAG 2.2 AA violations on every screen, Light and Dark, in Chromium and WebKit. Firefox is skipped: under axe its page process crashes on `aria-labelledby` name computation. Base UI's focus guards are excluded as third-party internals. Fixed on the way: the switcher and account-menu names now start with their visible text (2.5.3) |

### 001 test changes (SC-006)

Only selectors and layout-dependent assertions changed; every behaviour assertion was kept.

| File | Change | Why |
|---|---|---|
| `apps/web/e2e/support.ts` `openWorkspace` | `getByRole("menuitem")` became `getByRole("option")` | The switcher is now a filterable combobox (T043); its rows are options |
| `apps/web/e2e/us3-invitations.spec.ts` | Same change for the invitee's switcher list | Same |
| e2e helpers and specs naming "Switch workspace" / "Account menu" | No change needed | The names now start with the visible text ("Engineering Switch workspace"); Playwright's name match is a substring |
| e2e helpers and specs naming "Switch workspace" / "Account menu" | No change needed | The names now start with the visible text ("Engineering Switch workspace"); Playwright's name match is a substring |
| `apps/web/test/header.test.tsx` | Removed; its tests moved to `workspace-switcher.test.tsx` and `account-menu.test.tsx` | `UserMenu` became `shell/AccountMenu`. Menu items became options, and "Administration" moved from the account menu to the sidebar's Admin link (FR-004, FR-005) |
| `apps/server/test/routes/me.test.ts` | The exact `GET /me` body now includes `appearance` | The contract gained the field (contracts/http-api.md) |
| `apps/web/test/live.test.ts` | The `Me` fixture gained `appearance` | Type-only, for the same contract change |
