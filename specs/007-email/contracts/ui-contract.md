# UI Contract: feature 007

Wording comes from the spec's Communication table through the catalogue. Components reuse 001's
Admin forms and 005/006 settings rows.

## Admin → Email (`/admin/email`, deployment admins)

- New entry "Email" in the Admin navigation, after "Sign-in".
- **Status line** at the top: "Off", "On", or "Not set up", with the last digest run and, when
  `recentFailures > 0`, the failures notice linking to the log below.
- **Form:** Provider (radio: Resend, Postmark), API key (password field; when one is saved, the
  placeholder says a key is saved), From name, From address, Deployment address (prefilled with
  `window.location.origin` when empty). "Save".
- **Test:** "Send test email" (enabled once saved). Result shown inline in a status region.
- **Turn on / Turn off:** one button whose label follows the state; disabled with the "Send a test
  email first" hint while `testNeeded`.
- **Delivery log:** a table (Time, Recipient, Kind, Status, Attempts, Details) with a
  status filter (All, Sent, Failed, Pending), "Load more" paging, and the retention footer.
  Details shows the provider reference or the error.

## Profile → Email digest

- A section under 006's Notifications section: radio group "Off / Daily / Weekly", the next-digest
  line, and a Time zone select (searchable list of `Intl.supportedValuesOf('timeZone')`, current
  value first).
- When `emailAvailable` is false: the explanation, with the radio group disabled.
- Saving is optimistic, as in 006.

## Notification settings (006, extended)

- Two columns, "In the app" and "Email digest", one row per type. Mentions and assignments keep
  "Always on" in the app column and get a switch in the email column.
- An email switch whose type is off in the app is disabled and labelled "Off in the app".
- When email isn't on for the deployment, the email column is hidden and the profile explanation
  covers it.

## Unsubscribe page (`/unsubscribe/$token`, no sign-in)

- Outside the app shell, like the sign-in page: the deployment name, the question, one
  "Unsubscribe from digests" button.
- After pressing: the confirmation with a "Go to your profile" link.
- Invalid token: the invalid-link message and a "Sign in" link.

## First load: time zone

- When the signed-in person's `timeZone` is null, the app saves
  `Intl.DateTimeFormat().resolvedOptions().timeZone` once, silently (FR-010).

## Accessibility

- All new controls are native or Base UI with labels; the status line and test result are
  `role="status"`; the log table has a caption; keyboard-only flows are covered by e2e.
