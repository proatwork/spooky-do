# UI contract: feature 006

Builds on the 005 shell, sidebar, task drawer and full page. Every string is a catalogue key from
the spec's Communication table; components come from `apps/web/src/components/ui` (002) unless
listed as new.

## Routes

| Path | Screen | Notes |
|---|---|---|
| `/inbox` | Inbox | Outside any workspace: one inbox across workspaces (spec Clarifications). Search param `unread=1` mirrors the "Unread only" switch; the switch is also remembered in `localStorage` (`ppm.inbox.unreadOnly`). |
| `/workspace/$id/my-tasks` | My tasks | Sidebar link in the workspace section, above Projects. |
| `/profile` | Profile, gains a "Notifications" `SettingsSection` | Same page as appearance settings (002). |
| Task full page and drawer | `?highlight=<changeEventId>` | Loads the timeline with `through` (research R7), scrolls the entry into view, highlights it for 2 s, then removes the param with `replace`. |

## Sidebar

- **Bell button** at the top of the sidebar, next to the workspace switcher: lucide `Bell` icon,
  unread badge (hidden at 0, "99+" above 99). Accessible name "Notifications, {count} unread" or
  "Notifications". Links to `/inbox`; `aria-current="page"` there.
- **My tasks** link, text only like the other workspace pages, in each workspace's Overview group.

## Inbox (`/inbox`)

- Header: title "Inbox", "Unread only" switch, "Mark all as read" button (disabled at 0 unread).
- Body: groups by task in the order of their newest notification. Group header: task number,
  title, project name and, when `multipleWorkspaces`, the workspace name; links to the task.
- Entry: unread dot, actor avatar(s), sentence, excerpt (comments), relative time with the exact
  time in a tooltip and `<time datetime>`. A merged entry has a "Show {count} changes" disclosure
  that lists each change's sentence.
- Entry actions: the whole entry is a link (opens the task with `highlight`, marks read); a
  "Mark as read" / "Mark as unread" icon button with a visible label in its tooltip.
- Keyboard: entries are a list of links; Tab reaches each entry and its action; `j`/`k` are not
  added (no global shortcuts yet, 002 out of scope).
- Paging: "Load older" button at the end (no infinite scroll, matching the 004 timeline).
- Empty and unread-empty states, retention footer: spec Communication.

## Task drawer and full page

- **Follow button** in the header actions, before the expand button: lucide `Bell` / `BellOff`,
  labels "Follow" / "Following", `aria-pressed`. Hint as its tooltip. Optimistic; reverts on
  failure. The app has no toasts, so the unfollow confirmation and the failure show inline next to
  the button (`role="status"`, cleared after 6 s; `role="alert"`). Shown to every role, also on
  archived tasks.

## My tasks (`/workspace/$id/my-tasks`)

- Groups per project (project name heading, count), rows reuse the 005 list row: number, title,
  status pill, priority icon, due date (overdue in the danger token, with the "Overdue, due
  {date}" shown as text, not colour alone), ancestor chain for subtasks. Row opens the task drawer over the
  project board, as task links do in 005.
- Empty state from the Communication table.

## Notification settings (profile page section)

- Intro text, then a list of switches (Base UI `Switch`): Comments, Status changes, Priority
  changes, Due-date changes, Archived and restored. Mentions and Assignments as rows with an
  "Always on" label instead of a switch. Saves on toggle, optimistic, toast on failure.

## New components

| Component | Purpose |
|---|---|
| `components/notifications/BellButton.tsx` | Sidebar bell and badge |
| `components/notifications/InboxList.tsx`, `InboxEntry.tsx` | Grouped list and one entry |
| `components/notifications/NotificationSettings.tsx` | Settings section |
| `components/tasks/FollowButton.tsx` | Drawer and page header action |
| `components/tasks/MyTasksList.tsx` | Grouped rows |

## Accessibility

- New screens pass axe (WCAG 2.2 AA) in both themes (SC-008); the badge count is not the only
  signal (the accessible name states it).
- Highlight uses an outline plus background tint, not colour alone; no animation under
  `prefers-reduced-motion`.
- Live count changes are not announced (no `aria-live` on the badge), to avoid chatter; the inbox
  heading announces "{count} unread" when opened.
