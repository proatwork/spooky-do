# Feature Specification: Search Tasks

**Feature Branch**: `010-search`

**Created**: 2026-11-30

**Status**: Draft

**Input**: User description: "Search (roadmap row 010, constitution XV): a filter box on every project view that narrows tasks as you type, global search with `mod+K` or `/`, the query syntax (`assignee:`, `status:`, `is:`, `priority:`, `label:`, `due:`, `created:`, `parent:`, negation with `-`) with every filter also available as a chip, `PROJ-42` jumping straight to the task, comments behind a toggle, ranked and highlighted results with ancestor chains, the search in the URL, the same language in the API. SQLite FTS5 with prefix matching and BM25, the index updated in the same write, no LIKE, 200 ms at 10,000 tasks per project. Builds on 003–006 and 009 labels."

## Clarifications

### Decisions made by the owner

- **Scope and order** (2026-11-29): 010 follows 009, so `label:` works from the start.
- **Built autonomously** (2026-11-29): Claude decides product questions and records them here.
- **No E2E for now** (2026-11-30): verification is by unit and integration tests only.

### Decisions made while specifying (2026-11-30)

- **Global search covers the workspaces you belong to.** The palette searches all of them at
  once, with results grouped by workspace. A deployment admin who isn't a member of a workspace
  can search it from inside that workspace (its search page and project filters), as they can
  already open it.
- **Project views are the board and the list.** Backlog and calendar views don't exist yet; when
  they come, they reuse the same filter.
- **The board filter narrows each column** to matching tasks, with the count of matches per
  column. Dragging still works on what's shown.
- **The list filter shows matches with their ancestors dimmed.** Instead of the collapsible tree,
  the list shows each matching task under its ancestor chain. Ancestors that don't match are shown
  dimmed and marked as context, so the tree's shape stays readable.
- **Free text matches words by prefix** in the task's title and description ("onb" finds
  "Onboarding"), all words required, ranked by relevance. Comments are searched only when
  "Include comments" is on; a comment match shows the comment's excerpt and opens the comment.
- **Filter values:**
  - `assignee:` takes `me`, `none`, or a member's name or email (any part of a word, ignoring
    case);
  - `status:` takes a column name;
  - `is:` takes `open`, `done`, `backlog`, `todo`, `in_progress` (or `in-progress`), `cancelled`
    or `archived`. `open` means not done or cancelled;
  - `priority:` takes `none`, `low`, `medium`, `high` or `urgent`, and `priority:>medium` style
    comparisons;
  - `label:` takes a label name (ignoring case and spacing, as 009 compares them);
  - `due:` and `created:` take a date (`2026-12-01`), a comparison (`<2026-12-01`, `>=…`), a
    range (`2026-12-01..2026-12-31`), or a relative word: `today`, `tomorrow`, `yesterday`,
    `this-week`, `next-week`, `last-week`, `overdue` (due only), `none` (due only), or `-7d`/`+7d`
    for the last or next days;
  - `parent:` takes a task reference and matches its whole subtree, not the task itself.
- **Several values of one filter mean "any of"** (`label:bug label:ui` matches either); different
  filters must all hold. A leading `-` negates a filter. Quotes allow spaces:
  `status:"In review"`.
- **Archived tasks are left out** unless the query says `is:archived`.
- **A query that is only a task reference** (`ENG-42`, any letter case) opens that task directly
  if the person can see it, instead of listing results.
- **Unknown filters and values are explained, not ignored.** The search still runs with what it
  understood, and says which part it didn't (for example, "No label called vendor in this
  workspace").
- **Dates use the person's time zone** (the profile time zone from 007, else the browser's).
- **Results come 25 at a time**, with "Show more".

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Find any task from anywhere (Priority: P1)

Ana remembers a task about "laptop setup" but not where it is. She presses `mod+K`, types
"laptop", and picks the task from the results, which show its project, its ancestors and the
matched words highlighted.

**Why this priority**: the core of search. Finding work fast is the point (XV).

**Independent Test**: create tasks in two projects and two workspaces, open the palette from any
page, search by words and by number, and open a result.

