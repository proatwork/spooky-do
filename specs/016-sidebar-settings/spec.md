# Feature Specification: Sidebar and Settings Layout

**Feature Branch**: `016-sidebar-settings`

**Created**: 2026-12-03

**Status**: Ready for planning

**Input**: User description (agreed in a grilling session, 2026-12-03): "Change the layout of the
sidebar. Move Projects to the top. Move the pages people seldom use (Members, Labels, Workflows,
Plugins, Settings, Audit log) out of the sidebar into one Settings area, and make it clear which
part manages the workspace and which part manages your own account. Main sidebar: the workspace
switcher, the bell and the avatar (account menu) at the top; a search box under them; Home and My
tasks as two plain links; the Projects group; a Settings link at the bottom; a bottom row with the
version and a Light / Dark / Auto switch. Settings area: replaces the menu under the top block,
with 'Back to {workspace}', a 'My account' heading (the profile page, kept as one page), a
'Workspace · {name}' heading (General, Members, Labels, Workflows, Plugins, Audit log) and, for
deployment admins only, a heading for the deployment's admin pages. Each heading collapses. All
these pages move under /settings/… with no redirects (not in production yet). Switching workspace
on a Workspace settings page stays on the same page. The switcher menu gains 'Workspace settings';
the account menu shows name and email, 'Account settings' and 'Sign out'; the theme choice and the
Admin link leave it. The version comes from a new version field (0.1.0) in the root package.json.
Pages and permissions don't change. Out of scope: Add workspace, ⌘1–9 shortcuts, splitting the
profile page, a two-state theme switch."

## Clarifications

### Session 2026-12-03 (grilling, before specify)

- Q: Do Labels, Workflows and Plugins move into the existing deployment Admin area? → A: No. They
  belong to one workspace and Members use them, so they move to a new Settings area with a
  **Workspace** heading. Everyone in the workspace sees it.
- Q: How does the Settings area look? → A: It replaces the menu under the sidebar's top block, the
  same way Admin does today, with "← Back to {workspace}" and one heading per area. Each heading
  collapses.
- Q: What stays in the main sidebar? → A: Home, My tasks and Projects. Home and My tasks are two
  plain links above the Projects group, with no "Overview" heading.
- Q: URLs? → A: Every moved page gets a URL under `/settings/…`. The old URLs are removed with no
  redirects, because no deployment is in production yet.
- Q: How do people reach Settings? → A: A Settings link at the bottom of the main sidebar, "Workspace
  settings" in the workspace switcher menu, and "Account settings" in the account menu.
- Q: Where do the deployment's admin pages live? → A: As a third heading inside the Settings area,
  shown only to deployment admins, under `/settings/deployment/…`.
- Q: Name of the deployment heading? → A: "Deployment", to match GLOSSARY.md's "Deployment admin"
  (replaces "Instance admin" from grilling). Its address follows: `/settings/deployment/…`.
- Q: Switching workspace while on a Workspace settings page? → A: The same page opens for the new
  workspace.
- Q: Kaneo-style extras? → A: Yes to the avatar at the top next to the bell, a search box in the
  sidebar, and a bottom row with the version and a theme switch. No to "Add workspace" and ⌘1–9.
- Q: Theme switch? → A: Three segments (Light, Dark, Auto). The account menu loses its theme
  choice; the full Appearance section stays on the account page.
- Q: Version source? → A: A new `version` field, starting at `0.1.0`, in the root package.json.
  The release owner changes it at each release.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A short sidebar for daily work (Priority: P1)

Bo, a Member of two workspaces, opens the app. The sidebar shows only what Bo uses every day: the
workspace switcher, the bell and Bo's avatar at the top, a search box, Home and My tasks, then the
project list. Bo sees no Labels, Workflows or Plugins links. A Settings link sits at the bottom,
above a row with the app version and a Light / Dark / Auto switch.

**Why this priority**: This is the reason for the feature: the sidebar is long and most of it is
seldom used.

**Independent Test**: Sign in as a Member and check the sidebar's links, their order and the
bottom row. Use the search box and the theme switch.

**Acceptance Scenarios**:

1. **Given** Bo is signed in and in a workspace, **When** any workspace page is open, **Then** the
   sidebar shows, in this order: the workspace switcher, the bell, the avatar; a search box; Home;
   My tasks; the Projects group; the Settings link; the version and the theme switch.
2. **Given** the sidebar is open, **When** Bo looks for Members, Labels, Workflows, Plugins,
   Settings, Audit log or Admin, **Then** none of them are in the main sidebar.
3. **Given** the workspace has 30 projects, **When** the sidebar is open, **Then** Home and My
   tasks stay visible and only the project list scrolls.
