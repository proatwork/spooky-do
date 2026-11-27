# UI contract: feature 004

Builds on 002's and 003's UI contracts. Names and routes here are what tests and later features
rely on.

## Routes

| Route | Page | `h1` |
|---|---|---|
| `/workspace/{id}/t/{KEY-n}` | The task page, which gains the Activity section | the task title (as in 003) |
| `/workspace/{id}/p/{KEY}/activity` | The project's activity | the project name |
| `/workspace/{id}/members#member-{userId}` | 001's member list, scrolled to the person, whose row gets `id="member-{userId}"` | as in 001 |

The project header's view links become "Board", "List", "Activity", "Archive", "Settings".

## Task page: Activity section

| Element | Role and name |
|---|---|
| Section | `region` "Activity", with an `h2` "Activity" |
| Filter | a radio group "Show", with options "All activity" and "Comments only" |
| Earlier entries | button "Show earlier activity" above the first entry, while there are more |
| Timeline | a `list` "Activity"; each entry a `listitem` with the sentence or the comment, the person, and a `time` element whose accessible text is the full date and time |
| Comment | the author's name, the time, "edited" if edited, the rendered text; "Comment actions" button → menu "Edit", "Delete" (only the actions this person may take) |
| Deleted comment | text "Comment deleted", the author's name and the time |
| Composer | a `textarea` labelled "Add a comment", hint "Markdown works here. Type @ to mention someone.", and a button "Comment". `mod+Enter` sends. |
| Mention suggestions | the textarea gets `role="combobox"`, `aria-autocomplete="list"`, `aria-expanded` and `aria-activedescendant`; the popup is a `listbox` "People", each option named by the person's name. Up and Down move, Enter or Tab chooses, Escape closes. |
| Mention | a link "@{name}" to the member list; a former member's adds the text "No longer in this workspace" |
| Comment edit | the comment turns into a textarea labelled "Edit comment", with "Save" and "Cancel"; Escape cancels |

## Project Activity view

| Element | Role and name |
|---|---|
| Filter | the same radio group "Show" |
| List | a `list` "Project activity"; each entry names the task as a link "{KEY-n} {title}" before the sentence or the comment excerpt |
| More | button "Show older activity" at the end |

## Cards and rows

A comment count, shown when above 0: a speech-bubble icon with the number, its accessible name
"{count} comments".

## Components added

- **`components/tasks/Timeline.tsx`**, **`TimelineEntry.tsx`** and **`CommentComposer.tsx`**:
  the thread, the sentences and the composer.
- **`components/ui/mention-textarea.tsx`**: the textarea with mention suggestions (research R7).
- **`lib/timeline.ts`**: queries, the sentence builder and the filter preference.
- **`InlineMarkdown`** gains the mention rule and a `mentions` lookup (research R6, R11).
