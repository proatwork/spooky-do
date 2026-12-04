# Quickstart: Validate the Fluid Layout

## Automated

From the repo root:

```sh
pnpm --filter @ppm/web test        # jsdom: shell + task page width classes (R6)
pnpm --filter @ppm/web typecheck
pnpm check                         # biome
```

Existing e2e (`pnpm --filter @ppm/web test:e2e`) runs on demand only, not as a gate. It needs the
sandbox off.

## By hand in the browser

1. Start the app with `pnpm dev` (builds the web app, then runs the server in workerd; needs the sandbox off) and sign in. Use a workspace with a project that has 8 columns.
2. Use the chrome-devtools MCP (`resize_page`, `evaluate_script`) or a desktop browser.
3. At each width — 375, 768, 1280, 2560 px — open Home, a board, the list view, the Inbox,
   My tasks, Search results, a settings page and a full task page. On each:
   - `document.documentElement.scrollWidth <= innerWidth` is `true` (SC-003, FR-007).
4. At 2560 px, on every page except the full task page:
   - `innerWidth - document.getElementById("content").getBoundingClientRect().right` is `0`, and
     the content ends 2rem (32 px) from the window edge (SC-001).
5. At 2560 px on the board: count fully visible columns. Expect about 7 (before the change: 3).
   (SC-002)
6. At 2560 px on the full task page: the page is no wider than 72rem (1152 px), starts next to the
   sidebar, and the properties column sits next to the text (FR-005a).
7. Forms on settings pages and paragraphs keep their narrow widths (FR-005).
8. Sign-in page and a public shared link look as before (FR-006).