**Acceptance Scenarios**:

1. **Given** any signed-in page, **When** Ana presses `mod+K` or `/` (outside a text field),
   **Then** a search dialog opens with the cursor in the search box.
2. **Given** she types "lapt", **Then** within moments the dialog lists tasks whose title or
   description has a word starting with "lapt", best matches first, each with its reference,
   title, project, workspace, ancestor chain and the matching words highlighted.
3. **Given** results, **When** she moves with the arrow keys and presses Enter, **Then** the task
   opens. `Escape` closes the dialog.
4. **Given** she types "ONB-42" and that task exists in a workspace she belongs to, **Then**
   pressing Enter opens it directly.
5. **Given** a task in a workspace she doesn't belong to, **Then** it never appears, even by
   number.
6. **Given** nothing matches, **Then** the dialog says so and suggests checking the spelling or
   turning on comments.
7. **Given** "Include comments" is on, **When** a comment contains the words, **Then** the task is
   listed with the comment's excerpt, and opening it highlights that comment.
8. **Given** the dialog, **When** she chooses "See all results", **Then** the search page opens
   with the query in its address.

---

### User Story 2 - Narrow a project as I type (Priority: P1)

Bo is on the Onboarding board with 300 tasks. He types "laptop" in the filter box and the board
shows only the matching cards, column by column. On the list view the same filter shows the
matches inside their dimmed parents.

**Why this priority**: the everyday use of search, where people already are.

**Independent Test**: on a project with many tasks, type in the filter box on the board and the
list; check what's shown, the counts, the address, and clearing.

**Acceptance Scenarios**:

1. **Given** the board, **When** Bo types in "Filter tasks", **Then** each column shows only
   matching tasks with its match count, updating as he types.
2. **Given** a filter, **Then** the address holds it, so reloading or sharing the link shows the
   same filtered board; the board and list keep the filter when switching between them.
3. **Given** the list view and a filter, **Then** matching tasks appear under their ancestors,
   which are dimmed and labelled as not matching.
4. **Given** a filter, **When** Bo clears it (the clear button or `Escape`), **Then** the full
   board returns.
5. **Given** a filter that matches nothing, **Then** the view says "No tasks match this filter"
   with a button to clear it.
6. **Given** a filtered board, **When** Bo drags a card to another column, **Then** the move works
   as usual, and the card stays visible only if it still matches.

---

### User Story 3 - Filter by who, what state, which label and when (Priority: P1)

Raj types `assignee:me is:open label:bug due:this-week` to see his open bugs due this week. Bo,
who doesn't know the syntax, gets the same with the filter chips.

**Why this priority**: free text alone doesn't answer "what's on my plate"; filters are what
make search a working tool.

**Independent Test**: build queries with each filter, negations, multiple values and dates,
typed and through chips, and compare the results with the tasks' properties.

**Acceptance Scenarios**:

1. **Given** the filter box or search, **When** Raj types filters, **Then** results match all of
   them; several values of one filter match any of them; `-` excludes.
2. **Given** the chips (Assignee, Status, Priority, Label, Due), **When** Bo chooses values,
   **Then** the matching filters appear in the query text, and editing the text updates the chips.
3. **Given** `status:"In review"`, **Then** tasks in a column named "In review" match, in any
   project of the scope.
4. **Given** `parent:ONB-12`, **Then** every task under ONB-12, at any depth, matches.
5. **Given** `due:overdue`, **Then** open tasks whose due date is before today, in Raj's time
   zone, match.
6. **Given** a filter it doesn't understand (`labl:bug` or `label:vendor` when no such label
   exists), **Then** the results say so beside the query, and the rest of the query still applies.
7. **Given** `is:archived`, **Then** archived tasks are included, marked as archived.

---

### User Story 4 - The search page and the API (Priority: P2)

Mira opens the search page from a shared link and sees the same results the sender saw (if she
may). An integration does the same search through the API.

**Why this priority**: sharing and parity (XV). The palette and filters work without it.

**Independent Test**: open a search link, page through results, and call the API with the same
query.

**Acceptance Scenarios**:

