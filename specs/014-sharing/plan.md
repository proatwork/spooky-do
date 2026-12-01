# Implementation Plan: Sharing

**Branch**: `014-sharing` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

## Summary

Three pieces, matching the three sharing lines of constitution XIII:

1. **Copy actions on tasks.** "Copy link", "Copy as Markdown" and "Copy branch name" in the
   Task actions menu. The branch slug and the Markdown block are pure functions in
   `@ppm/shared` (research R1, R2). The clipboard code that two components already repeat
   becomes one hook (R3).
2. **Comment links.** "Copy link" in every comment's menu. It reuses 006's
   `?highlight=&through=` address (R4).
3. **Public link per project.** Admins turn it on in Project settings. The project row stores a
   SHA-256 hash of the token and an encrypted copy of it (R5). A new public API under
   `/api/share/{token}` returns allowlisted `Public*` shapes, each in one batch, so it costs one
   query (R6). It has its own per-IP rate limit and `noindex`/`no-store`/`no-referrer` headers
   (R7). The web app gains `/share/{token}` and `/share/{token}/t/{ref}` outside the signed-in
   shell, and a "Public" badge in the project header (R8).

## Technical Context

- **Dependencies:** none new.
- **Storage:** D1. Migration `0011_sharing.sql` (data-model.md):
  - adds the public-link columns to `project`;
  - rebuilds `audit_log_entry` for three actions and the `project` target type.
- **Platform:** a new Workers Rate Limiting binding, `SHARE_RATE_LIMITER` (120 a minute per IP).
- **Testing:**
  - Vitest in workerd for the routes, allowlist, isolation, budgets and migration;
  - Vitest for the shared slug and Markdown functions;
  - Vitest in jsdom for the menus, Project settings and public pages;
  - no E2E (owner).
- **Constraints:** query budgets as in spec. Public answers MUST NOT carry anything outside the
  allowlist.

## Constitution Check

| # | Principle | Status | How |
|---|---|---|---|
| I | Workers | ✅ | Same Worker; a Rate Limiting binding |
| II | One D1 | ✅ | Two columns on `project`; nothing new outside D1 |
| III | One contract | ✅ | Every new route is in the OpenAPI contract, the scope map (closed to plugins) and the living contract |
| VI | Isolation | ✅ | The token resolves to one workspace and project, and every public query is pinned to both. Isolation matrix entries and cross-project tests |
| VII | Security | ✅ | 256-bit tokens looked up by hash, encrypted copy, per-IP rate limit, `noindex`, `no-store`, `no-referrer`, audit entries, admin-only changes |
| X | Budgets | ✅ | Each public read is one batch. Budget tests with literal paths |
| XI | Tests | ✅ | Allowlist test (no user IDs, names, emails, comments), off/replace/archive tests, slug and Markdown tests, jsdom tests |
| XIII | Communication | ✅ | Every sharing bullet except chat previews (Slack/Teams not in this run). Spec Communication rows map to catalogue keys. Glossary gains Public link |
| XVII | Reuse | ✅ | Secrets port, audit log, 006 highlight links, the existing Markdown renderer, `PAGE_SIZE` |

### Custom modules

| Module | Why hand-written | research.md |
|---|---|---|
| `packages/shared/src/branch-name.ts` | About 20 lines on `String.normalize`; a slug library would add a dependency for one call | R1 |
| `packages/shared/src/task-markdown.ts` | Formatting our own fields; no library knows them | R2 |

### Complexity Tracking

| Exception | Why | Rejected alternative |
|---|---|---|
| `audit_log_entry` rebuilt again | SQLite can't change a CHECK | No audit entries for public links: an admin couldn't tell who exposed a project |
| A second set of task shapes (`Public*`) | An allowlist can't leak a field added to `Task` later | Stripping fields from `TaskSchema`: every new field would be public by default |

## Phases

1. **Setup:** glossary, contract, `SHARE_RATE_LIMITER` binding and worker types.
2. **Foundation:** migration `0011`, codegen, audit actions, the shared branch-name and Markdown
   functions with tests.
3. **US1 copy actions (web):** the clipboard hook, Task actions items, status line.
4. **US2 comment links (web):** the comment menu item.
5. **US3 public link (server):** link routes for members and admins; the public API with
   headers and rate limit; allowlist, isolation, budget, archive and audit tests. **MVP.**
6. **US3 public link (web):** Project settings section, header badge, public project and task
   pages, guard and page headers.
7. **Polish:** OpenAPI, docs (MANUAL, self-hosting, glossary), full gates, reviewers.