4. **Given** the search box, **When** Bo clicks it, **Then** the existing search palette opens,
   the same as with ⌘K or "/".
5. **Given** the theme switch shows Auto, **When** Bo picks Dark, **Then** the app turns dark at
   once and the choice is saved to Bo's account, the same as the choice on the account page.
6. **Given** the Projects group is collapsed, **When** Bo reloads the page, **Then** it stays
   collapsed.

---

### User Story 2 - One Settings area with clear headings (Priority: P1)

Ana, a workspace Admin, clicks Settings. The menu under the top block changes to the Settings
menu: "← Back to Marketing", then a **My account** heading with her account page, then a
**Workspace · Marketing** heading with General, Members, Labels, Workflows, Plugins and Audit log.
She can see at a glance which page changes her own account and which changes the workspace.

**Why this priority**: It's the other half of the reason for the feature: the moved pages need a
home that people can find, and account and workspace must not be confused.

**Independent Test**: As a workspace Admin, a Member and a Viewer, open Settings and check the
headings, the links under each and that every page works as before.

**Acceptance Scenarios**:

1. **Given** Ana is a workspace Admin, **When** she opens Settings, **Then** the menu shows "←
   Back to Marketing", "My account" with one link, and "Workspace · Marketing" with General,
   Members, Labels, Workflows, Plugins and Audit log.
2. **Given** Bo is a Member or a Viewer, **When** Bo opens Settings, **Then** the Workspace
   heading shows Members, Labels, Workflows and Plugins only; General and Audit log are not shown.
3. **Given** any moved page, **When** a person opens it at its new address, **Then** it shows the
   same content and allows the same actions to the same roles as before this feature.
4. **Given** the Settings menu, **When** Ana clicks "← Back to Marketing", **Then** the Marketing
   Home page opens and the main sidebar returns.
5. **Given** Ana collapses the Workspace heading, **When** she reloads, **Then** it stays
   collapsed.
6. **Given** Ana is on the Labels page of Marketing in Settings, **When** she picks Sales in the
   workspace switcher, **Then** the Labels page of Sales opens.

---

### User Story 3 - Menus lead to the right Settings page (Priority: P2)

Bo clicks the avatar at the top. The menu shows Bo's name and email, "Account settings" and "Sign
out". Ana opens the workspace switcher and sees "Workspace settings" under the workspace list.

**Why this priority**: The menus are a second way in. The Settings link already makes the area
reachable.

**Independent Test**: Open each menu and follow its new item.

**Acceptance Scenarios**:

1. **Given** Bo is signed in, **When** Bo opens the account menu, **Then** it shows Bo's name and
   email, "Account settings" and "Sign out", and no theme choice and no Admin link.
2. **Given** the account menu, **When** Bo picks "Account settings", **Then** the account page
   opens in the Settings area.
3. **Given** the workspace switcher menu, **When** Ana picks "Workspace settings", **Then** the
   General page of the current workspace opens for an Admin, and the Members page for a Member or
   Viewer.
4. **Given** a person must change their password, **When** the sidebar shows, **Then** the theme
   switch is hidden, the same as the menu's theme choice is hidden today.

---

### User Story 4 - Deployment admin pages in the same Settings area (Priority: P2)

Mihai, a deployment admin, opens Settings. Below My account and the Workspace heading, he sees a
third heading for the deployment's admin pages: Workspaces, Workflows, Users, Sign-in, Email,
Files, Backups, Domains and Audit log.

**Why this priority**: Deployment admins are few, but their pages lose their old entry (the Admin
link) and need the new one.

**Independent Test**: Sign in as a deployment admin and as a normal person; compare the Settings
menus and open each deployment admin page.

**Acceptance Scenarios**:

1. **Given** Mihai is a deployment admin, **When** he opens Settings, **Then** he sees a third
   heading named **Deployment** with the nine pages listed above.
2. **Given** Bo is not a deployment admin, **When** Bo opens Settings or types a
   `/settings/deployment/…` address, **Then** Bo sees no such heading and gets the same "not
   allowed" result as for `/admin/…` today.
3. **Given** a deployment admin who belongs to no workspace, **When** he opens Settings, **Then**
   he sees My account and the deployment heading, and no Workspace heading.

---

### Edge Cases

- A person in no workspace (for example, just after an invitation was revoked): the main sidebar
  shows no Home, My tasks or Projects; Settings shows My account only (plus the deployment heading
  for deployment admins); "Back" goes to the start page.
- An archived workspace: the Workspace heading still shows; the pages stay read-only, as today.
- Switching workspace on a Workspace settings page the person can't use in the new workspace (for
  example, Audit log in a workspace where they are a Member): the first page they can use in that
  workspace's heading opens instead.
