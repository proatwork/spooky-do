# Feature Specification: UI Foundation and Personal Appearance

**Feature Branch**: `002-ui-foundation`

**Created**: 2026-11-27

**Status**: Draft

**Input**: User description: "UI foundation and personal appearance. Replace the bare feature-001 UI with a calm, simple app shell close to Kaneo: a left sidebar holding the workspace switcher, the workspace's pages (Home, Members, Settings, Audit log), an Admin entry for deployment admins only, and the account menu at the bottom; on narrow screens the sidebar collapses into a drawer. Restyle every existing screen (sign-in, setup, invitation, password reset, onboarding, workspace home, members, workspace settings, profile, and all admin pages) with one clear heading and one primary action per page, settings laid out with labels on the left, and complete hover, focus, disabled, loading, empty and error states. Add an Appearance section to the profile page: a theme choice of Light, Dark or Auto (Auto follows the system setting and is the default), and an accent colour chosen from 8 tested presets (Blue, Indigo, Violet, Rose, Orange, Green, Teal, Graphite; no red, which is reserved for warnings and destructive buttons). Changes apply instantly without a Save button, are stored on the person's account so they follow them across devices, and are cached in the browser so pages don't flash the default colours. Accessibility follows PRODUCT.md: WCAG 2.2 AA, and AAA where practical (7:1 for body text and labels on accent-coloured buttons in both themes, 3:1 for focus rings and control borders), full keyboard use, and reduced motion when the system asks for it. Behaviour of every existing flow stays the same. No new dependencies; no custom colour picker; no compact mode."

## Clarifications

### Session 2026-11-27

- Q: What product name appears in the UI, and who can change it? → A: "PPM" by default, held in
  one place and overridable per deployment by an optional deployment setting (`APP_NAME`); code
  and package names keep the PPM namespace.
- Q: Is the theme switch also reachable outside the profile? → A: Yes. Light / Dark / Auto is in
  the account menu as well as on the profile; the accent is chosen on the profile only.
- Q: In Admin, does the sidebar swap to the admin pages or add them under the workspace pages?
  → A: It swaps. Admin is its own view listing only the admin pages, with "Back to {workspace}"
  at the top; the everyday workspace sidebar never shows admin pages.
- Q: After sign-out, does the browser keep the person's appearance or reset to the defaults? → A:
  It keeps the last appearance; the next person's own choice replaces it when they sign in.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Find my way around (Priority: P1)

Bo, a member of two workspaces, signs in and lands in the HR workspace. A sidebar on the left shows
which workspace he's in, the pages of that workspace, and his name at the bottom. He switches to
Engineering from the top of the sidebar, opens Members, then opens his profile from the account
menu. Ana, a deployment admin, sees one more entry, Admin, which takes her to the admin pages and
back. On his phone, Bo opens the same sidebar from a menu button.

**Why this priority**: every screen in this and every later feature sits inside this shell. Without
it, people can't tell where they are or get to the pages that already exist.

**Independent Test**: sign in as a member of two workspaces and as a deployment admin, and reach
every existing signed-in page from the sidebar alone, at desktop and phone widths.

**Acceptance Scenarios**:

1. **Given** Bo is a member of HR and Engineering, **When** he opens any HR page, **Then** the
   sidebar shows "HR" as the current workspace and lists Home and Members, with the current page
   marked.
2. **Given** Bo is on an HR page, **When** he opens the workspace switcher and picks Engineering,
   **Then** he lands on Engineering's Home and the sidebar now shows Engineering.
3. **Given** Bo is a workspace admin of HR, **When** he opens an HR page, **Then** the sidebar also
   lists Settings and Audit log for HR. **Given** he is only a member of Engineering, **Then**
   Engineering shows neither.
4. **Given** Ana is a deployment admin, **When** she opens the sidebar, **Then** she sees an Admin
   entry. **When** she opens it, **Then** the sidebar switches to the admin view: "Back to
   {workspace}" at the top, then Workspaces, Users, Sign-in methods, Company domains and Audit
   log, with no workspace pages. **When** she picks "Back to {workspace}", **Then** she returns
   to that workspace and its sidebar.
5. **Given** Bo is not a deployment admin, **Then** he never sees the Admin entry.
6. **Given** Bo opens the app on a phone-width screen, **Then** the sidebar is hidden behind a
   menu button. **When** he opens it and picks a page, **Then** the page opens and the sidebar
   closes.
7. **Given** Bo is in any workspace, **When** he opens the account menu at the bottom of the
   sidebar, **Then** he can open his profile, switch between Light, Dark and Auto, or sign out.
8. **Given** a link Bo bookmarked under feature 001, **When** he opens it, **Then** it opens the same
   page as before, now inside the shell.

---

### User Story 2 - Choose how the app looks for me (Priority: P1)

