# Research: Fluid Layout

No open unknowns in Technical Context. These items record the decisions.

## R1. Where the width cap lives

- **Decision**: Remove `mx-auto` and `max-w-[72rem]` from `main#content` in
  `apps/web/src/components/shell/AppShell.tsx`. Keep `w-full min-w-0`, the padding
  (`px-4 py-6 md:px-8 md:py-8`) and `outline-none`.
- **Rationale**: The shell grid is already `15rem minmax(0,1fr)`. The 72rem cap on `main` is the
  only thing that stops the column at 1152 px. Removing it meets FR-001 to FR-003 in one place.
- **Alternatives considered**: A larger cap (e.g. 120rem). Rejected: the spec says no maximum
  (FR-002).

## R2. Page-level caps on list pages

- **Decision**: Remove only the `max-w-*` (and `mx-auto` on Search) from the page wrappers:
  - `routes/_app/inbox.tsx` (`max-w-3xl`)
  - `routes/_app/workspace/$id/my-tasks.tsx` (`max-w-4xl`)
  - `routes/_app/search.tsx` (`mx-auto … max-w-3xl`)
- **Rationale**: FR-004. These are the only page-level caps inside the shell (grep of `max-w-`).
- **Not changed**: Search's own `p-4`, which adds to main's padding. Unrelated to width; noted,
  not fixed.

## R3. Caps that stay (FR-005)

- **Decision**: Keep every inner cap: `max-w-md`/`max-w-lg`/`max-w-xs` on forms and settings
  blocks, `max-w-[70ch]`/`[60ch]`/`[50ch]` on prose, `max-w-xl` on the notification settings table,
  `max-w-56` on follow status, dialog and palette widths, the drawer's `w-72`.
- **Rationale**: They exist for readability and control size, not because of the shell.

## R4. Full task page

- **Audit**: Pages with no width of their own relied on the shell cap. Checked: Home
  (`_app/index.tsx`), the workspace pages, the board, the list view, settings pages (use
  `SettingsSection`, a `16rem 1fr` grid with capped forms inside) and the full task page.
  Only the full task page degrades: `TaskDetail`'s grid is `minmax(0,1fr) 18rem` and the
  Markdown body (`inline-markdown.tsx`) has no max width, so at 2560 px the description and
  comments would run about 1,900 px wide with the properties far to the right.
- **Decision**: The full task page route (`routes/_app/workspace/$id_/t/$ref.tsx`) puts
  `max-w-[72rem]` on its outer wrapper, start-aligned (no `mx-auto`). The breadcrumb row,
  `TaskDetail` and properties keep today's proportions. The drawer (`TaskDrawer`) is unchanged.
  The value is a named constant, not a repeated literal, if it is used in more than one place.
- **Rationale**: The page reads like a document. Keeping today's width is the smallest change that
  keeps lines readable (spec FR-005a). Owner confirmed 2026-12-04.
- **Alternatives considered**:
  - (a) Fully fluid task page. Literally what was asked; long lines. Owner can pick this.
  - (b) Cap only the text inside the body column. Leaves a wide gap between text and the
    properties column, because the grid column still stretches. Rejected.

## R5. Board

- **Decision**: No change. Columns are `w-72 shrink-0` in a horizontal scroller
  (`Board.tsx:320`), so a wider main column shows more columns automatically.
- **Numbers**: before, about 1088 px of content width → 3 full columns (300 px each with gap);
  at 2560 px after, about 2256 px → 7 full columns. Meets SC-002.

## R5a. Wider board columns from 1920 px (FR-008)

- **Decision**: Add a `3xl` breakpoint at 120rem (1920 px) in `apps/web/src/styles.css`
  (`--breakpoint-3xl`), and give board columns `3xl:w-88` (22rem, 352 px) in `Board.tsx`.
- **Rationale**: Tailwind's largest default breakpoint is `2xl` (1536 px). 22rem keeps about
  6 columns visible at 2560 px (2256 / 364) and about 4 at 1920 px.
- **Alternatives considered**: 20rem (barely noticeable); 24rem (only about 5 columns at 2560 px).

## R6. Tests

- **Decision**: Add one jsdom regression test in `apps/web/test/shell.test.tsx`: `main#content`
  has no `max-w-` class. Add one test that the full task page wrapper keeps its cap, in the
  existing task-page test file if one renders the route, otherwise in `shell.test.tsx` scope only.
  Widths, scroll and column counts can't be measured in jsdom; they are checked by hand in the
  browser (quickstart.md).
- No existing test asserts the old classes (grep of `apps/web/test` for `max-w-` and `72rem`).
- No new e2e (owner decision; see plan Complexity Tracking).
