# Quickstart: Comments and Activity

How to check feature 004 works. Set up as in 003's [quickstart](../003-projects-tasks/quickstart.md)
(`pnpm dev`, a claimed deployment, a workspace with an Admin, a Member and a Viewer, a project ONB
with a few tasks).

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
| 1 | First comment | As a Member, open ONB-1 and post "Ordered the **laptop**, see [the order](https://example.com)" | Appears at the end at once, formatted, link opens in a new tab; stays after reload | US1 1–2, FR-001 |
| 2 | Edit and delete | Edit it; delete it and confirm | "edited" shows; then "Comment deleted" with the author and time; the text is gone from the timeline, the project activity and the API response | US1 3, FR-003, FR-004 |
| 3 | Admin delete | As the Admin, delete the Member's comment; as another Member, look for Edit or Delete on it | Admin: placeholder. Member: no actions | US1 4, FR-005 |
| 4 | Read-only | As a Viewer, open the task; archive the task and open it as a Member | Thread readable, no composer, the matching notice | US1 5, FR-006 |
| 5 | Limits | Send an empty comment; paste 10,001 characters | Each refused with its message; the text stays | US1 7, FR-002 |
| 6 | Counts | Post three comments, delete one; look at the card and the list row | "2 comments" | US1 6, FR-007 |
| 7 | Timeline | Rename ONB-1, move it to In Progress, set priority High, set and clear a due date, assign and unassign someone, move it under ONB-2 and back, archive and restore ONB-2 with ONB-1 under it | One sentence per change, in order, credited, with old and new values; ONB-1 shows it was archived with ONB-2 | US2 1–6, FR-012–FR-016 |
| 8 | Old history | Open a task changed before this feature | Moves read "moved this to {column}", titles "renamed this to …" | Clarifications |
| 9 | Filter | Choose "Comments only", reload | Only comments; the choice is kept | US2 4, FR-015 |
| 10 | Mentions | Type "@an", pick Ana with the keyboard, post; rename Ana; remove Ana from the workspace | "@Ana …" link to her member row; follows the rename; then "No longer in this workspace" | US3, FR-008–FR-011 |
| 11 | No match | Type "@zzz" and post | Plain text; "No one in this workspace matches "zzz"." while typing | US3 4 |
| 12 | Project activity | Open ONB's Activity view after scenarios 1–10 | Newest first, each linking to its task, excerpts for comments, no deleted comment, no per-subtask archive duplicates | US4, FR-017–FR-019 |
| 13 | Live | Two browsers on ONB-1; comment, edit, delete and rename in one, while typing a comment in the other | The other updates within 5 seconds; its typed text stays | US5, FR-023, FR-024 |
| 14 | Isolation | Call every new endpoint as an outsider and as a Viewer (writes) | `NOT_FOUND` / `FORBIDDEN` | FR-020, SC-005 |
| 15 | Big history | Seed 2,000 events and 500 comments on a task and 200,000 events in a project (e2e helper); open both | Latest entries within 1 second | SC-002 |
| 16 | Screen reader | VoiceOver or NVDA through the timeline, the composer with a mention, and the Activity view | Entries, times, filter and suggestions announced | SC-006 |

Scenarios 1–7 and 9–15 also have automated tests. Record manual results below.

## Results

| # | Date | Result | Notes |
|---|---|---|---|