Bo opens his profile. The first section, Appearance, offers Light, Dark or Auto, and eight accent
colours. He picks Dark and Teal; the whole app changes at once, with no Save button. The next day
he signs in on his work laptop and the app is already dark and teal. When he reloads a page, it
never flashes white or blue before turning dark and teal.

**Why this priority**: the user asked for it directly, and it's the one visible new capability of
this feature.

**Independent Test**: change theme and accent on one device, then sign in on a second browser and
reload pages on both; the choice applies everywhere and no page shows other colours first.

**Acceptance Scenarios**:

1. **Given** Bo has never changed his appearance, **Then** the theme is Auto and the accent is
   Blue.
2. **Given** the theme is Auto, **When** his device switches between light and dark, **Then** the
   app follows within a second, without a reload.
3. **Given** Bo is on his profile, **When** he picks Dark, **Then** every part of the app turns dark
   immediately, and the choice is saved to his account.
4. **Given** Bo is on his profile, **When** he picks Teal, **Then** primary buttons, the current
   page marker in the sidebar, links and focus rings turn teal immediately, and the choice is saved
   to his account.
5. **Given** Bo chose Dark and Teal on his phone, **When** he signs in on his laptop for the first
   time, **Then** the app is dark and teal as soon as his account has loaded.
6. **Given** Bo has used the app in this browser before, **When** he opens or reloads any page,
   including the sign-in page, **Then** the first thing drawn already uses his last appearance.
7. **Given** saving his choice fails, **Then** the app goes back to his previous appearance and
   tells him it couldn't save.
8. **Given** Bo uses only the keyboard, **When** he reaches the accent choices, **Then** he can move
   between them with the arrow keys and hear each colour's name.

---

### User Story 3 - Every screen is calm, consistent and accessible (Priority: P2)

Every existing screen, from sign-in to the admin pages, has one clear heading, one obvious main
action, the same controls everywhere, and states that tell people what's happening: hover,
keyboard focus, disabled, loading, empty and error. Everyone can use all of it with a keyboard, a
screen reader, high zoom or reduced motion, and all text stays readable with every accent in both
themes.

**Why this priority**: the shell and appearance make the app feel finished only if the pages inside
match. It's P2 because every page already works; this changes how they look and feel, not what
they do.

**Independent Test**: run every feature-001 flow by keyboard only, in both themes, with each accent,
and run an automated accessibility check on every screen.

**Acceptance Scenarios**:

1. **Given** any page, **Then** it has exactly one main heading, and at most one primary-styled
   button is visible at a time on the page or in an open dialog.
2. **Given** the profile, workspace settings or an admin settings page at desktop width, **Then**
   each group shows its title and a short explanation on the left and its controls on the right.
   At phone width they stack.
3. **Given** a button that sends something to the server, **When** it's pressed, **Then** it shows
   that it's working, keeps its size, and can't be pressed twice until the server answers.
4. **Given** a list is loading, **Then** placeholder rows show where the content will appear.
   **Given** it fails to load, **Then** the error sentence appears with a way to try again.
5. **Given** any screen, theme and accent, **Then** body text and labels on accent-coloured buttons
   have at least 7:1 contrast, and focus rings and control borders at least 3:1.
6. **Given** the device asks for reduced motion, **Then** nothing on screen slides or animates;
   changes happen instantly.
7. **Given** any feature-001 flow, **When** it is done by keyboard only, **Then** it can be
   completed, with a visible focus ring at every step and a way to skip straight to the main
   content.
8. **Given** the avatar picker on the profile or setup page, **Then** choosing a file uses a button
   that looks like the other buttons and shows the chosen file's name.

---

### Edge Cases

- **No workspaces:** a person who belongs to no workspace sees the sidebar without workspace pages,
  the existing "You're not in a workspace yet" empty state, and, for deployment admins, the Admin
  entry.
- **Archived workspaces:** they stay hidden from the switcher, as in feature 001, and a person
  viewing one still sees it named as current, marked as archived.
- **Many workspaces:** with 200 workspaces, the switcher list scrolls and can be narrowed by typing
  a name.
- **Long names and translations:** long workspace names, person names and translated labels are
  shortened with an ellipsis in the sidebar, and the full text is still available on hover and to
  screen readers. Layouts tolerate text 40% longer than the English source.
- **Choice changed on another device:** if the account's appearance differs from the one this
  browser remembers, the account's choice wins once it loads, in a single change.
- **Shared computer:** after sign-out, the browser keeps the last appearance, so the sign-in page
  keeps it until someone else signs in and their own choice replaces it. Appearance isn't
  sensitive.
- **Saving fails:** the app returns to the previous choice and shows the error; nothing is retried
  silently.
- **Live access notices:** the existing notices from feature 001 (removed from a workspace, role
  changed, sessions ended) still appear, inside the new shell.
