# Research: UI Foundation and Personal Appearance

Decisions for feature 002. Each has a decision, the reason, and what was rejected. Version and
API facts were checked against the installed packages on 2026-11-27, not from memory.

## R1. UI kit: Base UI directly, no shadcn

- **Decision:** keep building on `@base-ui/react` 1.9.0 with our own thin wrappers in
  `apps/web/src/components/ui/`. It already ships every primitive this feature needs: `drawer`,
  `dialog`, `menu` (with radio items), `radio-group`, `toggle-group`, `combobox`, `tooltip` and
  `field`.
- **Why:** the 001 plan named "shadcn on Base UI", but shadcn was never set up; 001 shipped five
  hand-written wrappers instead. That deviation is recorded here. shadcn's components would add
  `class-variance-authority`, `clsx`, `tailwind-merge` and `lucide-react`, and the spec allows no
  new dependencies. Five to ten small wrappers over Base UI cover the screens we have.
- **Rejected:** adopting shadcn now (new dependencies, and a second styling vocabulary to keep in
  step); Radix (a second headless library next to Base UI).

## R2. Theme mechanism

- **Decision:** two attributes on `<html>`: `data-theme="light|dark"` (Auto already resolved) and
  `data-accent="<preset>"`, plus `color-scheme` set to match. `styles.css` defines the neutral
  tokens per theme and the accent tokens per theme and preset as CSS custom properties.
  Tailwind 4 reads them through `@theme`, and `@custom-variant dark` keys off
  `[data-theme="dark"]`, so components keep using token classes (`bg-surface`, `text-ink`,
  `bg-accent`) and never branch on theme.
- **Auto:** the app resolves Auto with `matchMedia("(prefers-color-scheme: dark)")` and listens for
  changes, so a device switching to dark changes the app within a second (spec US2 scenario 2).
- **Rejected:** a `.dark` class (equivalent but less explicit, with no slot for the accent);
  separate stylesheets per theme (a second request, and a flash while it loads).

## R3. No flash on load

- **Decision:** a small inline script in `index.html` `<head>`, placed before the stylesheet. It
  reads the remembered appearance from `localStorage` (key `ppm.appearance`, JSON
  `{ theme, accent }`), resolves Auto, and sets the attributes on `<html>` before the first paint.
  Invalid or missing data falls back to Auto and Blue. Signing out leaves the key in place
  (clarification, 2026-11-27).
- **Why inline:** a blocking external script costs an extra round trip before first paint on
  every cold load. There's no CSP today; if one is added, this script needs its hash, which is
  noted in `docs/self-hosting.md`.
- **Account sync:** when `/api/me` arrives with a different appearance, the app applies it once and
  rewrites the key (FR-020).
- **Rejected:** reading the appearance from a cookie in the Worker (it would need the Worker on
  every navigation for this alone, and a cookie on every request); waiting for `/api/me` before
  rendering (it delays every page).

## R4. Storing the appearance on the account

- **Decision:** two new `user` columns added by migration `0002_appearance.sql`:
  `theme text not null default 'auto' check (theme in ('light','dark','auto'))` and
  `accent text not null default 'blue' check (accent in (...the 8 presets...))`. They're declared
  as better-auth `userAdditionalFields` with `input: false`, so:
  - they arrive with the session lookup every request already does, giving `GET /me` and
    `get-session` no extra queries (spec budget);
  - better-auth's own `update-user` endpoint can't set them; only our `PATCH /me` can, so a
    person can change only their own (FR-023).
- **Shared list:** the themes and accents live once in `packages/shared` (`THEMES`, `ACCENTS`,
  zod `themeSchema`, `accentSchema`), used by the server's validation, the web app and the
  migration's `CHECK` (kept in step by a test that reads the migration).
- **Writes:** `PATCH /me` accepts `theme?` and `accent?` next to `name?` and `position?`. It stays
  at 2 queries (session lookup plus one update), within the spec's limit of 3.
- **Rejected:** a separate `user_preference` table (an extra query on every read for two values);
  storing only in the browser (the spec requires following the person across devices).

## R5. Contrast: computed, not eyeballed

- **Method:** a script converts OKLCH to sRGB and computes WCAG 2 contrast. For each accent and
  theme it looks for the lightest (light theme) or darkest (dark theme) fill that still gives
  7:1 against both the button label and the page surface, at the highest chroma inside the sRGB
  gamut.