- Switching workspace on a workflow's detail page (`…/workflows/{templateId}`): the Workflows list
  of the new workspace opens, because the template belongs to the old workspace.
- An old address such as `/profile`, `/admin/users` or `/workspace/{id}/labels`: the app's
  existing "page not found" result shows.
- Links that the server writes into emails and plugin screens point to the new addresses.
- On narrow screens, the same sidebar shows in the existing drawer, Settings menu included.
- A very long workspace name in the "Workspace · {name}" heading and in "← Back to {name}": the
  name is cut with an ellipsis, and the full name shows on hover.

## Requirements *(mandatory)*

### Functional Requirements

**Main sidebar**

- **FR-001**: The top block MUST show the workspace switcher, the notification bell and the
  person's avatar, in that order on one row. The avatar opens the account menu.
- **FR-002**: Under the top row, the sidebar MUST show a search box with the "/" hint. Activating
  it MUST open the existing search palette.
- **FR-003**: The main sidebar MUST show Home and My tasks as two links with no group heading,
  then the Projects group. The Projects group keeps its current behaviour: the current project
  marked, "Add project" for Members and Admins, collapse remembered in the browser, and its own
  scroll.
- **FR-004**: The main sidebar MUST NOT show Members, Labels, Workflows, Plugins, workspace
  Settings, Audit log or an Admin link.
- **FR-005**: The main sidebar MUST show a Settings link at the bottom, above the bottom row. It
  opens the first page under the Workspace heading the person can use, or the account page if the
  person is in no workspace.
- **FR-006**: The bottom row MUST show the app version as "v{version}" on the left and a
  three-segment theme switch (Light, Dark, Auto) on the right. The switch MUST behave exactly as
  the theme choice on the account page: it applies at once and is saved to the person's account.
  It MUST be hidden while the person must change their password.
- **FR-007**: The version MUST come from one version field in the project's root package file,
  set to `0.1.0`, and be fixed into the web app when it is built.

**Settings area**

- **FR-008**: Every page under `/settings/` MUST show the Settings menu in place of the main
  sidebar's menu. The top block and the bottom row stay; the Settings link is hidden.
- **FR-009**: The Settings menu MUST show, in this order:
  1. "← Back to {workspace}", which opens that workspace's Home (or the start page if the person
     is in no workspace);
  2. a **My account** heading with one link, "Account";
  3. a **Workspace · {workspace name}** heading, if the person is in a workspace, with General,
     Members, Labels, Workflows, Plugins and Audit log;
  4. a **Deployment** heading with Workspaces, Workflows, Users, Sign-in, Email, Files,
     Backups, Domains and Audit log, for deployment admins only.
- **FR-010**: Under the Workspace heading, General and Audit log MUST show only to the workspace's
  Admins (deployment admins count as Admins everywhere). Members, Labels, Workflows and Plugins
  show to every role.
- **FR-011**: Each heading MUST collapse and expand. The collapsed state MUST be remembered in the
  browser, the same way the Projects group is.
- **FR-012**: The workspace in the Settings menu MUST be the one in the address on Workspace
  pages, and the last used workspace on the other Settings pages.
- **FR-013**: Picking a workspace in the switcher while on a Workspace settings page MUST open the
  same page for the new workspace. If the person can't use that page there, the first page they
  can use opens. A workflow's detail page goes to the new workspace's Workflows list. On the
  account page and on Deployment pages, the page stays open and only the Workspace heading follows
  the new workspace.
- **FR-014**: The page formerly named "Settings" (workspace name and auto-join) MUST be named
  "General".

**Addresses**

- **FR-015**: The pages MUST move to these addresses, and the old addresses MUST be removed with no
  redirect:

  | Page | Old address | New address |
  |---|---|---|
  | Account (profile) | `/profile` | `/settings/account` |
  | General | `/workspace/{id}/settings` | `/settings/workspace/{id}/general` |
  | Members | `/workspace/{id}/members` | `/settings/workspace/{id}/members` |
  | Labels | `/workspace/{id}/labels` | `/settings/workspace/{id}/labels` |
  | Workflows | `/workspace/{id}/workflows` | `/settings/workspace/{id}/workflows` |
  | Workflow detail | `/workspace/{id}/workflows/{templateId}` | `/settings/workspace/{id}/workflows/{templateId}` |
  | Plugins | `/workspace/{id}/plugins` | `/settings/workspace/{id}/plugins` |
  | Audit log | `/workspace/{id}/audit` | `/settings/workspace/{id}/audit` |
  | Deployment pages | `/admin`, `/admin/{page}` | `/settings/deployment/{page}` (same nine pages) |

