-- Feature 002: personal appearance (specs/002-ui-foundation/data-model.md `user.theme`, `user.accent`).
--
-- [BA+] columns on better-auth's `user` table, so they stay camelCase like 001's. Existing rows get
-- the defaults, Auto and Blue (spec FR-017). The CHECK lists must equal `THEMES` and `ACCENTS` in
-- packages/shared/src/appearance.ts (test/repositories/appearance-schema.test.ts).

alter table "user" add column "theme" text not null default 'auto'
  check ("theme" in ('light', 'dark', 'auto'));

alter table "user" add column "accent" text not null default 'blue'
  check ("accent" in ('blue', 'indigo', 'violet', 'rose', 'orange', 'green', 'teal', 'graphite'));