- **Result (2026-11-27):** all 8 presets reach 7:1 in both themes.

  | Accent | Light-theme fill (white label) | Ratio | Dark-theme fill (near-black label) | Ratio |
  |---|---|---|---|---|
  | Blue | `oklch(0.460 0.150 255)` | 7.02 | `oklch(0.710 0.152 255)` | 7.41 |
  | Indigo | `oklch(0.470 0.200 275)` | 7.14 | `oklch(0.720 0.144 275)` | 7.51 |
  | Violet | `oklch(0.480 0.200 295)` | 7.02 | `oklch(0.725 0.160 295)` | 7.45 |
  | Rose | `oklch(0.480 0.192 5)` | 7.08 | `oklch(0.735 0.170 5)` | 7.51 |
  | Orange | `oklch(0.470 0.134 45)` | 7.02 | `oklch(0.730 0.170 45)` | 7.53 |
  | Green | `oklch(0.440 0.120 150)` | 7.14 | `oklch(0.695 0.160 150)` | 7.50 |
  | Teal | `oklch(0.445 0.076 190)` | 7.10 | `oklch(0.695 0.120 190)` | 7.41 |
  | Graphite | `oklch(0.455 0.020 260)` | 7.07 | `oklch(0.710 0.020 260)` | 7.43 |

  Surfaces: light `oklch(0.99 0.003 260)`, dark `oklch(0.20 0.008 260)`; dark-theme label
  `oklch(0.17 0.008 260)`.
- **Trade-off to show the owner:** to reach 7:1 with a white label, light-theme Orange becomes a
  burnt orange and Teal a muted, dark teal. Both still read as their names but are darker than
  most apps' versions. Relaxing to 4.5:1 (AA) would brighten them. **The owner chose to keep 7:1 (2026-11-27)** and will
  review the swatches in the running app.
- **Per-theme accent tokens:** `--accent` (fill, links, current marker), `--accent-ink` (label on
  the fill), `--accent-soft` (selected-row tint, at most 10% of the surface) and `--focus` (focus
  ring, at least 3:1 against both surfaces; the accent itself qualifies).
- **Guard:** a unit test parses the token blocks in `styles.css`, recomputes every FR-024 pairing
  for all 16 combinations, and fails below the threshold (SC-001). The conversion is a small
  custom module (Constitution Check, XVII).

## R6. Product name (`APP_NAME`)

- **Decision:** `APP_NAME` is a plain `vars` entry in `wrangler.jsonc` with the default `"PPM"`,
  validated at startup (1–40 characters after trimming; otherwise startup fails with a clear
  message). It isn't a secret.
- **Getting it into the page without JavaScript:** Wrangler 4.165's `run_worker_first` accepts
  negative rules ("matches to negative rules will go to the Asset Worker", from its config
  schema). The config becomes `run_worker_first: ["/*", "!/assets/*"]`, so hashed build files
  still go straight to the asset server and every navigation reaches the Worker. For HTML
  responses, the Worker fetches the page from `ASSETS` and uses `HTMLRewriter` to set `<title>`
  and `<html data-app-name="…">`, escaping the value. Link previews in Slack or Teams, which don't
  run JavaScript, then show the right name too (constitution XIII, reaching people outside the
  app).
- **Inside the app:** i18next 27.2.2 supports `interpolation.defaultVariables` (since 26.7.0). It is
  set once from `document.documentElement.dataset.appName`, so every catalogue string can use
  `{{appName}}` with a single source. No catalogue string contains "PPM" literally; a test checks
  this.
- **Cost:** no database query. A Worker invocation per navigation, which only streams the asset
  through `HTMLRewriter`.
- **Operator note for `docs/self-hosting.md`:** a variable changed in the Cloudflare dashboard is
  overwritten by the next `wrangler deploy` unless `keep_vars` is set; set it in `wrangler.jsonc`
  instead.
- **Spike result (T002, 2026-11-27, Wrangler 4.165 `wrangler dev`):** with
  `run_worker_first: ["/*", "!/assets/*"]`, `env.ASSETS.fetch(request)` from the Worker returns
  `index.html` (200, `text/html`) for a deep link such as `/workspace/x/members`, both for a
  browser-style navigation (`Sec-Fetch-Mode: navigate`, `Accept: text/html`) and for a bare
  request without those headers. The single-page fallback still applies, so **no fallback code
  is needed**. `/assets/<hashed>.js` is served without the Worker; `/index.html` redirects (307)
  to `/`. Two findings shaped `src/http/page.ts`: `HTMLRewriter` `setInnerContent` escapes text,
  but `setAttribute` escapes only `"`, so the handler escapes `&`, `<` and `>` itself. The
  asset server's `Cache-Control` passes through, but its `ETag` and `Last-Modified` are dropped
  from rewritten pages and conditional headers aren't forwarded: otherwise a browser could
  revalidate to a 304 and keep a page carrying the old `APP_NAME` (found in review).
- **Rejected:** fetching the name through `/api/setup/status` (the static HTML would still carry a
  literal title, and link previews would show it); a build-time substitution (each company would
  have to rebuild).

## R7. Layout, breakpoint and navigation landmarks

