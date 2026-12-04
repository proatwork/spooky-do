# Implementation Plan: Fluid Layout

**Branch**: `main` (no feature branch created; spec dir `017-fluid-layout`) | **Date**: 2026-12-04 |
**Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/017-fluid-layout/spec.md`

## Summary

A web-only CSS change. No API, data or server change.

1. **Shell** (R1): `main#content` in `AppShell.tsx` loses `mx-auto max-w-[72rem]`. It fills the
   grid track to the right of the sidebar; padding stays.
2. **List pages** (R2): Inbox, My tasks and Search results lose their page-level `max-w-*`.
3. **Full task page** (R4): keeps today's 72rem width on its route wrapper, start-aligned, so the
   description and comments stay readable. Owner confirmed 2026-12-04.
4. **Everything else stays**: form, prose, dialog and drawer caps (R3); the board needs no change
   and shows more columns on its own (R5).
5. **Tests** (R6): one jsdom class assertion per changed page, in the existing test files; widths checked by hand (quickstart.md).

## Technical Context

- **Language/Version**: TypeScript 7 (tsgo), React 19.3, TanStack Router 1.170, Tailwind 4.
- **Primary Dependencies**: none new.
- **Storage**: none.
- **Testing**: Vitest in jsdom (`apps/web/test`). No new e2e (Complexity Tracking).
- **Target Platform**: browser SPA served as Workers static assets, unchanged.
- **Project Type**: web app (pnpm monorepo); only `apps/web` changes.
- **Performance Goals**: no new requests or renders.
- **Constraints**: no horizontal page scroll at any width (FR-007); WCAG 2.2 AA unchanged (reflow
  at 320 px still holds since phone layout is untouched).
- **Scale/Scope**: 5 source files (1 shell, 3 list routes, 1 task route), 1–2 test files.

## Constitution Check

| # | Principle | Status | How |
|---|---|---|---|
| I | Workers | ✅ | No runtime change |
| II | One D1 | ✅ | No data change |
| III | One contract | ✅ | No endpoint change; OpenAPI unchanged |
| VI | Isolation | ✅ | No permission change |
| X | Scale / budgets | ✅ | No request or query added |
| XI | Tests | ⚠️ | jsdom class tests + manual browser checks. No new e2e: see Complexity Tracking |
| XIII | Communication | ✅ | No new strings; no glossary term |
| XVII | Reuse | ✅ | Removes classes; adds no component or helper |

### Custom modules

None.

Post-design re-check: still ✅, except XI (below).

### Complexity Tracking

| Exception | Why | Rejected alternative |
|---|---|---|
| No new e2e test for the fluid layout (XI) | Owner decision, as in 014 and 016. jsdom can't measure widths; quickstart steps 3–8 check them by hand in the browser | A Playwright viewport-width spec (owner declined new e2e) |

## Project Structure

### Documentation (this feature)

```text
specs/017-fluid-layout/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/ui-contract.md
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
apps/web/src/
├── components/shell/AppShell.tsx               # main#content: drop mx-auto + max-w-[72rem] (R1)
├── routes/_app/inbox.tsx                       # drop max-w-3xl (R2)
├── routes/_app/search.tsx                      # drop mx-auto + max-w-3xl (R2)
├── routes/_app/workspace/$id/my-tasks.tsx      # drop max-w-4xl (R2)
└── routes/_app/workspace/$id_/t/$ref.tsx       # wrapper gains max-w-[72rem] (R4)
apps/web/test/
└── shell, task-full-page, inbox, my-tasks-and-settings, search .test.tsx   # R6
```

**Structure Decision**: existing monorepo; changes are confined to `apps/web`.

## Noted, not in scope

- Search results add their own `p-4` on top of main's padding. Unrelated; left as is.