- **Drawer open on a phone:** focus stays inside the drawer; Escape, tapping outside or choosing a
  page closes it, and focus returns to the menu button.
- **Forced colours (Windows high contrast):** every control, the current page marker and the
  selected accent stay visible and usable.
- **Deployment admin in a workspace they don't belong to:** the sidebar shows that workspace as
  current, as feature 001 allows.
- **Zoom and small screens:** at 400% zoom or 320 CSS pixels wide, no page scrolls sideways.

## Requirements *(mandatory)*

### Functional Requirements

**App shell**

- **FR-001**: Every signed-in page except onboarding MUST sit inside one shared layout: a sidebar
  on the left and the page content on the right.
- **FR-002**: The top of the sidebar MUST show the current workspace and open a switcher listing
  every workspace the person can open (archived ones hidden, as in feature 001). Picking one MUST
  open that workspace's Home.
- **FR-003**: The sidebar MUST list the current workspace's pages: Home and Members for everyone,
  plus Settings and Audit log for its admins and for deployment admins. The current page MUST be
  marked by more than colour.
- **FR-004**: Deployment admins, and only they, MUST see an Admin entry. Opening it MUST switch
  the sidebar to the admin view: "Back to {workspace}" at the top (back to the workspace the
  person came from), then Workspaces, Users, Sign-in methods, Company domains and Audit log, and
  no workspace pages. Leaving Admin MUST restore the workspace sidebar.
- **FR-005**: The bottom of the sidebar MUST show the person's avatar and name and open the
  account menu with Profile, the theme switch (Light, Dark, Auto, with the current one marked) and
  Sign out. Choosing a theme there behaves exactly as on the profile (FR-018).
- **FR-006**: Below tablet width, the sidebar MUST be hidden behind a menu button and open as a
  drawer that keeps focus inside it and closes on Escape, on a tap outside it, or when a page is
  chosen.
- **FR-007**: Every URL from feature 001 MUST keep working and open the same page.
- **FR-008**: Setup, sign-in, invitation, password reset and onboarding MUST use a centred,
  single-column layout without the sidebar, showing the product name.
- **FR-008a**: The product name shown anywhere in the UI, including the browser tab title, MUST
  come from a single value: "PPM" unless the deployment sets an optional `APP_NAME`. No UI text
  may contain the name literally. Changing the setting and redeploying MUST rename it everywhere,
  signed-out pages included, without any extra database query.

**Screens**

- **FR-009**: Every page MUST have exactly one main heading. At most one primary-styled action MUST
  be visible at a time on a page or in an open dialog; other actions are secondary, and destructive
  actions use the danger style.
- **FR-010**: Settings pages (profile, workspace settings and the admin settings pages) MUST show
  each group's title and explanation on the left and its controls on the right at desktop width,
  and stack them at phone width.
- **FR-011**: Every interactive control MUST have distinct default, hover, keyboard focus, pressed
  and disabled states. Controls that send something to the server MUST also show a working state,
  keep their size and refuse a second press until the server answers.
- **FR-012**: Lists MUST show placeholder rows while loading, and the error sentence with a "Try
  again" action when loading fails.
- **FR-013**: Empty states MUST keep feature 001's wording and give the next step.
- **FR-014**: Choosing an avatar file MUST use a button styled like the other buttons that shows
  the chosen file's name.
- **FR-015**: Every feature-001 flow MUST keep its steps, rules, messages and the accessible names
  of its fields and buttons. This feature changes how screens look and where navigation sits, not
  what anything does.

**Appearance**

- **FR-016**: The profile page MUST open with an Appearance section offering a theme (Light, Dark,
  Auto) and an accent (Blue, Indigo, Violet, Rose, Orange, Green, Teal, Graphite).
- **FR-017**: A person who hasn't chosen MUST get Auto and Blue. Auto MUST follow the device's light
  or dark setting, including changes while the app is open.
- **FR-018**: Picking a theme or accent MUST apply to the whole app immediately, with no Save
  button, and save the choice to the person's account. If saving fails, the app MUST return to the
  previous choice and say so.
- **FR-019**: After signing in on any device, the account's appearance MUST apply.
- **FR-020**: The browser MUST remember the last appearance used in it, so the first paint of any
  page, including the signed-out pages, already uses it. If the account's choice differs, it MUST
  replace the remembered one once the account loads. Signing out MUST NOT clear it.
- **FR-021**: The accent MUST be used only for primary actions, the current selection, links and
  focus rings, never for decoration. Red MUST NOT be an accent; it stays reserved for warnings and
  destructive actions.
- **FR-022**: Each accent choice MUST show its name as text next to its swatch, mark the selected
  one by more than colour, and work as a single group operated with the arrow keys.
- **FR-023**: The server MUST accept only the three themes and the eight accents, and a person MUST
  be able to change only their own appearance.

