# Quickstart: Board and Task UI Refresh

How to check feature 005 works. Set up as in 004's [quickstart](../004-comments-activity/quickstart.md)
(`pnpm dev`, a claimed deployment, a workspace with an Admin, a Member and a Viewer, a project ONB
with tasks in every column, some with subtasks, comments, due dates and assignees). Keep the
owner's Kaneo screenshots at hand for scenario 12.

## Automated gates

```sh
pnpm check && pnpm typecheck && pnpm i18n:check && pnpm openapi:check
pnpm db:types --verify
pnpm test
pnpm --filter @ppm/server test:coverage
pnpm test:e2e            # needs the sandbox off; three browsers
```

## Scenarios

| # | Scenario | Steps | Expected | Spec |
|---|---|---|---|---|
| 1 | Open in place | Click an ONB card | Drawer from the right, board dimmed behind it, address has `?task=ONB-n`, title shown at once | US1 1, FR-001, SC-004 |
| 2 | Chips | In the drawer, change status, priority, assignee and due date; go offline and change one more | Each saves at once and the card behind follows; the offline change goes back with 003's message | US1 2, FR-003 |
| 3 | Close and Back | Close with Escape, then reopen and close with Back, then with a click outside | Drawer closes each time; focus back on the card; Back never leaves the board | US1 3, FR-006 |
| 4 | Links | Open an old `/workspace/{id}/t/ONB-1` link and a copied `?task=` link, signed out then in | The old link opens the full page; the `?task=` link the board with the drawer, for each person | US1 4, FR-004, FR-005, SC-003 |
| 5 | Path | Open a subtask's card; check "↗ Subtask of"; click its parent in the path; press Back | The parent's full page opens; Back returns to the board with the subtask's drawer | US1 5, Edge Cases |
| 5a | Full page | In a drawer press "Open full page"; then narrow the window to 375 px | Breadcrumb "ONB / ONB-n", main column and Properties panel on the right; at 375 px the panel sits above the description | US1 8, FR-007a |
| 5b | Subtasks | In a drawer, press "+" under Subtasks, add two subtasks, press Escape; tick one, untick it; tick a subtask that has open subtasks of its own | Both appear at once and "{done}/{total}" follows; the field stays open until Escape; ticking moves to Done and back to To do; the third asks first | US1 9–10, FR-007b, FR-007c |
| 6 | Other views | Open a task from the list view and from Activity | The same drawer over that view | US1 6 |
| 7 | Read-only | Open a task as a Viewer, an archived task, a task in an archived project | Everything shown, nothing editable, 003/004 notices | US1 7 |
| 8 | New task | Press "+" on In Progress; type a title, set priority, assignee, due date and a description; Ctrl/Cmd+Enter | Task at the top of In Progress with every value; one "created this task" entry in its timeline | US2 1–2, FR-010, FR-016 |
| 9 | Create more | Tick "Create more", create three tasks | Dialog stays open; title and description clear, chips stay; three tasks at the top | US2 3, FR-011, SC-002 |
| 10 | Dialog limits | Create with no title; type and press Escape | "Give the task a title."; discard confirmation | US2 4–5 |
| 11 | Board at a glance | Create a new project with a three-level task; look at every column and card, in both themes and at 375 px; tab onto a deep subtask's card | Subtasks are cards by default; subtask cards show "↗ {parent}" or "{top} › … › {parent}", the full chain on hover and focus; headers with icon, name and the right count; chips and avatar or "?"; columns scroll sideways | US3, FR-015, FR-016a |
| 12 | Kaneo review | Compare board, dialog, drawer and sidebar with the owner's screenshots | Same layout and controls in the same places | SC-007 |
| 13 | Sidebar | Collapse both groups, reload; open another project from a drawer | Groups stay collapsed; one click to the other project | US4, FR-017 |
| 14 | No outside requests | Load every screen with the browser's network panel open | Every request goes to the deployment; icons and font come from it | FR-019, SC-006 |
| 15 | Keyboard and screen reader | Do scenarios 1, 3, 8 and 9 by keyboard; then with VoiceOver or NVDA | All done by keyboard; drawer, dialog, chips and counts announced | SC-005 |

Scenarios 1–11 (with 5a and 5b), 13 and 14 also have automated tests. Scenario 12 is the owner's review; 15's
screen-reader half is manual.

## Results

| # | Date | Result | Notes |
|---|---|---|---|
| 1–7, 5a | 2026-11-28 | Pass | e2e `task-drawer.spec.ts`, `task-detail.spec.ts`; Chromium, Firefox, WebKit |
| 5b | 2026-11-28 | Pass | e2e `subtasks.spec.ts` (drawer section); three browsers |
| 8–10 | 2026-11-28 | Pass | e2e `new-task.spec.ts`; three browsers |
| 11 | 2026-11-28 | Pass | e2e `board.spec.ts` (new project, 4-level chain, counts, 375 px); three browsers |
| 12 | 2026-11-28 | Open | Owner's review against the Kaneo screenshots; screenshots of board, drawer, full page and dialog in both themes at 1280 and 375 px taken for it |
| 13 | 2026-11-28 | Pass | e2e `shell.spec.ts`; the "one click to another project" is from the task's full page, since the drawer is modal (see note) |
| 14 | 2026-11-28 | Pass | e2e `same-origin.spec.ts` (requests and WebSockets); Geist served by the deployment |
| 15 | 2026-11-28 | Keyboard pass; screen reader open | e2e `keyboard.spec.ts`, axe in `a11y.spec.ts` (light, dark, drawer, menus, 375 px, dialog); VoiceOver/NVDA half needs a person |

**Note on 13:** the spec's "from a task drawer, reach another project in one click" can't hold with
the modal drawer the owner chose (clarification 2): a click outside the drawer closes it first. The
full page, where the sidebar is live, gives the one-click path.

**Timings (Chromium, local `wrangler dev`):** drawer title 9 ms from a card and 118 ms from a link
(SC-004); a created card on screen in 16 ms and saved in 57 ms; SC-001 flow 1.0 s; SC-002 flow
0.4 s; the 10,000-task board's first tasks in 154 ms, with column counts.