1. **Given** a search link `/search?q=…`, **When** Mira opens it, **Then** she sees the query, its
   chips and the results she may see, 25 at a time with "Show more".
2. **Given** the search page, **Then** she can limit it to one workspace and turn comments on.
3. **Given** the API, **When** an integration searches with the same query, **Then** it gets the
   same results, in the same order, with the same explanations of unknown parts.
4. **Given** a project, **Then** the API offers the same filter on its board and list pages.

---

### Edge Cases

- **Punctuation and symbols** in free text are treated as word breaks; they never cause an error
  (FTS5 syntax is never exposed).
- **Very short words**: a single character still matches by prefix but ranks low; the search
  waits until something is typed.
- **Diacritics**: "cafe" finds "café".
- **A task's title or description changes**: search reflects it at once, in the same save.
- **A deleted comment** is no longer found; an edited one is found by its new text.
- **A task moved to another project or parent** is found where it is now.
- **Removed from a workspace**: its tasks disappear from that person's results at once.
- **Labels or columns renamed**: filters by the old name no longer match, as names are looked up
  when the search runs.
- **A long query** (over 500 characters) is refused with a message.
- **Twenty words or more**: only the first 20 count, and the search says so.
- **The task-number jump** respects access: a reference to a task you can't see searches as text.
- **Typing fast**: earlier searches are cancelled, and the shown results always belong to the
  latest query.

## Requirements *(mandatory)*

### Functional Requirements

**Where search lives**

- **FR-001**: Every signed-in page MUST open global search with `mod+K`, and with `/` when no text
  field has focus.
- **FR-002**: The board and list of every project MUST have a filter box that narrows the shown
  tasks as the person types, using the same query language.
- **FR-003**: Global search MUST cover the workspaces the person belongs to; a workspace's search
  page and project filters MUST also work for deployment admins in that workspace.
- **FR-004**: The query MUST live in the address of the search page and the project views, so a
  link reproduces it.

**What and how it searches**

- **FR-005**: Free text MUST match words by prefix in task titles and descriptions, all words
  required, ignoring case and diacritics, ranked by relevance.
- **FR-006**: With "Include comments" on, free text MUST also match live comments, listing the task
  with the matching comment's excerpt.
- **FR-007**: A query that is only a task reference MUST open that task when the person can see it.
- **FR-008**: The filters `assignee:`, `status:`, `is:`, `priority:`, `label:`, `due:`,
  `created:` and `parent:` MUST work as described in Clarifications, with `-` negation, quoted
  values and "any of" for repeated values.
- **FR-009**: Every filter except `parent:` and `created:` MUST also be available as a chip; chips
  and text MUST stay in step.
- **FR-010**: Unknown filters or values MUST be explained beside the results, and the rest of the
  query MUST still apply.
- **FR-011**: Archived tasks MUST be left out unless the query says `is:archived`.
- **FR-012**: Relative dates MUST use the person's time zone.

**Results**

- **FR-013**: Results MUST show each task's reference, title, project, workspace (in global
  search), status, ancestor chain and the matched words highlighted.
- **FR-014**: Results MUST never include a task, comment, label or member from a workspace the
  person can't see.
- **FR-015**: Results MUST come in pages of 25, best first; with filters only (no free text),
  newest updated first.
- **FR-016**: The list view's filtered mode MUST show non-matching ancestors of matches, dimmed and
  marked.

**Index and API**

- **FR-017**: The search index MUST be updated in the same write as the change it reflects, for
  tasks and comments.
- **FR-018**: Search MUST NOT scan text with `LIKE`.
- **FR-019**: The same query language MUST work through the API: a search endpoint and a filter on
  board column pages and list pages (constitution XV parity; MCP comes with 013).

### Key Entities

- **Search query**: what the person typed: free-text words, filters (each possibly negated) and an
  optional task reference; plus the "Include comments" toggle and the scope (all workspaces or
  one).
- **Search index** of tasks (title, description) and of comments (body), kept in step with them.
- **Search result**: a task with its place (workspace, project, ancestors), status, highlights and,
  for comment matches, the comment excerpt.