- **FR-016**: Every link the product writes to these pages MUST use the new address. This
  includes links in the web app, in emails (for example, the digest email's link to notification
  settings) and in plugin screens and messages.
- **FR-017**: Pages that stay where they are MUST keep their addresses: Home, My tasks, projects,
  project settings, tasks, archived projects, the inbox, search, the password change page, sign-in,
  invitations, sharing and unsubscribe.

**Menus**

- **FR-018**: The account menu MUST show the person's name and email, then "Account settings"
  (opens `/settings/account`), then "Sign out". It MUST NOT show a theme choice or an Admin link.
- **FR-019**: The workspace switcher menu MUST show a "Workspace settings" item for the current
  workspace. It opens the first page under the Workspace heading the person can use.

**Behaviour that must not change**

- **FR-020**: The content, actions and permissions of every moved page MUST stay the same. The
  server MUST keep refusing what it refuses today; hiding a link is not the protection.
- **FR-021**: Keyboard use, focus order, visible focus and screen-reader names MUST meet the same
  bar as the current sidebar (WCAG 2.2 AA): every heading toggle states whether it is expanded,
  the current page is marked, and the theme switch is a labelled group with the selected segment
  announced.

### Key Entities

- **Browser sidebar state**: the remembered collapsed state of the Projects group and of each
  Settings heading. Kept in the browser only, for every workspace.
- **App version**: one version string for the whole product, set by the release owner.

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| Settings link | Everyone | Main sidebar, bottom | "Settings" |
| Back link | Everyone in Settings | Settings menu, top | "Back to {workspace}" (no workspace: "Back to your workspaces") |
| Account heading | Everyone | Settings menu | "My account" |
| Account link | Everyone | Settings menu | "Account" |
| Workspace heading | Workspace members | Settings menu | "Workspace · {workspace}" |
| Workspace pages | Workspace members | Settings menu | "General", "Members", "Labels", "Workflows", "Plugins", "Audit log" |
| Deployment heading | Deployment admins | Settings menu | "Deployment" |
| Collapse / expand | Screen-reader users | Heading toggle name | "Collapse {group}" / "Expand {group}" (existing strings) |
| Search box | Everyone | Main sidebar | "Search", with a slash key hint |
| Theme switch | Everyone | Bottom row, group label | "Theme"; icon segments named "Light", "Dark", "Auto (match this device)" (existing strings) |
| Theme save failed | The person | Next to the switch (existing message) | "We couldn't save your appearance, so it's back to how it was. Try again." (existing) |
| Version | Everyone | Bottom row | "v0.1.0" |
| Account menu | Everyone | Avatar menu | The person's name and email, then "Account settings", "Sign out" |
| Switcher item | Workspace members | Switcher menu | "Workspace settings" |
| Old address | Anyone with an old link | Existing not-found page | Existing not-found text |

No one needs a notification or an email about this change. The layout change is the message.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The main sidebar of a workspace Member shows 4 fixed links (Home, My tasks, Add
  project, Settings) plus the project list, down from 7 today (9 for a workspace Admin).
- **SC-002**: From any page, a person reaches any workspace or account settings page in at most 2
  clicks.
- **SC-003**: In a hallway test, 5 of 5 people asked "Where do you change your password?" and
  "Where do you rename the workspace?" open the right heading on the first try.
- **SC-004**: With 30 projects in a workspace, Home and My tasks stay visible without scrolling
  the sidebar on a 768 px tall window.
- **SC-005**: No old address appears in any link the product writes: zero matches in a search of
  the web app, the server's emails and the plugins.
- **SC-006**: Opening the sidebar or the Settings menu makes no new server requests beyond those
  the current sidebar makes. The feature adds no endpoint and no database query.

## Assumptions

- No deployment runs in production yet, so removing the old addresses without redirects breaks no
  one. Emails already sent with old links may point to "page not found"; that is accepted.
- The search box reuses the existing search palette; search itself doesn't change.
- The theme switch reuses the existing appearance setting; the accent colour stays on the account
  page only.
- The account page stays one page with all its current sections.
- Project settings (`/workspace/{id}/p/{key}/settings`) is a project page, not a workspace setting,
  and stays where it is.
- The archived projects page keeps its address and its current entry point.
- The product keeps its current narrow-screen drawer; the same sidebar content shows in it.
- GLOSSARY.md gains the terms for the Settings area and its headings, so the UI, docs and API use
  one word for each.
- Performance: the feature is a client-side layout change with no new endpoints. The D1 query
  budget per endpoint is unchanged (Principle X).
- Out of scope: "Add workspace" in the switcher, ⌘1–9 workspace shortcuts, splitting the account
  page, a two-state theme switch, and any change to the pages' content.
