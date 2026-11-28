# Feature Specification: Notifications, Inbox and My Tasks

**Feature Branch**: `006-notifications`

**Created**: 2026-11-28

**Status**: Draft

**Input**: User description: "In-app notifications, inbox and "My tasks". People follow tasks: the creator, assignees, commenters and anyone @mentioned follow a task automatically; anyone in the workspace who can see the task can follow or unfollow it manually from the task drawer/page. Followers get an in-app notification when something happens on a followed task: a comment is added, they are mentioned (in a comment or the description), they are assigned or unassigned, the status changes, the due date changes, or the task is archived/restored. Mentions and assignments always notify (even if the person doesn't follow the task). People are never notified about their own changes. Bursts of changes to one task by any actors within 5 minutes merge into a single notification per recipient (e.g. "Ana and 2 others made 4 changes"), except mentions and assignments, which merge only with each other's kind. Inbox: a page listing notifications grouped by task, newest first, each deep-linking to the exact comment or change (opens the task with that comment/change highlighted); read/unread state, mark one read/unread, mark all read, filter unread only; paged for long inboxes. A bell in the sidebar shows the unread count and updates live within 5 seconds via a per-person live channel. Notifications respect access: if someone loses access to the workspace or project, its notifications disappear for them and they are no longer notified. Per-person settings: turn in-app notifications on/off per event type (mentions and assignments cannot be turned off). Retention: notifications are kept 30 days, then a scheduled cleanup deletes them (resolves constitution TODO(RETENTION_PERIODS) for notifications). "My tasks": a built-in view listing open tasks assigned to me across all projects in the current workspace, grouped by project, sorted by due date then priority, linking to each task. Out of scope: email delivery and digests (feature 007), Slack/Teams (012), push/browser notifications, due-date reminders (need a scheduled job, later), workspace-wide activity feed, saved searches. Decisions already made by the owner (record in Clarifications): proceed with these defaults; retention 30 days; branch 006-notifications stacked on 005-board-ui-refresh (there is no main branch and no remote)."

## Clarifications

### Decisions made by the owner (2026-11-28)

- **Proceed with the proposed defaults** listed in the input; Claude decides the rest and records
  them below. `/speckit-clarify` can revisit any of them.
- **Retention:** notifications are kept for 30 days, then deleted by a scheduled cleanup. This
  settles the constitution's `TODO(RETENTION_PERIODS)` for notifications (Principle XIII);
  delivery logs get their period with feature 007, which introduces them.
- **Branch:** `006-notifications`, stacked on `005-board-ui-refresh`. The repository has no `main`
  branch and no remote yet.

### Decisions made while specifying (2026-11-28)

- **Mentions come from comments only.** Task descriptions don't support mentions today (feature
  004 added them to comments), so "mentioned in the description" is out of scope until
  descriptions gain mentions.
- **Access is per workspace.** The product has no per-project restrictions yet, so "losing access"
  means leaving the workspace, being removed from it, or having one's account deactivated.
  When per-project restrictions arrive, the same rule applies to them.
- **One inbox across workspaces.** A person in several workspaces sees all their notifications in
  one inbox, each naming its workspace when they belong to more than one; the bell counts them
  all. Nobody misses a mention because they were looking at another workspace.
- **Priority changes notify followers too**, alongside status, due date, comments and archiving;
  outbound webhooks (constitution XIV) treat priority as a key event, so followers should hear of
  it. Title, description and parent changes don't notify; they stay in the timeline.
- **A burst ends after 5 quiet minutes.** A new event joins the recipient's latest notification
  for that task if it's still unread, of the same kind (direct or update), and its last event was
  under 5 minutes ago. Reading a notification closes it; the next event starts a new one.
  A notification stops growing after 1 hour so a busy task still produces fresh entries.
- **Being unassigned is direct**, like being assigned: it always notifies the person concerned.
- **Following doesn't cascade.** Following a task doesn't follow its subtasks or its parent.
- **"My tasks" includes subtasks** assigned to the person, each with its ancestor chain, as on
  board cards.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Hear when someone needs me (Priority: P1)

