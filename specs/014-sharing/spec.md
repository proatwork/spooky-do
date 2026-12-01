# Feature Specification: Sharing

**Feature Branch**: `014-sharing`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Sharing (roadmap row 014, constitution XIII 'Reaching people outside the app'): every task and comment has a stable link that survives the login redirect; public sharing is off by default and an admin can enable it per project; tasks offer 'Copy as Markdown' and 'Copy branch name'. Slack and Teams link previews are out of this run (012 was webhooks only)."

## Clarifications

### Decisions made by the owner

- **Built autonomously** (2026-11-29): Claude decides product questions and records them here.
- **Slack and Microsoft Teams** aren't part of this run (2026-11-29), so chat link previews wait.
- **No E2E for now** (2026-11-30): verification is by unit and integration tests only.

### Decisions made while specifying (2026-12-01)

- **Task links already survive sign-in** (feature 001's `next`, feature 005 FR-004). This
  feature adds what's missing around them:
  - "Copy link" on every task;
  - "Copy link" on every comment. A comment's link is the task's link with the comment
    highlighted, in the same form a notification uses (feature 006): `?highlight=<entry>` and
    `&through=<sequence>`. No new address format.
- **"Copy as Markdown"** copies the task as a short Markdown block:
  - the line `[ONB-12 Fix login](<task link>)`;
  - one line of properties: status, priority, due date, labels and assignees, leaving out what
    is empty;
  - the subtask progress ("Subtasks: 2 of 5 done"), when there are subtasks;
  - then the description.

  The property names follow the person's language. The subtasks themselves aren't listed,
  so copying never waits for another request.
- **"Copy branch name"** copies `onb-12-fix-login`: the task number in lower case, then the title
  as a slug.
  - Letters with accents lose them ("Café" → `cafe`).
  - Anything that isn't a-z or 0-9 becomes one hyphen. There are no leading, trailing or double
    hyphens.
  - The whole name is at most 60 characters, cut at a hyphen.
  - A title with nothing usable left (only emoji or another script) gives just `onb-12`.
- **Copy actions are for everyone who can see the task**, Viewers included. They sit in the task's
  "Task actions" menu, in the drawer and on the full page. A short status line confirms the copy.
  When the browser blocks the clipboard, the status says so.
- **Public link per project.** A workspace Admin can turn on a public link for a project in
  Project settings. Anyone with the link can see the project's tasks without signing in,
  read-only. It is off for every project until an Admin turns it on (constitution XIII).
  - Deployment admins are Admins in every workspace, so they can too.
  - There is no deployment-wide switch in this feature. An admin can turn each link off at once.
- **What the public page shows**, and nothing more (an allowlist):
  - the project's name, key and description;
  - its columns, as status groups;
  - the project's live, top-level tasks in each group, in board order, 50 at a time with "Show
    more";
  - for each task: number, title, status, priority, due date, labels (name and colour) and subtask
    progress;
  - a task's own public page, which adds the description and its live subtasks (first 50, then
    "and {count} more").
- **What it never shows:**
  - people: no assignees, creators, names, emails or pictures;
  - comments and activity;
  - archived tasks;
  - other projects.

  A mention in a description shows as `@…`, so no name or ID leaks. Task references to other
  projects stay plain text, because the public page resolves nothing.
- **The link is a long random secret**: 32 random bytes in the address, `/share/<token>`. It
  looks like `https://pm.acme.com/share/kq3…`.
  - The server keeps only a hash of it for lookups, plus an encrypted copy, so Admins and members
    can copy it again. A copied database doesn't contain working links.
  - "Create a new link" replaces it. The old link stops working at once.
- **The link stops working** when an Admin turns it off or replaces it, or when the project or
  workspace is archived. Restoring the project brings the same link back while it's still on.
  A link that doesn't work shows one neutral page: "This link doesn't work. It may have been
  turned off or replaced. Ask the person who shared it for a new one." It never says which.
- **Everyone in the workspace can see that a project is public.**
  - The project's header shows a "Public" badge.
  - Project settings show the link, with "Copy link", to every member, Viewers included. Only
    Admins can turn it on or off or replace it.
  - This tells people that what they write in task titles and descriptions is visible outside.
- **Public pages aren't indexed or cached**, and they don't leak the address:
  - `noindex`;
  - no caching;
  - `Referrer-Policy: no-referrer`, so a link clicked in a description doesn't send the secret
    address on.
- **Public requests are rate limited per IP address** (constitution VII), with a separate limit
  from sign-in.
