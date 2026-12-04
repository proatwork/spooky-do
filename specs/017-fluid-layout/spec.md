# Feature Specification: Fluid Layout

**Feature Branch**: `017-fluid-layout`

**Created**: 2026-12-04

**Status**: Draft

**Input**: User description: "I'd like the layout to be fluid and for the main column to span the whole size of the window."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The main column uses the full window width (Priority: P1)

A person opens SpookyDo on a wide screen (for example a 1920 px or 2560 px monitor). Today the
main column stops at a fixed width and leaves empty bands on both sides. After this change, the
main column fills all the space to the right of the sidebar, up to the edge of the window. On a
project board, more columns are visible at the same time, so the person scrolls sideways less.

**Why this priority**: This is the request. The board and the task lists are the pages people use
most, and they gain the most from the extra width.

**Independent Test**: Open a project board in a 2560 px wide window. The main column starts at the
sidebar and ends at the window edge, with only the normal page padding between the content and the
edge. No empty band is visible on either side.

**Acceptance Scenarios**:

1. **Given** a window wider than the old fixed width, **When** the person opens any page inside
   the app (with the sidebar), **Then** the main column fills the full width to the right of the
   sidebar, minus the normal page padding.
2. **Given** a project board with more columns than fit on screen, **When** the person makes the
   window wider, **Then** more columns become visible and the sideways scroll gets shorter.
3. **Given** the person resizes the window, **When** the width changes, **Then** the main column
   grows or shrinks with it at once, with no jump to a fixed width.
4. **Given** a phone-width window, **When** the person opens any page, **Then** the layout is the
   same as today (sidebar in the drawer, main column full width, no sideways page scroll).

---

### User Story 2 - List pages also use the full width (Priority: P2)

Some pages set their own, narrower width inside the main column: the Inbox, My tasks and the
Search results page. After this change, these pages also fill the main column, so a wide window
shows longer task titles without cutting them off.

**Why this priority**: Without this, the shell is fluid but these pages still look narrow, and
the person sees no change on them.

**Independent Test**: Open the Inbox, My tasks and Search results in a 2560 px wide window. Each
page's content fills the main column.

**Acceptance Scenarios**:

1. **Given** a wide window, **When** the person opens the Inbox, My tasks or Search results,
   **Then** the list fills the width of the main column.
2. **Given** a long task title, **When** the list is wider, **Then** more of the title shows
   before it is cut off.

---

### Edge Cases

- **Forms and settings pages**: Form fields and short settings forms keep their current, narrower
  width. A text field that stretches across 2,000 px is hard to use. Only the page column becomes
  fluid; the form controls inside it do not.
- **Long paragraphs**: Descriptions and intro text keep their current maximum line length so they
  stay easy to read. The text block does not stretch to the full width.
- **Very wide windows (for example 3840 px)**: The main column still fills the window. No upper
  limit applies.
- **Window narrower than the old fixed width**: Nothing changes; the main column already filled
  the space.
- **Full task page**: The task page reads like a document (description, comments, properties
  beside them). Stretched to 2,000 px, its lines get too long to read and the properties move far
  from the text. The full task page keeps today's width, starts at the sidebar like other pages,
  and does not grow past that width. The task drawer on the board is not affected.
- **Notices at the top of the app** (for example "You are offline"): They keep their current
  position and width.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: On every page that shows the app sidebar, the main column MUST fill the full width
  between the sidebar and the right edge of the window, at every window width.
- **FR-002**: The main column MUST NOT have a maximum width.
- **FR-003**: The main column MUST keep its current inner padding at each screen size, so content
  does not touch the sidebar or the window edge.
- **FR-004**: The Inbox, My tasks and Search results pages MUST fill the width of the main column.
- **FR-005**: Form controls, settings forms and paragraphs of text MUST keep their current maximum
  widths.
- **FR-005a**: The full task page MUST keep today's width (the old main-column width) and MUST
  align to the start of the main column.
- **FR-006**: Pages outside the app sidebar MUST NOT change: sign-in and other sign-in-flow pages,
  the public shared view, and dialogs.
- **FR-008**: From a window width of 1920 px up, board columns MUST be wider (22rem instead of
  18rem). Below 1920 px they keep today's width. (Added 2026-12-04 at the owner's request.)
- **FR-007**: The phone layout (sidebar in a drawer) MUST NOT change, and no page may get a
  sideways page scroll at any width.

### Key Entities

None. This feature changes layout only; no data changes.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a 2560 px wide window, the main column's content ends within the normal page
  padding of the window's right edge on 100% of the pages that show the sidebar.
- **SC-002**: In a 2560 px wide window, a project board with 8 columns shows more columns without
  scrolling than it did before the change.
- **SC-003**: At 375 px, 768 px and 1280 px window widths, no page that shows the sidebar has a
  sideways page scroll.
- **SC-004**: All existing automated tests that cover the layout keep passing.

## Assumptions

- "The whole size of the window" means the full width to the right of the sidebar. The sidebar
  stays visible on wide screens.
- The pages that set their own narrow width are made fluid too (User Story 2). Only the Inbox,
  My tasks and Search results set a page-level width today.
- Readability limits on forms and text blocks stay. Stretching them would make the app harder to
  use and is not what "fluid layout" asks for.
- The public shared view and the sign-in pages are out of scope. They have no sidebar and the
  request is about the app's main column.
- The full task page is the one page that keeps a fixed maximum width (see Edge Cases). Owner
  confirmed on 2026-12-04: 72rem, aligned to the sidebar.
- No user setting to switch between a fixed and a fluid layout. The fluid layout is the only
  layout (keep features lean).
- No new end-to-end tests, as for features 014 and 016. Existing tests must keep passing.
