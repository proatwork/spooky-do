# Quickstart: validating feature 003

Run from the repository root with pnpm 12. The commands are in [MANUAL.md](../../MANUAL.md).

## Automated gates

```bash
pnpm check && pnpm typecheck && pnpm i18n:check && pnpm openapi:check
pnpm db:migrate:local && pnpm db:types --verify
pnpm test                                  # includes budgets, isolation and hierarchy races
pnpm --filter @ppm/server test:coverage
pnpm test:e2e                              # Chromium, Firefox and WebKit, axe in Chromium and WebKit
```

Expected: everything passes, and every 001 and 002 test still passes.

## Scenarios

| # | Scenario | Steps | Expected | Spec |
|---|---|---|---|---|
| 1 | First project | As a Member, create "Onboarding" with key ONB from the workspace home | The board opens with To Do, In Progress and Done; the project appears in the sidebar and on the home | US1 1, FR-001, FR-003, FR-006 |
| 2 | Key rules | Try keys `o`, `1AB`, `TOOLONG1`, and ONB again | Each is refused with its message; the duplicate names the project using it | US1 5, FR-002 |
| 3 | Track work | Add three tasks, drag one to In Progress, reorder To Do, reload | Same board after reload, numbered ONB-1 to ONB-3 | US1 2–3, FR-007, FR-011 |
| 4 | Keyboard board | Move a card between and within columns with Space and the arrows only | Each step announced; same result as dragging | US1 4, FR-024 |
| 5 | Task detail | Open ONB-1, set description, two assignees, High, a past due date | Saved as edited; card shows avatars, priority and "Overdue" | US2 1–3, US2 6 |
| 6 | Task link | Copy ONB-1's address, open it in a signed-out browser, sign in | Lands on ONB-1 | US2 4, FR-010 |
| 7 | Save fails | Go offline, change the priority | The field goes back and says it couldn't save | US2 5, FR-009 |
| 8 | Five levels | Add a chain of subtasks five deep; try a sixth | Refused with the limit message; the deepest task's breadcrumb links to all four ancestors | US3 1–3, FR-014, FR-016 |
| 9 | Cycle | Move a parent under its own grandchild | Refused with the cycle message | US3 6, FR-015 |
| 10 | Progress and completion | Finish one of three subtasks; drag the parent to Done | "1 of 3 done"; asked first, subtasks unchanged | US3 5, US3 7, FR-017, FR-019 |
| 11 | List tree | Switch to List, collapse and expand, sort by due date, switch back and forth | Tree intact, siblings sorted, collapsed rows remembered in this browser | US3 8, US4 3–4, FR-020, FR-022 |
| 12 | Subtasks on the board | Turn on "Show subtasks on the board" | Subtasks appear as cards with their short path | US3 9, FR-021 |
| 13 | Archive | Archive a parent with two subtasks; restore it from the archive; try restoring a subtask first | Count shown before archiving; whole subtree returns; restoring the subtask alone is refused | US5 1–3, FR-025, FR-026 |
| 14 | Project archive | As a workspace Admin, archive the project; as a Member, look for the option | Admin: count shown, project leaves the list, read-only banner on its tasks. Member: no option | US5 4–5, FR-005 |
| 15 | Viewer | Sign in as a Viewer | Sees everything, no editing controls, the Viewer note; API writes refused | US1 6, FR-028 |
| 16 | Live | Two browsers on one board; move, edit and archive in one | The other updates within 5 seconds; the actor's screen isn't updated twice; an open archived task shows who archived it | US6, FR-032, FR-033 |
| 17 | Big project | Seed 10,000 tasks (e2e helper), open the board and the list, scroll a column to its end | First tasks within 1 second; no freeze | SC-002, FR-023 |
| 18 | Screen reader | VoiceOver or NVDA through the board, a keyboard move and the task detail | Columns and cards announced with counts; moves announced; fields labelled | US1 4, SC-007 |

Scenarios 3–5, 8–10, 13–17 also have automated tests. Record manual results below.

## Results

| # | Date | Result | Notes |
|---|---|---|---|
| 1 | 2026-11-27 | Pass (automated) | `e2e/keyboard.spec.ts` creates a project from the home with the keyboard and lands on its board; `test/projects-home.test.tsx` |
| 2 | 2026-11-27 | Pass (automated) | `server/test/routes/projects.test.ts` refuses `o`, `1AB`, `TOOLONG1`, `on-b` and the duplicate (`PROJECT_KEY_TAKEN` names the project); the dialog shows the messages (`projects-home.test.tsx`) |
| 3 | 2026-11-27 | Pass (automated) | `e2e/board.spec.ts`, Chromium, Firefox and WebKit |
| 4 | 2026-11-27 | Pass (automated) | `e2e/board.spec.ts` and `e2e/keyboard.spec.ts`: pick up, move and drop each announced |
| 5 | 2026-11-27 | Pass (automated) | `e2e/task-detail.spec.ts` |
| 6 | 2026-11-27 | Pass (automated) | `e2e/task-detail.spec.ts`: a signed-out browser is sent to sign in and lands on the task |
| 7 | 2026-11-27 | Pass (automated) | `e2e/task-detail.spec.ts` (offline) and `test/task-detail.test.tsx` (server error) |
| 8 | 2026-11-27 | Pass (automated) | `e2e/subtasks.spec.ts`; `server/test/routes/tasks-hierarchy.test.ts` |
| 9 | 2026-11-27 | Pass (automated) | `tasks-hierarchy.test.ts`, including two concurrent re-parents that would form a cycle |
| 10 | 2026-11-27 | Pass (automated) | `e2e/subtasks.spec.ts`: progress counts all descendants; finishing a parent asks first |
| 11 | 2026-11-27 | Pass (automated) | `test/project-views.test.tsx`. **Gap (FR-018):** the list has no drag-to-re-parent; re-parenting is through "Move to parent…" on the task page (T040) |
| 12 | 2026-11-27 | Pass (automated) | `e2e/subtasks.spec.ts`; `tasks-hierarchy.test.ts` |
| 13 | 2026-11-27 | Pass (automated) | `e2e/archive.spec.ts`; `test/archive.test.tsx`; `server/test/routes/archive.test.ts` |
| 14 | 2026-11-27 | Pass (automated) | `e2e/archive.spec.ts`; `test/archive.test.tsx` (no option for Members) |
| 15 | 2026-11-27 | Pass (automated) | `test/board.test.tsx`, `test/task-detail.test.tsx`; the isolation matrix refuses Viewers on every feature 003 write |
| 16 | 2026-11-27 | Pass (automated) | `e2e/live-board.spec.ts` (two browsers, all three engines); `server/test/live/project-hub.test.ts` (actor's session excluded) |
| 17 | 2026-11-27 | Pass (automated) | `e2e/perf-board.spec.ts`, Chromium, local `wrangler dev`: first tasks in 151 ms (board) and 131 ms (list); each further page under 1 s |
| 18 | 2026-11-27 | **Not run** | Needs a person with VoiceOver or NVDA. axe passes on all new screens in both themes; the keyboard flows are automated |

Visual review (T063), Light and Dark at 1280 px and 375 px, board, list, task page, archive and
home. Fixed: at 375 px the board widened the whole page to 625 px (visually hidden labels in
off-screen columns escaped the column scroller), and a long assignee name was clipped without an
ellipsis.