- **Audit log.** Turning the link on, off and replacing it are recorded in the workspace's audit
  log with who did it.
- **No live updates on the public page.** It shows the state when it was loaded. Reloading shows
  the latest.

### Decisions made while building (2026-12-01)

- **"Copy as Markdown" waits for the whole task.** In the drawer, the board's card shows first
  and has no description, so the item stays disabled until the task and the workspace's label
  names have loaded. "Copy link" and "Copy branch name" work at once.
- **Status in the Markdown** comes from the project's live columns. A task still in a column
  being emptied (009) is copied without a status.
- **The copy status line** is one always-present polite live region per menu, so screen readers
  announce each change.
- **The public project lists only statuses that have tasks**, each loading on its own, with an
  error and "Try again" in place when "Show more" fails.
- **Project descriptions** get the same mention redaction as task text.
- **A cursor the public API didn't make** starts the status from its first page instead of
  failing.
- **Someone outside the workspace** asking for a project's link gets `NOT_FOUND`, like every
  workspace route, not `FORBIDDEN`.
- **The public headers and rate limit run before the CSRF check**, so even a refused cross-site
  request to `/api/share/` carries `no-store`, `noindex` and `no-referrer`. The routes are GET
  only, so the check itself never refuses a real visitor.
- **"Copy as Markdown" without label names**: if the workspace's labels can't load, it copies
  without them rather than staying disabled.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Copy a task out of the app (Priority: P1)

Bo, a developer, opens ONB-12 "Fix login". From "Task actions" he chooses "Copy branch name" and
pastes `onb-12-fix-login` into `git switch -c`. Later he chooses "Copy as Markdown" and pastes the
task into a pull request description, with a link back.

**Why this priority**: it's the most frequent way work leaves the app, and it needs no setup.

**Independent Test**: open a task in the drawer and on the full page. Use each of the three copy
actions and compare the clipboard with the expected text.

**Acceptance Scenarios**:

1. **Given** a task, **When** anyone who can see it opens "Task actions", **Then** they see "Copy
   link", "Copy as Markdown" and "Copy branch name", Viewers included.
2. **Given** "Copy link", **Then** the clipboard holds the task's full-page link, and "Link copied"
   is announced.
3. **Given** "Copy as Markdown" on a task with a status, priority, due date, labels, assignees,
   subtasks and a description, **Then** the clipboard holds the link line, the properties line,
   the subtask progress and the description, and "Markdown copied" is announced. Empty properties
   are left out.
4. **Given** "Copy branch name" on ONB-12 "Fix login: Café menu (iOS)!", **Then** the clipboard
   holds `onb-12-fix-login-cafe-menu-ios`, and "Branch name copied" is announced.
5. **Given** the browser refuses clipboard access, **Then** "Couldn't copy. Your browser blocked
   the clipboard." is shown and nothing else changes.

---

### User Story 2 - Link to a comment (Priority: P2)

Ana wants to point Raj at one comment in a long thread. From the comment's menu she chooses "Copy
link". Raj opens it, signs in, and lands on the task with that comment highlighted.

**Why this priority**: task links exist already. Comment links make the constitution's "every
comment has a stable link" true.

**Independent Test**: copy a comment's link, open it signed out, sign in, and check that the task
page opens with the comment highlighted and on screen.

**Acceptance Scenarios**:

1. **Given** a comment, **When** anyone who can see the task opens the comment's menu, **Then** it
   offers "Copy link". This includes Viewers and people who can't edit the comment.
2. **Given** the copied link, **When** someone signed out opens it, **Then** after signing in they
   land on the task's full page with the comment highlighted, as from a notification.
3. **Given** a deleted comment, **Then** its link still opens the task and highlights the "Comment
   deleted" entry.

---

### User Story 3 - Share a project publicly (Priority: P1) 🎯 MVP

Raj, a workspace Admin, wants a client to follow the Website project without an account. In
Project settings → Public link he chooses "Turn on public link", confirms, and copies the link. The
client opens it and sees the project's tasks by status, opens a task, and reads its description.
Nobody's name appears. When the engagement ends, Raj turns the link off and the client's page
stops working.

**Why this priority**: it's the constitution's sharing rule and the bulk of the work.

**Independent Test**: as an Admin, turn the link on through the API. Read the public project and a
public task without a session, and check that only allowlisted fields come back. Turn it off and
check that the same reads fail. Repeat as a Member and check that the change is refused.

