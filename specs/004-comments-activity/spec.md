# Feature Specification: Comments and Activity

**Feature Branch**: `004-comments-activity`

**Created**: 2026-11-27

**Status**: Draft

**Input**: User description: "Comments and activity on tasks. On a task's page, workspace members discuss the work in a comment thread and see the task's history. Comments: Members and Admins write comments in Markdown (same rendering and safety as task descriptions), edit and delete their own (deleted comments leave a "comment deleted" placeholder in the thread; edited ones show "edited"), workspace admins can delete anyone's comment; Viewers read but don't comment; archived tasks, projects and workspaces are read-only. @mentions: typing @ suggests workspace members by name; a mention links to the person and is stored as a reference to them (the name shown follows renames). Activity: the task page shows one timeline mixing comments with the task's recorded changes (created, title/description edited, status moved, priority, due date, assignees added/removed, re-parented, archived/restored), each saying who did it and when in plain words ("Ana moved this from To Do to In Progress"), newest last, paged for long histories, with a filter to show comments only. The project gets an activity view listing recent changes and comments across its tasks, newest first, each linking to its task. Comment counts show on board cards and list rows. Live: new, edited and deleted comments and new activity appear for others viewing the task or project within 5 seconds, using the existing project live channel. Every comment write is recorded as a change (constitution IV). Out of scope: notifications and an inbox (mentions are stored so a later feature can notify), reactions, threads/replies, attachments, comment search, email, and activity outside a project (workspace-wide feed)."

## Clarifications

### Decisions made while specifying (2026-11-27)

The owner asked for these to be decided rather than asked. `/speckit-clarify` can revisit them.

- **A deleted comment's text is gone for everyone.** The thread keeps a "Comment deleted"
  placeholder with who wrote it and when, but nobody can read the text afterwards, through the
  screens or the API. The change record keeps who deleted it and when, not the text.
- **Edits keep no visible history.** An edited comment shows "edited" and when; earlier versions
  aren't shown. Comments can be edited at any time.
- **A mention opens the person's entry on the workspace's member list**, since there's no profile
  page yet. Only workspace members are suggested; text that doesn't match anyone stays plain text.
- **History recorded before this feature is shown with the detail it has.** Changes made in
  feature 003 that didn't record their "before" value read as, for example, "Ana moved this to In
  Progress" instead of "from To Do to In Progress", and a title change made then reads "renamed
  this to "…"".

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Discuss a task (Priority: P1)

A Member opens a task and writes a comment under it, formatted like the description: lists,
links, code. Teammates see the comment in the task's thread with who wrote it and when. The
author can fix a typo or delete the comment; a workspace Admin can delete anyone's. Board cards
and list rows show how many comments a task has, so busy tasks stand out.

**Why this priority**: talking about the work next to the work is what replaces "what's the
status?" messages, the product's measure of success.

**Independent Test**: as a Member, comment on a task, edit it, delete it; as another Member, see
the comment, the "edited" mark and the placeholder; as a Viewer, see the thread but no way to
write; check the count on the card and row.

**Acceptance Scenarios**:

1. **Given** a Member on a task's page, **When** they write a comment and send it, **Then** it
   appears at the end of the thread at once, with their name, avatar and the time, and stays
   after a reload.
2. **Given** a comment with Markdown (a list, a link, inline code), **When** anyone views it,
   **Then** it's formatted like a task description, links open in a new tab, and nothing in it
   can run scripts or change the page.
3. **Given** the author of a comment, **When** they edit it, **Then** the new text replaces the
   old and the comment shows "edited"; **When** they delete it and confirm, **Then** the thread
   shows "Comment deleted" in its place.
4. **Given** a workspace Admin, **When** they delete someone else's comment, **Then** it's
   replaced by the placeholder; a Member can't edit or delete other people's comments.
5. **Given** a Viewer, or any task in an archived task, project or workspace, **When** someone
   opens the thread, **Then** they can read it but there's no way to comment, edit or delete, and
   the API refuses such writes.
