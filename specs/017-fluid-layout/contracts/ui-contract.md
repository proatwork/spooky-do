# UI Contract: Width Rules

These rules apply to every page rendered inside `AppShell` (the pages with the sidebar).

| Element | Rule | Spec |
|---|---|---|
| `main#content` | Fills the grid track to the right of the sidebar. No max width. Padding unchanged: 1rem × 1.5rem on phones, 2rem × 2rem from `md` | FR-001–FR-003 |
| Inbox, My tasks, Search results | Page wrapper has no max width; fills `main` | FR-004 |
| Board | Columns are 18rem; from 1920 px (`3xl`, 120rem) up they are 22rem. The board scrolls sideways | SC-002, FR-008 |
| Full task page (`/workspace/$id/t/$ref`) | Outer wrapper max width 72rem (today's width), start-aligned | FR-005a |
| Task drawer | Unchanged | FR-006 |
| Form controls, settings forms | Keep their current `max-w-*` | FR-005 |
| Paragraphs (descriptions, intros, empty states) | Keep their `ch`-based max width | FR-005 |
| Sign-in pages, public shared view, dialogs, search palette | Unchanged | FR-006 |
| Phone layout (below `md`) | Unchanged; no horizontal page scroll at any width | FR-007 |

New pages inside the shell must not add a page-level max width unless they read like a document
(as the full task page does). Readability caps go on the text or form, not on the page.