**Acceptance Scenarios**:

1. **Given** a project, **Then** its public link is off, and Project settings say "Public link is
   off. Turn it on to let anyone with the link see this project's tasks, without signing in."
2. **Given** an Admin chooses "Turn on public link", **Then** a confirmation says "Anyone with the
   link will see this project's tasks, their descriptions and labels, without signing in. People's
   names and comments stay private." After confirming, the link and "Copy link" are shown.
3. **Given** the link is on, **Then** the project header shows "Public" to every member, and
   Project settings show the link to every member, Viewers included.
4. **Given** someone without an account opens the link, **Then** they see the project's name and
   description, then each status with its top-level tasks in board order. Each task shows its
   number, title, priority, due date, labels and subtask progress, with "Show more" after 50 in
   a status.
5. **Given** they open a task, **Then** they see its title, number, status, priority, due date,
   labels, description and its subtasks. They never see assignees, comments, activity or anyone's
   name. A mention shows as `@…`.
6. **Given** an Admin chooses "Turn off public link", **Then** the next request to the link shows
   "This link doesn't work. It may have been turned off or replaced. Ask the person who shared it
   for a new one."
7. **Given** an Admin chooses "Create a new link" and confirms "The current link stops working at
   once. Anyone who should still see the project needs the new one.", **Then** the old link
   stops working and the new one works.
8. **Given** the project or the workspace is archived, **Then** the link stops working. **Given**
   the project is restored, **Then** the same link works again.
9. **Given** a Member or Viewer, **Then** they can copy the link but can't turn it on, turn it off
   or replace it. The API refuses them with `FORBIDDEN`.
10. **Given** an archived task, or a task in another project, **When** its number is put after the
    public link, **Then** the page says the task wasn't found.

---

### Edge Cases

- **A task moved to the archive** disappears from the public page on the next load. Its subtasks
  go with it.
- **A project with no tasks** shows "No tasks yet." on the public page.
- **A description link** opens in a new tab with no referrer, so the public address isn't passed
  on.
- **A guessed or truncated token** gets the same page as a turned-off link, with the same timing
  class (one indexed lookup).
- **Turning the link on twice**, from two tabs, keeps one link. The second answer returns the same
  link.
- **A workspace or project renamed** shows the new name on the next public load.
- **Rate limit reached**: the public page shows the usual "Too many requests" error, which says
  when to try again.
- **A title in another script**, such as "Вход", gives the branch name `onb-12`.
- **A very long title** gives a branch name cut at a hyphen, at most 60 characters.

## Requirements *(mandatory)*

### Functional Requirements

**Copy actions**

- **FR-001**: The task's "Task actions" menu MUST offer "Copy link", "Copy as Markdown" and "Copy
  branch name" to everyone who can see the task, in the drawer and on the full page.
- **FR-002**: "Copy as Markdown" MUST produce the link line, the non-empty properties line, the
  subtask progress (when there are subtasks) and the description, in that order. Labels in it
  follow the person's language.
- **FR-003**: "Copy branch name" MUST follow the slug rules in Clarifications. The same task
  MUST always give the same name.
- **FR-004**: Every comment's menu MUST offer "Copy link" to everyone who can see the task. The link
  opens the task with that comment highlighted and survives the sign-in redirect.
- **FR-005**: Each copy MUST be confirmed in a polite status message, and a blocked clipboard MUST
  say so.

**Public link**

- **FR-006**: Every project's public link MUST start off.
- **FR-007**: Workspace Admins MUST be able to turn a project's public link on and off and replace
  it. Everyone else MUST be refused with `FORBIDDEN`. An archived project's link can't be turned
  on: `PROJECT_ARCHIVED`.
- **FR-008**: The token MUST be 32 random bytes, base64url. The server MUST find it by its hash
  and MUST store the link itself only encrypted.
- **FR-009**: Every workspace member MUST see whether a project is public: the "Public" badge, and
  the link with "Copy link" in Project settings.
- **FR-010**: The public API MUST need no session and MUST return only the allowlisted fields in
  Clarifications. It MUST never return user IDs, names, emails, pictures, comments, activity,
  archived tasks or anything outside the project.
- **FR-011**: Mention tokens in public descriptions MUST be replaced with `@…` on the server.
- **FR-012**: A link that is off, replaced, unknown, or whose project or workspace is archived
  MUST get the same `NOT_FOUND` answer.
- **FR-013**: Public pages and API answers MUST carry `noindex`, no-store caching and
  `Referrer-Policy: no-referrer`.