6. **Given** a task with 3 comments (one of them deleted), **When** anyone looks at its card or
   row, **Then** it shows 2 comments; a task without comments shows no count.
7. **Given** an empty comment or one over the length limit, **When** it's sent, **Then** it's
   refused with a message saying why, and the text stays in the box.

---

### User Story 2 - See what happened to a task (Priority: P1)

Below the task's details, one timeline tells the task's story from the start: who created it,
moved it, changed its priority or due date, assigned whom, put it under another task, archived or
restored it, mixed in time order with the comments. Each entry is a plain sentence. A filter shows
only the comments when the discussion is what matters.

**Why this priority**: knowing who changed what, and when, is the other half of "what's the
status?". Every change has been recorded since feature 003, so the history is already there.

**Independent Test**: on a task, make one change of each kind, then read the timeline and check
each sentence, its author and its order; switch to comments only and back.

**Acceptance Scenarios**:

1. **Given** a task, **When** someone opens it, **Then** the timeline shows its creation first and
   the latest entry last, each with who, what and when ("Ana moved this from To Do to In
   Progress", "Bo set the priority to High", "Ana assigned Bo", "Bo cleared the due date").
2. **Given** a task whose title or description was edited, **When** the timeline shows the edit,
   **Then** a title change shows the old and new title; a description change says the description
   was edited, without repeating it.
3. **Given** a task with a long history, **When** it's opened, **Then** the latest entries show
   first, at the end of the timeline, and earlier ones load on request.
4. **Given** the timeline, **When** the person chooses "Comments only", **Then** only comments
   (and placeholders) show; the choice is remembered in this browser.
5. **Given** a change made through the API, MCP or a plugin, **When** it shows in the timeline,
   **Then** it's credited to the person (or plugin) behind it, as recorded.
6. **Given** a task that was moved under another parent, archived with its parent, or restored,
   **When** its timeline is read, **Then** each event shows, naming the parent or the task it was
   archived with.

---

### User Story 3 - Mention someone (Priority: P2)

Writing a comment, a Member types "@", picks a teammate from the suggestions, and the comment shows
that person's name as a mention. If the person later changes their name, the mention follows.

**Why this priority**: mentions make comments addressed to someone. Without notifications (a later
feature) they're mostly visual, but storing them now means notifications can start from real data.

**Independent Test**: mention a member, rename that member, reopen the task; mention someone and
remove them from the workspace; type "@" with no match.

**Acceptance Scenarios**:

1. **Given** a Member writing a comment, **When** they type "@" and some letters, **Then** matching
   workspace members are suggested by name, and choosing one with the keyboard or pointer inserts
   the mention.
2. **Given** a posted comment with a mention, **When** anyone reads it, **Then** the mention shows
   the person's current name and opens their entry on the member list.
3. **Given** a mentioned person who has since left the workspace, **When** the comment is read,
   **Then** the mention still shows their name with "No longer in this workspace".
4. **Given** "@" followed by text that matches nobody, **When** the comment is sent, **Then** it
   stays plain text and no mention is stored.

---

### User Story 4 - Catch up on a project (Priority: P3)

Back from a day off, a Member opens the project's Activity view and reads what changed across all
its tasks, newest first, each entry linking to its task.

**Why this priority**: it saves opening tasks one by one, but each task's own timeline already
answers the question for a single task.

**Independent Test**: make changes and comments on several tasks, then read the project's activity
and follow a link from it to the task.

**Acceptance Scenarios**:

1. **Given** a project, **When** anyone opens its Activity view, **Then** they see changes and
   comments across its tasks, newest first, each naming the task (number and title) and linking to
   it, and older entries load on request.
2. **Given** a comment in the project's activity, **When** it's shown, **Then** it shows the start
   of the comment, not the whole text.
3. **Given** a deleted comment, **When** the project's activity is read, **Then** the comment
   doesn't appear, and its text is nowhere to be read.
4. **Given** the Activity view, **When** the person chooses "Comments only", **Then** only comments
   show.

---

### User Story 5 - See new comments as they're written (Priority: P3)

Two people have the same task open. One comments; the other sees it appear without reloading.
Edits, deletions and new activity arrive the same way, on the task page and on the project's
Activity view, and comment counts on the board stay current.

**Why this priority**: it makes the thread feel like a conversation, but everything works with a
reload.

**Independent Test**: in two browsers on the same task, comment, edit, delete and change a field
in one, and watch the other.

**Acceptance Scenarios**:

1. **Given** two people on the same task, **When** one comments, edits or deletes a comment, or
   changes the task, **Then** the other sees it within 5 seconds, and the author's own screen
   isn't updated twice.
2. **Given** someone writing a comment, **When** a new comment arrives, **Then** what they're
   typing isn't lost or moved.
3. **Given** someone on the project's Activity view or board, **When** a comment is posted on one
   of its tasks, **Then** the activity gains the entry and the card's count goes up within 5
   seconds.

---

### Edge Cases

- **Editing a deleted comment:** the author has the edit box open when an Admin deletes the
  comment. Saving fails with a message saying it was deleted; the typed text stays in the box so
  it can be copied.
- **Two edits at once:** the author edits the same comment in two tabs. The last save wins; the
  other tab shows the saved text when it arrives live.
- **Archived task:** its thread and timeline stay readable; the comment box is replaced by the
  archived notice. Restoring the task makes it writable again.
- **Removed author:** comments by someone who left the workspace stay, showing their name with
  "No longer in this workspace". Nobody else can edit them; Admins can delete them.
- **Deactivated account:** their comments stay and show their name.
- **Moving a task to another parent** keeps its comments and history.
- **A comment that mentions the same person twice** stores one mention.
- **Very long timelines:** a task with thousands of entries opens as fast as a new one; earlier
  entries load a page at a time.
- **Markdown that tries to inject HTML or scripts** shows as text, as in descriptions.
- **Pasting a comment in another workspace's task** is impossible: comments belong to one task,
  and a comment is never visible outside its workspace.

## Requirements *(mandatory)*

### Functional Requirements

**Comments**

- **FR-001**: Members and Admins MUST be able to comment on any task they can see, in the same
  formatted text as task descriptions, rendered with the same safety rules.
- **FR-002**: A comment MUST have between 1 and 10,000 characters after trimming; anything else is
  refused with a message saying why, keeping the typed text.
- **FR-003**: The author MUST be able to edit their comment at any time; an edited comment MUST
  show "edited" and when it was last edited.
- **FR-004**: The author MUST be able to delete their comment, and workspace Admins (and
  deployment admins) anyone's, after a confirmation. A deleted comment MUST leave a "Comment
  deleted" placeholder with its author and time, and its text MUST NOT be readable by anyone
  afterwards, through the screens or the API.
- **FR-005**: Members MUST NOT edit or delete other people's comments; nobody edits someone
  else's comment.
- **FR-006**: Viewers MUST NOT comment; tasks in an archived task subtree, project or workspace
  MUST NOT accept comment writes. Their threads stay readable.
- **FR-007**: Board cards and list rows MUST show the number of a task's comments, not counting
  deleted ones, when there is at least one.

**Mentions**

- **FR-008**: Typing "@" in a comment MUST suggest workspace members matching the typed letters by
  name; the suggestions MUST work with the keyboard alone.
- **FR-009**: A mention MUST be stored as a reference to the person, show their current name, and
  open their entry on the workspace's member list.
- **FR-010**: A mention of someone no longer in the workspace MUST show their name with "No longer
  in this workspace". Text after "@" that matches nobody stays plain text.
- **FR-011**: Each comment's mentioned people MUST be stored once each, so a later feature can
  notify them; editing a comment updates its mentions.

**Task timeline**

- **FR-012**: The task page MUST show one timeline of the task's comments and recorded changes, in
  time order, oldest first, with the latest entries loaded first and earlier ones loaded on
  request.
- **FR-013**: Each change MUST read as a plain sentence naming who did it, what changed, and when:
  creation; title edits (old and new title); description edits (without the text); moves between
  columns (from and to, where recorded); priority and due-date changes (new value, or cleared);
  assignees added and removed (by name); moves under another parent or to the top level; archive
  and restore (naming the task it was archived with, if any).
- **FR-014**: Changes MUST be credited as recorded: the person, and how (in the app, through the
  API, MCP or a plugin) when it wasn't the app.
- **FR-015**: A "Comments only" filter MUST hide recorded changes; the choice MUST be remembered in
  the same browser.
- **FR-016**: Recording a change MUST keep enough to tell its story later: from now on, a status
  move records the column it left, and assignee changes record who was added and who removed.

**Project activity**

- **FR-017**: Each project MUST have an Activity view listing its tasks' changes and comments,
  newest first, paged, each entry naming and linking to its task, with a "Comments only" filter.
- **FR-018**: Comments in the project's activity MUST show only their first lines; deleted comments
  MUST NOT appear.
- **FR-019**: Project-level changes (renaming the project, changing its board setting, archiving
  or restoring it) MUST appear in the project's activity.

**Permissions and attribution**

- **FR-020**: Everyone who can see a task MUST be able to read its thread and timeline; nobody
  outside its workspace can see either, through the screens or the API (constitution VI).
- **FR-021**: Every comment write (create, edit, delete) MUST be recorded as a change with its
  author, in the same atomic write as the comment (constitution IV).
- **FR-022**: Every action in this feature MUST be available through the API (constitution III).

**Live updates**

- **FR-023**: New, edited and deleted comments, and new recorded changes, MUST appear on other
  people's open task pages, project Activity views, boards and lists (comment counts) within 5
  seconds, and not again on the author's own screen.
- **FR-024**: A live update MUST NOT disturb a comment someone is typing.

### Key Entities

- **Comment**: text written by one person on one task, with when it was written and last edited,
  and, if deleted, who deleted it and when (the text itself is removed). Belongs to the task's
  workspace and project.
- **Mention**: a comment's reference to one workspace member. Stored once per person per comment.
- **Change record** (from feature 003): who changed what on a project or task, when and how. This
  feature reads it to tell the history, records comment writes in it, and records the "before"
  values the sentences need.
- **Timeline entry**: what the task page and project Activity view show, either a comment or a
  change record, in time order. Derived, not stored on its own.

## Performance and Query Budget *(constitution Principle X)*

Defined size: as in feature 003 (10,000 tasks per project, 50 people on the same project), plus
500 comments and 2,000 recorded changes per task, and 200,000 recorded changes per project.

- Opening a task's timeline, or a project's Activity view, MUST show its entries within 1 second
  at the defined size.
- Posting, editing or deleting a comment MUST show on the author's screen within 0.1 seconds and be
  saved within 1 second.
- Database queries per request (session lookup included):

| Request | Budget |
|---|---|
| One page of a task's timeline (comments, changes and names) | 4 |
| One page of a project's activity | 4 |
| Post a comment (with its mentions) | 4 |
| Edit a comment (with its mentions) | 4 |
| Delete a comment | 4 |

The session and workspace-access checks take 2 of each budget (feature 001). Opening a task, a
page of a column and a page of the list keep their feature 003 budgets with comment counts
included.

Every write MUST include its change record in the same atomic write (constitution IV).

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| No comments yet | Members and Admins | In the thread | "No comments yet. Ask a question or share an update." |
| No comments yet | Viewers | In the thread | "No comments yet." |
| Empty comment | The person writing | Inline, under the box | "Write something before sending." |
| Comment too long | The person writing | Inline, under the box | "Comments can be up to 10,000 characters. This one has {count}." |
| Comment couldn't be saved | The person writing | Inline, under the box | "We couldn't post your comment. It's still here; try again." |
| Deleting a comment | The person deleting | Confirmation | "Delete this comment? Nobody will be able to read it afterwards." |
| Deleted comment | Everyone | In the thread | "Comment deleted" |
| Edited comment | Everyone | Next to the time | "edited" |
| Editing a comment that was deleted | The author | Inline, in the edit box | "This comment was deleted, so your changes weren't saved. Copy your text if you need it." |
| Read-only thread | Anyone on an archived task, project or workspace | In place of the comment box | "This task is archived, so comments are closed." (or the project's or workspace's archived wording from features 001 and 003) |
| Viewer | Viewers | In place of the comment box | "You're a Viewer here, so you can read comments but not write them." |
| Mention of a former member | Everyone | Next to the name | "No longer in this workspace" |
| No match for a mention | The person writing | In the suggestions | "No one in this workspace matches \"{text}\"." |
| No activity yet | Everyone | Project Activity view | "Nothing has happened in this project yet." |
| Change sentences | Everyone | Timeline and Activity view | "{person} created this task", "{person} renamed this from \"{old}\" to \"{new}\"" (or "{person} renamed this to \"{new}\"" when {old} wasn't recorded), "{person} edited the description", "{person} moved this from {from} to {to}" (or "{person} moved this to {to}" when {from} wasn't recorded), "{person} set the priority to {priority}", "{person} set the due date to {date}", "{person} cleared the due date", "{person} assigned {people}", "{person} unassigned {people}", "{person} moved this under {task}", "{person} moved this to the top level", "{person} archived this task", "{person} archived {task} with its subtasks" (on a subtask archived with its parent), "{person} restored this task" |
| Change made outside the app | Everyone | After the sentence | "via the API", "via MCP", "via a plugin" (amended 2026-11-27, plan research R8: plugins don't record their name yet) |
| Comment count | Everyone | On cards and rows (accessible name) | "{count} comments" |

All other wording follows `GLOSSARY.md`. New terms: Comment, Mention, Timeline, Activity (of a
project).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A Member can post a comment that mentions a teammate in under 30 seconds without
  help.
- **SC-002**: On a task with 500 comments and 2,000 changes, and in a project with 200,000 changes,
  the latest entries show within 1 second.
- **SC-003**: A posted, edited or deleted comment shows on the author's screen within 0.1 seconds
  and on everyone else's open view within 5 seconds.
- **SC-004**: Every kind of change made in features 003 and 004 reads as a plain sentence in the
  timeline; none shows as a code or raw data.
- **SC-005**: No request lets anyone read a comment, a deleted comment's text, or a task's history
  in a workspace they can't see, and no Viewer comment write succeeds (verified by automated tests
  across every endpoint).
- **SC-006**: Every flow in this feature, mentions included, can be completed by keyboard alone,
  and every new screen passes the automated WCAG 2.2 AA check in both themes.

## Assumptions

- **Builds on 003:** the task page, the project's views and the project live channel exist; the
  change records feature 003 writes are the history this feature shows.
- **Formatting:** comments use the description's formatting and safety rules; no new syntax.
  Images and attachments come with a later feature.
- **Notifications** are out of scope; mentions are stored so that feature can start from them.
  Nobody is emailed or alerted by this feature.
- **No reactions, replies or threads:** a task has one flat thread.
- **No comment search** and no workspace-wide activity feed in this feature.
- **Retention:** comments and recorded changes are kept as long as the task; nothing in this
  feature purges them.
- **Deployment admins** have the same comment rights as workspace Admins in any workspace they can
  open, as elsewhere (feature 001, FR-016a).
- **Plugins and MCP** get comment events through the existing change records; their tools for
  comments come with the MCP feature.