- **Query explanation**: the parts of a query that weren't understood, with why.

## Performance and Query Budget *(constitution Principle X)*

Defined size: as in 003, 004 and 009 (10,000 tasks per project, 100 projects per workspace, 200
labels per workspace), plus 50,000 comments in a project.

- A search over a 10,000-task project MUST return within 200 ms (XV), measured by a bench test.
- Global search over a person's workspaces MUST return its first page within 300 ms at the defined
  size.
- A save MUST NOT become slower than 003's budgets because of indexing.
- Database queries per request (session lookup included):

| Request | Budget |
|---|---|
| Search (global or one workspace) | 4 |
| Board column page with a filter | 4 (003: 3) |
| List page with a filter (matches and their ancestors) | 4 |
| Task-reference jump (inside search) | 4 |

The session and access checks take 2 of each budget (feature 001).

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| Palette | Everyone | Dialog | Placeholder "Search tasks"; hint "Type words, a task number like ENG-42, or filters like assignee:me." |
| Include comments | Everyone | Toggle | "Include comments" |
| No results | Everyone | Dialog, page | "Nothing matches. Check the spelling, remove a filter, or include comments." |
| Searching | Everyone | Status | "Searching…" |
| See all | Everyone | Palette link | "See all results" |
| Comment match | Everyone | Result | "In a comment: {excerpt}" |
| Not matching ancestor | Everyone | List view | Dimmed, with "Doesn't match" for screen readers |
| Filter box | Members, Viewers | Project views | Placeholder "Filter tasks"; clear button "Clear filter" |
| No filtered tasks | Everyone | Project views | "No tasks match this filter." with "Clear filter" |
| Match count | Everyone | Column header | "{count} matching" |
| Unknown filter | Everyone | Beside results | "There's no filter called {name}. Try assignee:, status:, is:, priority:, label:, due:, created: or parent:." |
| Unknown value | Everyone | Beside results | "No label called {value}." / "No one called {value}." / "No column called {value}." / "{value} isn't a priority." / "{value} isn't a date we understand." / "{value} isn't a state. Try open, done or archived." / "No task {value}." |
| Too many words | Everyone | Beside results | "Only the first 20 words are searched." |
| Too many filters | Everyone | Beside results | "Only the first 20 filters are used." |
| Query too long | Everyone | Inline | "A search can be up to 500 characters." |
| Chips | Everyone | Chips | "Assignee", "Status", "Priority", "Label", "Due"; "Any" for none chosen |
| Archived result | Everyone | Result | "Archived" |
| Show more | Everyone | Results | "Show more" |
| Search page | Everyone | Page | Heading "Search"; scope select "All my workspaces" / workspace names |

All other wording follows `GLOSSARY.md`. New terms: Search, Filter, Query.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A person opens any task they can see in under 5 seconds from any page, by words or
  number, keyboard only.
- **SC-002**: Search over a 10,000-task project returns in under 200 ms, and global search in
  under 300 ms (bench tests).
- **SC-003**: No search result, highlight, suggestion or explanation reveals anything from a
  workspace the person can't see (automated tests on every search endpoint).
- **SC-004**: After any save to a task or comment, the next search reflects it (tests for every
  write path).
- **SC-005**: Every filter, typed or by chip, returns exactly the tasks whose properties match
  (property-based checks over generated tasks and queries).
- **SC-006**: The palette, chips and filtered views are usable by keyboard alone and announce
  result counts to screen readers.

## Assumptions

- **Builds on** 003 (tasks, columns, hierarchy), 004 (comments), 006 (My tasks stays as it is),
  007 (profile time zone) and 009 (labels, column names).
- **English stemming isn't used**: prefix matching only, so "running" doesn't find "ran". Fine for
  a work tool and language-neutral.
- **Saved searches are out of scope** for v1 (XV).
- **MCP `search_tasks`** comes with 013 and uses the same parser.
- **Backlog and calendar views** don't exist yet.
- **Search across a deployment** for deployment admins (all workspaces at once) is out of scope;
  they search a workspace from inside it.