**Accessibility**

- **FR-024**: In both themes and with every accent, body text and labels on accent-coloured buttons
  MUST reach 7:1 contrast; secondary text at least 4.5:1, aiming for 7:1 where it stays readable as
  secondary; focus rings and control borders at least 3:1 against what's next to them.
- **FR-025**: Everything MUST be usable by keyboard, in a logical order, with a visible focus ring
  and a "Skip to content" link on every page with a sidebar.
- **FR-026**: When the device asks for reduced motion, nothing MUST slide or animate.
- **FR-027**: Pages MUST stay usable in forced-colours mode, and no state MUST be shown by colour
  alone.
- **FR-028**: Clickable targets MUST be at least 24 by 24 CSS pixels.
- **FR-029**: All new text MUST come from the translation catalogue and use `GLOSSARY.md` terms.

### Key Entities

- **Appearance preference**: belongs to one person's account. Theme: Light, Dark or Auto (default
  Auto). Accent: one of the eight presets (default Blue). Changed only by that person.
- **Remembered appearance**: the copy a browser keeps of the last appearance shown in it, used only
  to draw pages before the account has loaded. It isn't data of record.

### Performance and Query Budget *(constitution Principle X)*

- Reading the appearance MUST add no database queries: it travels with the account data the app
  already loads.
- Saving an appearance change MUST use at most 3 database queries.
- Moving between pages in the shell MUST NOT reload the person's workspace list; the shell makes
  no more server requests per navigation than feature 001 did.
- The switcher MUST stay usable with 200 workspaces.

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| Appearance section | The person | Section on the profile | Title "Appearance". Explanation: "How {appName} looks for you, on every device you sign in to." |
| Product name | Everyone | Signed-out page header and browser tab title | "{appName}" (PPM unless the deployment sets `APP_NAME`) |
| Theme choices | The person | Choice labels on the profile and in the account menu | "Light", "Dark", "Auto (match this device)"; the menu group is titled "Theme" |
| Accent choices | The person | Swatch labels | "Blue", "Indigo", "Violet", "Rose", "Orange", "Green", "Teal", "Graphite" |
| Appearance changed | The person | The app changes at once; no message | None |
| Appearance couldn't be saved | The person | Inline error in the Appearance section | "We couldn't save your appearance, so it's back to how it was. Try again." |
| Sidebar on a phone | The person | Button labels | "Open menu", "Close menu" |
| Back from admin | Deployment admin | Sidebar link | "Back to {workspace}", or "Back to your workspaces" when there isn't one |
| Skip link | Keyboard users | First focusable link | "Skip to content" |
| List failed to load | The person | Inline, in place of the list | The existing error sentence, plus a "Try again" button |
| Chosen avatar file | The person | Next to the file button | Button "Choose image"; then the file's name, or "No image chosen" |

All other wording stays exactly as in feature 001.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For all 8 accents in both themes (16 combinations), every text and control pairing
  meets the contrast levels in FR-024 (100%, checked automatically).
- **SC-002**: Every screen has zero violations in an automated WCAG 2.2 AA accessibility check, in
  both themes.
- **SC-003**: Every feature-001 flow can be completed by keyboard alone.
- **SC-004**: In a browser that has shown the app before, no page ever draws a frame in colours
  other than the person's last appearance (verified by tests).
- **SC-005**: An appearance change is visible within 0.1 seconds of choosing it, and applies on
  another device on the next sign-in or page load.
- **SC-006**: Every feature-001 behaviour test still passes, changed only where a test depended on
  the old page layout rather than on behaviour.
- **SC-007**: From any workspace page, any other existing page is at most 2 clicks or taps away,
  and no page scrolls sideways at 320 CSS pixels wide.

## Assumptions

- **Defaults:** Auto and Blue, matching today's accent.
- **Product name:** `APP_NAME` is an operator setting, like the setup code, not an in-app admin
  setting. The API documentation title keeps "PPM".
- **Theme lives on the account too:** the description says both choices follow the person across
  devices, so the theme is stored on the account, not only in the browser.
- **No per-workspace or company colours:** the accent is personal. A deployment-wide or
  per-workspace accent is out of scope.
- **Tablet width** is the point where the sidebar becomes a drawer; the plan fixes the exact value.
  Above it the sidebar is always shown; collapsing it on desktop is out of scope.
- **Icons:** the few needed (menu, check mark, chevrons, sun and moon) are drawn in-house, since no
  new dependencies are allowed.
- **Signed-out pages** use the browser's remembered appearance, or the defaults in a new browser.
- **Out of scope:** a custom colour picker, compact mode, keyboard shortcuts, a command palette,
  per-workspace colours, printing styles, and screens from later features (they'll be built inside
  this shell).
- **Reference:** the look follows PRODUCT.md: calm and plain like Kaneo, nothing like Jira.