Ana mentions Bo in a comment and assigns him a task. The bell in Bo's sidebar shows 2 unread.
He opens the inbox, sees "Ana mentioned you in a comment" and "Ana assigned you", and clicking the
mention opens the task with Ana's comment highlighted.

**Why this priority**: mentions and assignments are someone asking for a specific person's
attention. Feature 004 already stores mentions; without this feature they reach nobody.

**Independent Test**: as Ana, mention Bo and assign him; as Bo, see the bell count, open the inbox
and follow both links to the highlighted comment and change.

**Acceptance Scenarios**:

1. **Given** Ana writes a comment mentioning Bo, **When** it's posted, **Then** Bo gets a
   notification "Ana mentioned you in a comment" on that task, whether or not he follows it.
2. **Given** Ana assigns Bo to a task or unassigns him, **When** the change is saved, **Then** Bo
   gets "Ana assigned you" or "Ana unassigned you", whether or not he follows it.
3. **Given** Ana mentions or assigns herself, **When** the change is saved, **Then** Ana gets no
   notification.
4. **Given** a notification about a comment, **When** Bo opens it, **Then** the task opens with
   that comment scrolled into view and highlighted, and the notification is marked read.
5. **Given** Ana edits a comment to add a mention of Cy, **When** she saves, **Then** Cy is
   notified once; people already mentioned in it aren't notified again, and removing a mention
   doesn't withdraw a notification already sent.
6. **Given** Ana mentions Bo twice in one minute on the same task, **When** Bo looks at his inbox,
   **Then** he sees one notification "Ana mentioned you 2 times".

---

### User Story 2 - Follow tasks and keep up with them (Priority: P1)

Bo created a task, so he follows it. When Cy comments on it and Ana moves it to In Progress, Bo is
told. Dee isn't involved but wants to watch it, so she clicks "Follow" on the task. Cy, tired of a
noisy task, clicks "Following" to stop.

**Why this priority**: knowing what changed on the work you care about, without asking, is the
"what's the status?" problem the product exists to remove (constitution XIII).

**Independent Test**: create a task as Bo; as Cy and Ana, comment, change status, priority and
due date, archive and restore; check Bo's notifications; follow and unfollow as Dee.

**Acceptance Scenarios**:

1. **Given** a task, **When** someone creates it, is assigned to it, comments on it or is mentioned
   in a comment on it, **Then** they follow it from then on, unless they unfollowed it before.
2. **Given** Bo follows a task, **When** someone else comments on it, moves it to another column,
   changes its priority or due date, or archives or restores it, **Then** Bo gets a notification
   saying who did what, in the same words as the task's timeline.
3. **Given** a task page or drawer, **When** anyone who can see the task clicks "Follow", **Then**
   they follow it and the button reads "Following"; clicking it again unfollows.
4. **Given** Cy unfollowed a task, **When** she comments on it later, **Then** she doesn't start
   following it again; she still gets mentions and assignments.
5. **Given** Ana and Dee change the same task 4 times within 5 minutes, **When** Bo looks at his
   inbox, **Then** he sees one notification "Ana and 1 other made 4 changes" that lists the
   changes when opened.
6. **Given** a title, description or parent change, **When** it's saved, **Then** followers aren't
   notified; the change shows in the timeline as before.

---

### User Story 3 - Work through the inbox (Priority: P1)

Back from lunch, Bo opens his inbox. Notifications are grouped by task, newest first. He reads two,
marks one unread to come back to it, switches to "Unread only" to see what's left, then clicks
"Mark all as read".

**Why this priority**: notifications are only useful if someone can get through them quickly and
trust that read means done.

**Independent Test**: produce notifications on several tasks; open the inbox; mark read, unread,
all read; switch the unread filter; page through a long inbox.

**Acceptance Scenarios**:

1. **Given** notifications on several tasks, **When** Bo opens the inbox, **Then** they're grouped
   by task (task number, title, project and, if he's in several workspaces, the workspace), the
   task with the newest notification first, each entry saying who, what and when.
2. **Given** an unread notification, **When** Bo opens it, or marks it read, **Then** it shows as
   read and the bell count drops by one; marking it unread raises the count again.
3. **Given** unread notifications, **When** Bo chooses "Mark all as read", **Then** every
   notification is read and the bell shows no count.
4. **Given** "Unread only" is on, **When** Bo reads the last unread one, **Then** the inbox says
   he's all caught up; the filter choice is remembered in this browser.
5. **Given** an inbox with hundreds of notifications, **When** Bo scrolls, **Then** older ones
   load a page at a time.
6. **Given** a notification about a comment that was since deleted, **When** it's shown, **Then**
   it says the comment was deleted and shows none of its text.

---

### User Story 4 - See new notifications arrive (Priority: P2)

Bo has the board open. Ana mentions him. Within a few seconds, without reloading, his bell shows
1 unread. When he reads it in one tab, the count drops in his other tabs too.

**Why this priority**: a count that only changes on reload gets ignored. The inbox works without
live updates, so it ranks below the inbox itself.

**Independent Test**: with two browsers as Bo and one as Ana, mention Bo and watch the bell in
both; read it in one and watch the other.

**Acceptance Scenarios**:

1. **Given** Bo has the app open, **When** a notification reaches him, **Then** his bell count
   updates within 5 seconds, and an open inbox shows the new entry at the top.
2. **Given** Bo has two tabs open, **When** he reads or marks all read in one, **Then** the other
   tab's count and inbox match within 5 seconds.
3. **Given** Bo's connection drops and returns, **When** it reconnects, **Then** the bell shows the
   correct count without a reload.

---

### User Story 5 - See my work in one place (Priority: P2)

Bo opens "My tasks" from the sidebar and sees every open task assigned to him in this workspace,
grouped by project, the overdue and soonest-due first.

**Why this priority**: it answers "what should I work on?" without opening each project. It's
useful on its own but doesn't depend on notifications.

**Independent Test**: assign Bo tasks and subtasks across projects with different due dates and
priorities, plus some done, cancelled and archived ones; open My tasks and check what's listed and
in what order.

**Acceptance Scenarios**:

1. **Given** tasks assigned to Bo in several projects, **When** he opens My tasks, **Then** he sees
   those that are open, grouped by project, each with its number, title, status, priority, due
   date and ancestor chain for subtasks, linking to the task.
2. **Given** tasks with and without due dates and priorities, **When** they're listed, **Then**
   within each project they're ordered by due date (overdue first, no date last), then priority
   (Urgent first), then task number.
3. **Given** a task in a done or cancelled column, an archived task, or a task in an archived
   project, **When** My tasks is shown, **Then** it isn't listed.
4. **Given** nothing open is assigned to Bo, **When** he opens My tasks, **Then** he sees an empty
   state that says so and how tasks get there.
5. **Given** Bo has My tasks open, **When** someone assigns him a task or it moves to Done,
   **Then** the list updates within 5 seconds.

---

### User Story 6 - Choose what I hear about (Priority: P3)

Dee finds status changes noisy, so she turns them off in her notification settings. She still gets
comments, and always gets mentions and assignments.

**Why this priority**: it reduces noise for people who follow many tasks. Defaults work for most
people, and unfollowing a task already covers the worst cases.

**Independent Test**: turn each event type off in turn and check that only that type stops
arriving; check mentions and assignments can't be turned off.

**Acceptance Scenarios**:

1. **Given** the notification settings, **When** Dee opens them, **Then** she sees each event type
   with an on/off switch: comments, status changes, priority changes, due-date changes, archived
   and restored; mentions and assignments are shown as always on.
2. **Given** Dee turned status changes off, **When** a followed task changes column, **Then** she
   gets no notification for it; other types still arrive.
3. **Given** settings changed in one tab, **When** Dee looks at another tab, **Then** the new
   settings apply there too.

---

### Edge Cases

- **Lost access:** someone removed from a workspace, or whose account is deactivated, stops being
  notified about it, and its notifications no longer show in their inbox or count. If they rejoin,
  they don't get back notifications from while they were out.
- **Viewer:** Viewers can follow tasks and be mentioned or assigned; they're notified like anyone.
- **Archived task:** a notification about an archived task opens it read-only, as before. Archiving
  notifies followers; nothing else happens on an archived task until it's restored.
- **Archived workspace:** nothing changes in it, so no new notifications arrive; existing ones stay
  readable until they expire.
- **Moved task:** re-parenting a task keeps its followers.
- **Deleted comment:** a notification about it shows that it was deleted and no text; opening it
  shows the placeholder in the timeline.
- **Removed mention:** if Ana edits a comment to remove Bo's mention after he was notified, his
  notification stays, linking to the comment.
- **Assigned then unassigned quickly:** both changes merge into one direct notification ("Ana
  assigned you and then unassigned you"); it isn't dropped.
- **Own changes in a burst:** Bo's own changes never count in a notification sent to Bo.
- **Bulk changes:** archiving a task with 40 subtasks notifies each follower once per task they
  follow, and a person following several of those tasks sees one notification per task, merged as
  above.
- **Expired notifications:** a notification older than 30 days disappears whether read or not; the
  task and its timeline are unaffected.
- **Changes via API, MCP or plugins** notify like changes in the app, naming the person and "via
  the API", "via MCP" or "via a plugin", as in the timeline.
- **Clock in the inbox:** times show as relative ("5 min ago") with the exact time on hover or
  focus, in the person's time zone.

## Requirements *(mandatory)*

### Functional Requirements

**Following**

- **FR-001**: A person MUST start following a task when they create it, are assigned to it, post a
  comment on it, or are mentioned in a comment on it, unless they have unfollowed that task.
- **FR-002**: Anyone who can see a task MUST be able to follow or unfollow it from the task drawer
  and the task's full page. An unfollow MUST be remembered so FR-001 doesn't follow them again.
- **FR-003**: Following MUST NOT cascade: following a task doesn't follow its parent or subtasks.
  Re-parenting a task keeps its followers.

**What notifies whom**

- **FR-004**: A person MUST be notified when someone else mentions them in a new comment, or adds a
  mention of them by editing a comment, whether or not they follow the task.
- **FR-005**: A person MUST be notified when someone else assigns them to a task or unassigns them,
  whether or not they follow it.
- **FR-006**: Followers MUST be notified when someone else posts a comment, moves the task to
  another column, changes its priority, sets or clears its due date, archives it (directly or with
  its parent) or restores it.
- **FR-007**: Title, description and parent changes, comment edits that add no mention, and
  comment deletions MUST NOT notify anyone.
- **FR-008**: Nobody MUST ever be notified about their own change.
- **FR-009**: A person who would be notified about the same change in more than one way (say,
  mentioned in a comment on a task they follow) MUST get it once, as the direct kind.
- **FR-010**: A person MUST NOT be notified about anything in a workspace they don't belong to, or
  while their account is deactivated.

**Merging bursts**

- **FR-011**: Notifications MUST be of two kinds: direct (mentions, assignments, unassignments) and
  updates (everything in FR-006).
- **FR-012**: A new event for a person MUST join their latest notification for the same task if it
  is unread, of the same kind, its latest event is under 5 minutes old, and it began under 1 hour
  ago. Otherwise it MUST start a new notification.
- **FR-013**: A merged notification MUST say who acted and how many changes there were ("Ana and 2
  others made 4 changes"), and list each change when opened, in the timeline's words.

**Inbox**

- **FR-014**: Each person MUST have one inbox, across all workspaces they belong to, grouped by
  task, the task with the newest notification first, newest first within a task, paged.
- **FR-015**: Each entry MUST show who, what and when, the task's number and title, its project,
  and its workspace when the person belongs to more than one.
- **FR-016**: Opening an entry MUST open the task with the exact comment or change scrolled into
  view and highlighted (for a merged entry, the earliest change in it) and mark the entry read.
- **FR-017**: A person MUST be able to mark one entry read or unread, and mark all read.
- **FR-018**: An "Unread only" filter MUST hide read entries; the choice MUST be remembered in the
  same browser.
- **FR-019**: Notifications MUST NOT show the text of a deleted comment, or anything the person can
  no longer see.

**Bell and live updates**

- **FR-020**: The sidebar MUST show a bell with the person's unread count across workspaces, which
  opens the inbox. Its accessible name MUST state the count.
- **FR-021**: New notifications, and read-state changes made in another tab or device, MUST reach
  the person's open screens (bell count, inbox, My tasks) within 5 seconds, and be correct after a
  reconnect without a reload.

**Settings**

- **FR-022**: Each person MUST be able to turn in-app notifications on or off per update type:
  comments, status changes, priority changes, due-date changes, archived and restored. All are on
  by default. Mentions and assignments MUST always notify and can't be turned off.
- **FR-023**: Turning a type off MUST stop new notifications of that type; it doesn't remove ones
  already received.

**My tasks**

- **FR-024**: Each workspace MUST have a "My tasks" view, reached from the sidebar, listing the open
  tasks and subtasks assigned to the person in that workspace, grouped by project.
- **FR-025**: "Open" MUST mean: not archived, in a project that isn't archived, in a column whose
  status category is neither done nor cancelled.
- **FR-026**: Within a project, tasks MUST be ordered by due date (soonest first, overdue at the
  top, no due date last), then priority (Urgent to None), then task number.
- **FR-027**: Each row MUST show the task number, title, status, priority, due date (marked when
  overdue) and, for subtasks, the ancestor chain, and open the task.

**Retention, access and API**

- **FR-028**: Notifications MUST be deleted 30 days after they were last updated, read or not, by a
  scheduled cleanup that runs at least daily.
- **FR-029**: When a person leaves or is removed from a workspace, its notifications MUST disappear
  from their inbox and count at once, and they MUST NOT come back if the person rejoins.
- **FR-030**: Every action in this feature MUST be available through the API (constitution III),
  and nobody MUST be able to read another person's notifications, follows or settings.
- **FR-031**: Following and unfollowing MUST be recorded as changes on the task with who did it
  (constitution IV), without appearing in the timeline. Read states and settings are personal and
  aren't recorded as changes; notifications are derived from recorded changes and aren't recorded
  as changes either.

### Key Entities

- **Follow**: a person following one task, or having unfollowed it (so automatic following doesn't
  bring them back). Belongs to the task's workspace.
- **Notification**: what one person is told about one task: its kind (direct or update), the
  changes it covers, who made them, when it began and was last updated, and whether it's read.
  Belongs to the person and the task's workspace.
- **Notification settings**: one person's on/off choice per update type.
- **Change record** (feature 003): the source of every notification; each notification refers to
  the change records it covers, so its wording follows the timeline's.
- **My tasks**: a view over tasks and their assignees; nothing new is stored.

## Performance and Query Budget *(constitution Principle X)*

Defined size: as in features 003 and 004 (10,000 tasks per project, 50 people on one project),
plus 50 followers per task, 5,000 notifications per person within 30 days, and 1,000 open tasks
assigned to one person in a workspace.

- The bell count MUST be correct when any page loads, and opening the inbox or My tasks MUST show
  the first entries within 1 second at the defined size.
- Marking read, unread, all read, and following or unfollowing MUST show at once (0.1 seconds) and
  be saved within 1 second.
- A notification MUST reach its recipients' screens within 5 seconds of the change.
- Producing notifications MUST NOT slow the change that caused them: task and comment writes keep
  their feature 003 and 004 response times and query budgets.
- Database queries per request (session lookup included):

| Request | Budget |
|---|---|
| Unread count | 3 |
| One page of the inbox | 4 |
| Mark one read or unread | 3 |
| Mark all read | 3 |
| Follow or unfollow a task | 3 |
| Read or change notification settings | 3 |
| My tasks | 4 |

The session and workspace-access checks take 2 of each budget (feature 001). The inbox and unread
count span workspaces, so they check the person's memberships instead of one workspace's access.

Every write MUST include its change record in the same atomic write (constitution IV).

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| Mentioned in a comment | The person mentioned | Inbox, bell | "{person} mentioned you in a comment" (merged: "{person} mentioned you {count} times") |
| Assigned | The assignee | Inbox, bell | "{person} assigned you" |
| Unassigned | The former assignee | Inbox, bell | "{person} unassigned you" (both in one burst: "{person} assigned you and then unassigned you") |
| Comment on a followed task | Followers | Inbox, bell | "{person} commented" with the comment's first line |
| Status, priority, due date, archive, restore | Followers | Inbox, bell | The timeline's sentence from feature 004, such as "{person} moved this from {from} to {to}" |
| Several changes merged | Followers | Inbox, bell | "{person} made {count} changes", "{person} and {others} others made {count} changes" ("1 other" when singular) |
| Change made outside the app | Recipients | After the sentence | "via the API", "via MCP", "via a plugin" |
| Deleted comment in a notification | Recipients | In place of the excerpt | "Comment deleted" |
| Unread count | Everyone | Bell (accessible name) | "Notifications, {count} unread" (none: "Notifications") |
| Empty inbox | Everyone | Inbox | "You're all caught up. Mentions, assignments and changes to tasks you follow appear here." |
| No unread | Everyone | Inbox, "Unread only" on | "No unread notifications." |
| Retention | Everyone | Inbox footer | "Notifications are kept for 30 days." |
| Mark all read | Everyone | Inbox button | "Mark all as read" |
| Follow button | Anyone who can see the task | Task drawer and page | "Follow" / "Following"; hint: "Get notified when this task is commented on or changes status, priority or due date." |
| Unfollowed | The person | Toast | "You won't hear about this task unless someone mentions or assigns you." |
| Couldn't save a read state, follow or setting | The person | Toast | "We couldn't save that. Check your connection and try again." |
| Settings | Everyone | Notification settings | "Choose what you hear about in the app. Mentions and assignments always notify you." Mentions and assignments: "Always on" |
| My tasks empty | Everyone | My tasks | "Nothing open is assigned to you in this workspace. Tasks assigned to you appear here." |
| Overdue | Everyone | My tasks row (accessible name) | "Overdue, due {date}" |

All other wording follows `GLOSSARY.md`. New terms: Follow, Notification, Inbox, My tasks.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A person who is mentioned or assigned sees it on their bell within 5 seconds, on any
  open screen, without reloading.
- **SC-002**: From the bell, a person reaches the exact comment or change behind a notification in
  2 clicks or fewer.
- **SC-003**: Five changes to one task within 5 minutes produce exactly one update notification per
  follower, and none for the person who made them.
- **SC-004**: At the defined size, the bell count is correct on page load, and the inbox and My
  tasks show their first entries within 1 second.
- **SC-005**: Task and comment writes stay within their feature 003 and 004 response times while
  notifying 50 followers.
- **SC-006**: No request lets anyone read another person's notifications, follows or settings, or
  receive notifications from a workspace they don't belong to (verified by automated tests across
  every endpoint).
- **SC-007**: No notification is older than 30 days plus one cleanup interval.
- **SC-008**: Every flow in this feature can be completed by keyboard alone, and every new screen
  passes the automated WCAG 2.2 AA check in both themes.

## Assumptions

- **Builds on 003, 004 and 005:** change records are the source of every notification; comments and
  mentions come from feature 004; the task drawer, full page and sidebar come from feature 005; the
  per-person live channel already exists (feature 001).
- **In the app only:** no email, digests, chat or browser push. Feature 007 adds email and
  per-event channel choice; feature 012 adds Slack and Teams. The settings here are the in-app
  column of that later choice.
- **No due-date reminders:** they need a scheduled job that creates events on its own; a later
  feature adds them.
- **No follower list:** the task shows whether you follow it, not who else does.
- **History before this feature** doesn't produce notifications, and people don't follow existing
  tasks retroactively, except that creators and assignees of existing open tasks follow them from
  the start, so the feature is useful on day one.
- **Deployment admins** get notifications only in workspaces they belong to; opening a workspace as
  a deployment admin doesn't make them a follower of anything.
- **Times** show in the person's time zone, as elsewhere in the app.