- **Breakpoint:** the sidebar shows from 768 px wide (Tailwind `md`); below that it becomes a Base
  UI `Drawer` opened by "Open menu". The sidebar is 15 rem wide and the content column is capped
  at 72 rem, with prose capped at 70 characters.
- **Landmarks:** exactly one `<nav>`, labelled "Main", holds the sidebar links, so 001's
  `getByRole("navigation").getByRole("link", …)` selectors stay unambiguous. The drawer reuses the
  same component rather than rendering a second copy (on narrow screens the sidebar column isn't
  rendered).
- **Accessible names kept from 001** (FR-015, SC-006): the buttons "Switch workspace" and "Account
  menu"; the menu item "Sign out"; the links "Home", "Members", "Settings" and "Audit log"; and
  the admin links "Workspaces", "Users", "Sign-in methods", "Company domains" and "Audit log". The
  admin view and the workspace view never render together, so "Audit log" stays unique on a page.
- **Admin view:** the `/admin/*` routes render the admin variant of the sidebar (clarification,
  2026-11-27). "Back to {workspace}" uses `lastWorkspaceId`, which 001 already stores.
- **Workspace switcher:** Base UI `Combobox`, which supports type-to-filter for 200 workspaces.
- **Account menu:** Base UI `Menu` with a `RadioGroup` of Light, Dark and Auto between Profile and
  Sign out (clarification, 2026-11-27).

## R8. Typeface and icons

- **Type:** the system UI stack (`ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`).
  `styles.css` named Inter but never loaded it, so most people already saw the system font. No
  web font is loaded, which also means no extra request before first paint.
- **Scale:** a fixed rem scale with a ratio of about 1.2: 0.8125, 0.875 (body), 1, 1.25 and
  1.5 rem.
- **Icons:** about 8 hand-drawn 16 px SVG icons in `components/icons.tsx` (menu, close, check,
  chevron, sun, moon, monitor and back arrow), with `currentColor` strokes so they follow the theme
  and forced-colours mode.

## R9. States, motion and forced colours

- **Loading:** a `Skeleton` row component for lists; buttons get a `pending` state that keeps their
  width, sets `aria-busy` and disables them.
- **Errors:** an `ErrorState` that shows the existing error sentence and a "Try again" button
  wired to the query's `refetch`.
- **Motion:** 150–200 ms opacity and colour transitions only. A global
  `@media (prefers-reduced-motion: reduce)` rule removes transitions and animations.
- **Forced colours:** controls keep a real 1 px border, so it shows in high-contrast mode. The
  current nav item adds `aria-current="page"`, bold weight and a check icon, so it doesn't rely on
  colour. A `@media (forced-colors: active)` block gives the selected swatch and the current item
  a `Highlight` outline.
- **Hard-coded colours:** the nine files using `bg-white`, `bg-gray-*` or `bg-black` move to tokens.
  A unit test greps `src/` for raw palette classes and fails if they come back.

## R10. Automated accessibility check (SC-002)

- **Finding:** a credible automated WCAG 2.2 AA scan needs axe-core. The usual way to run it from
  Playwright is `@axe-core/playwright` (a development dependency only, nothing shipped).
- **Conflict:** the spec says "no new dependencies", and the owner's rules require approval for
  any new dependency.
- **Decision (approved by the owner, 2026-11-27):** add `@axe-core/playwright` as a development
  dependency, pinned to the newest release at least 7 days old. An e2e spec scans every screen in
  both themes with the WCAG 2.2 AA rule set, and requires 0 violations (SC-002 as written).
- A hand-written checker is rejected: it would be large and untrustworthy.

## R11. Testing approach

- **Server (workerd):**
  - `PATCH /me` accepts every theme and accent and refuses others with `VALIDATION_FAILED`;
  - better-auth `update-user` can't change them;
  - `GET /me` and `get-session` return them;
  - budgets: `GET /me` 3, `PATCH /me` 2;
  - migration `CHECK` values match `packages/shared`;
  - `APP_NAME` validation, and the `HTMLRewriter` output (title escaped, `data-app-name` set).
- **Web (jsdom):**
  - appearance store: apply, remember, revert on failure, Auto media listener;
  - sidebar contents by role (member, workspace admin, deployment admin) and the admin view;
  - the account-menu theme radio;
  - the accent radio group with arrow keys;
  - no raw palette classes; no literal "PPM" in catalogues;
  - the contrast test (R5).
- **End to end (three browsers):**
  - appearance follows the account across two browser contexts;
  - no flash: `/api/*` delayed by 2 s, and `<html>` already carries the remembered theme and the
    page background is the right colour before any API answer;
  - the drawer at 375 px;
  - a keyboard-only walkthrough of each 001 flow;
  - the axe scan of every screen in both themes.
- All 001 tests must pass with changes only to layout-dependent selectors (SC-006).