- **FR-014**: Public requests MUST be rate limited per IP address.
- **FR-015**: Turning the link on or off and replacing it MUST each write an audit entry.
- **FR-016**: The public task list MUST be paged by status, 50 tasks at a time, in board order.
  It MUST show top-level tasks only. A task's subtasks appear on its own public page.
- **FR-017**: The public routes MUST be closed to plugin tokens.

### Key Entities

- **Public link** (of a project): on or off, the token's hash and the encrypted link, who turned
  it on and when.
- **Public view**: a read-only, allowlisted projection of a project and its live tasks.

## Performance and Query Budget *(constitution Principle X)*

Defined size: 003's project sizes (10,000 tasks a project).

- A public project page MUST show its first tasks within 1 second at the defined size.
- Database queries per request:

| Request | Budget |
|---|---|
| Public project (name, columns) | 1 |
| Public page of one status | 1 |
| Public task (with first subtasks) | 1 |
| Read a project's public link (members) | 3 |
| Turn on, turn off, replace (Admins) | 4 |

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| Copy actions | Everyone who sees the task | Task actions menu | "Copy link", "Copy as Markdown", "Copy branch name" |
| Copied | The person copying | Status line | "Link copied", "Markdown copied", "Branch name copied" |
| Clipboard blocked | The person copying | Status line | "Couldn't copy. Your browser blocked the clipboard." |
| Comment link | Everyone who sees the task | Comment menu | "Copy link" |
| Markdown properties | Whoever reads the paste | Copied text | "Status", "Priority", "Due", "Labels", "Assignees", "Subtasks: {done} of {total} done" |
| Section | Everyone in the workspace | Project settings | "Public link" |
| Off | Everyone in the workspace | Project settings | "Public link is off. Turn it on to let anyone with the link see this project's tasks, without signing in." |
| On | Everyone in the workspace | Project settings | "Anyone with this link can see this project's tasks, without signing in." |
| Turn on | Workspace Admins | Button | "Turn on public link" |
| Turn on (confirm) | Workspace Admins | Confirmation | "Anyone with the link will see this project's tasks, their descriptions and labels, without signing in. People's names and comments stay private." |
| Turn off | Workspace Admins | Button | "Turn off public link" |
| Turn off (confirm) | Workspace Admins | Confirmation | "The link stops working at once." |
| Replace | Workspace Admins | Button | "Create a new link" |
| Replace (confirm) | Workspace Admins | Confirmation | "The current link stops working at once. Anyone who should still see the project needs the new one." |
| Not an Admin | Members, Viewers | Project settings | "Only workspace admins can change the public link." |
| Public project | Everyone in the workspace | Project header badge | "Public" |
| Public project (hint) | Everyone in the workspace | Badge tooltip | "Anyone with the link can see this project's tasks." |
| Link dead | Link holders | Public page | "This link doesn't work. It may have been turned off or replaced. Ask the person who shared it for a new one." |
| Task not found | Link holders | Public page | "This task isn't in the shared project." |
| Empty project | Link holders | Public page | "No tasks yet." |
| More tasks | Link holders | Public page | "Show more" |
| More subtasks | Link holders | Public task | "and {count} more" |
| Read-only | Link holders | Public page footer | "Shared read-only from {appName}." |
| Back | Link holders | Public task | "All tasks" |
| Audit | Workspace Admins | Audit log | "{actor} turned on the public link of {project}", "{actor} turned off the public link of {project}", "{actor} created a new public link for {project}" |

All other wording follows `GLOSSARY.md`. New term: Public link.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A developer gets a branch name or a Markdown summary of a task into another tool in
  two clicks.
- **SC-002**: An Admin shares a project with someone outside the company in under 1 minute, and
  that person needs no account.
- **SC-003**: No public answer contains a user ID, name, email, comment or archived task, and none
  reaches outside its project or workspace (automated allowlist and isolation tests).
- **SC-004**: A turned-off or replaced link stops working on the very next request.
- **SC-005**: Every member can tell a project is public without opening its settings.

## Assumptions

- **Builds on** 003's projects and tasks, 005's task page and drawer, 006's highlight links, 009's
  labels, and the settings encryption from 007 and 011.
- **No project-level restrictions exist yet**, so every workspace member sees every project and
  its public state.
- **Attachments (008) are skipped**, so descriptions hold no uploaded files that a public page
  would need to serve.
- **Chat link previews** (Slack, Teams) wait for the plugins that post to them.
