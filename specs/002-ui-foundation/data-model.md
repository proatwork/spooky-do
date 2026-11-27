# Data Model: UI Foundation and Personal Appearance

Feature 002 adds two columns to the existing `user` table and one browser-side record. The rest of
001's model ([../001-setup-signin-workspaces/data-model.md](../001-setup-signin-workspaces/data-model.md))
is unchanged.

## `user` (changed)

New columns, added by migration `apps/server/migrations/0002_appearance.sql`. better-auth owns the
table, so the columns are camelCase, like 001's other better-auth columns.

| Column | Type | Rules | Default |
|---|---|---|---|
| `theme` | text, not null | `check (theme in ('light', 'dark', 'auto'))` | `'auto'` |
| `accent` | text, not null | `check (accent in ('blue', 'indigo', 'violet', 'rose', 'orange', 'green', 'teal', 'graphite'))` | `'blue'` |

- **Who writes it:** only the person themselves, through `PATCH /me`. In better-auth these are
  `userAdditionalFields` with `input: false`, so better-auth's own `update-user` endpoint can't
  set them (spec FR-023).
- **Who reads it:** the person's own session. `GET /me` returns it, and it travels with the
  session lookup, at no extra query. Nobody else's screens show it.
- **Existing rows:** the migration's defaults give every existing account Auto and Blue (spec
  FR-017). Nothing is backfilled by hand.
- **One source for the values:** `packages/shared` exports `THEMES`, `ACCENTS`, `themeSchema` and
  `accentSchema`. A server test checks that the migration's `CHECK` lists match them exactly.
- **Audit:** none. An appearance change is a personal preference, not an admin action, so 001's
  audit rules don't cover it.
- **Generated types:** `apps/server/src/db/types.ts` is regenerated with `pnpm db:types` after the
  migration. It's never edited by hand.

## Remembered appearance (browser only, not data of record)

| Where | Key | Value |
|---|---|---|
| `localStorage` | `ppm.appearance` | JSON `{ "theme": "light" \| "dark" \| "auto", "accent": "<preset>" }` |

- **Written:** whenever an appearance is applied: at sign-in from `/api/me`, after a change, or
  after a failed change is reverted.
- **Read:** by the inline script in `index.html` before the first paint, on every page,
  signed-out pages included.
- **Invalid data:** unknown values, bad JSON or storage being unavailable all fall back to Auto and
  Blue, without errors.
- **Sign-out:** the key is kept (clarification, 2026-11-27).
- The `ppm.` prefix is the code namespace, not the product name, so `APP_NAME` doesn't change it.

## Deployment setting (configuration, not data)

| Setting | Where | Rules | Default |
|---|---|---|---|
| `APP_NAME` | `wrangler.jsonc` `vars` | 1–40 characters after trimming. Validated at startup in `src/env.ts`. | `"PPM"` |

## State transitions

Appearance has no lifecycle beyond its current value. A change applies immediately in the browser,
then the server write either succeeds (the remembered copy is kept) or fails (the previous value is
re-applied and remembered again, and the error is shown).
