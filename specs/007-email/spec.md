# Feature Specification: Email Digests

**Feature Branch**: `007-email`

**Created**: 2026-11-29

**Status**: Draft

**Input**: User description: "Email digests of in-app notifications. Each person chooses, in their profile, how often they get a digest email: off, daily or weekly (default: daily). Daily digests go out at 08:00 and weekly ones on Monday at 08:00 in the person's time zone (taken from their browser on first sign-in, editable in the profile). A digest lists the person's notifications that were still unread when it's built and that arrived since their previous digest, grouped by workspace and task, newest first, each with who did what and a link that opens the exact comment or change (the 006 deep link); long digests show the first 50 entries and "and N more" with a link to the inbox. Nothing is sent when there's nothing new. Digests respect access and settings exactly like the inbox: notifications hidden by removal or turned-off types never appear. Sending: through an HTTP email API that the deployment admin configures in Admin (provider Resend or Postmark at launch, behind the existing email port so more can be added), with a write-only API key encrypted at rest like the 001 provider secrets, a From name and address, a test email before enabling, and enable/disable. When email isn't configured, the digest setting explains that the deployment doesn't send email and nothing is queued. Every digest has a one-click unsubscribe (List-Unsubscribe and List-Unsubscribe-Post headers plus a link in the body) that turns that person's digests off without signing in, via a signed token. Failed sends retry with backoff; after the last retry the delivery is logged as failed. Delivery log: each email attempt (recipient, kind, status sent/failed, provider message ID, error, time) is visible to deployment admins in Admin, kept 30 days, then deleted by the scheduled cleanup (resolves the constitution follow-up for delivery-log retention). Out of scope: immediate per-notification emails, account emails (password reset, invitations, verification — a later feature), bounce/complaint webhooks, reply-by-email, custom email templates, Slack/Teams (012), browser push. Decisions already made by the owner (record in Clarifications): HTTP email API configured by the admin (not Cloudflare Email Sending); digest-only, daily or weekly by choice; notifications only, no account emails; delivery logs kept 30 days; one-click unsubscribe; branch 007-email stacked on 006-notifications (no main branch, no remote)."

## Clarifications

### Decisions made by the owner (2026-11-29)

- **Provider:** an HTTP email API that the deployment admin configures in the app, with Resend and
  Postmark at launch. Not Cloudflare email (the constitution forbids it) and not SMTP for now.
- **Digest only:** email carries daily or weekly digests, chosen by each person. No email is sent
  the moment something happens, not even for mentions and assignments.
- **Notifications only:** account emails (password reset, invitation links, email verification)
  stay as they are; a later feature switches them on once a sender exists.
- **Delivery logs are kept for 30 days**, then deleted by the scheduled cleanup. This settles the
  constitution's follow-up for delivery-log retention (Principle XIII).
- **One-click unsubscribe** in every digest.
- **Branch:** `007-email`, stacked on `006-notifications`. The repository has no `main` branch and
  no remote yet.

### Decisions made while specifying (2026-11-29)

- **Email is chosen per event type.** The constitution (XIII) lets each person choose, per event
  type, how they hear about it. Notification settings gain an "Email digest" column beside 006's
  "In the app" column, for every type including mentions and assignments, all on by default. A
  type that is off in the app produces no notification, so it can't be in a digest either.
- **A digest covers its period, not "since the previous email".** A daily digest covers the 24
  hours before it's built, a weekly one the 7 days before. A notification appears if it was updated
  in that period and is still unread when the digest is built. This keeps the first digest after
  turning digests on, or after a quiet week, from reaching back further than its period.
- **The time zone is stored on the profile.** The app shows times in the browser's time zone
  today but doesn't store it. From this feature on, the browser's time zone is saved the first time
  a person opens the app, and they can change it in the profile. Until then, digests use UTC.
- **The deployment's address is part of the email setup.** Links in an email need the address
  people open the app at. The admin enters it when setting up email, prefilled with the address
  they're using.
- **A test email must succeed before email can be turned on**, and again after the API key, the
  provider or the From address changes.
- **The body link opens a page with one button.** The unsubscribe header acts in one click as mail
  apps expect, but the link in the body opens a page with a single "Unsubscribe" button, because
  mail scanners open links on their own and mustn't unsubscribe people.
- **Permanent refusals aren't retried.** When the provider says an address or the setup is wrong,
  the delivery fails at once; only temporary failures (timeouts, rate limits, provider errors) are
  retried.
- **Deactivated people and people in no workspace get no digest.**

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Catch up on what I missed by email (Priority: P1)

Bo doesn't open the app every day. Each morning at 08:00 his time he gets one email listing the
notifications he hasn't read yet, grouped by workspace and task, with links straight to each
comment or change. On a quiet day he gets nothing.

**Why this priority**: this is the feature. Without it, people who aren't in the app miss mentions
and assignments.

**Independent Test**: with email set up, give Bo unread notifications, move the clock to 08:00 in
his time zone, and check the email he receives and where its links lead.

**Acceptance Scenarios**:

1. **Given** Bo has a daily digest and 3 unread notifications from the last 24 hours, **When** it's
   08:00 in his time zone, **Then** he receives one email listing the 3 notifications with the same
   wording as the inbox, grouped by workspace and task, newest first.
2. **Given** a digest entry, **When** Bo opens its link and signs in if needed, **Then** the task
   opens with the comment or change highlighted, as from the inbox.
3. **Given** Bo read 2 of the 3 notifications in the app before 08:00, **When** the digest is built,
   **Then** it lists only the remaining one.
4. **Given** Bo has no unread notifications from the period, **When** it's 08:00, **Then** no email is
   sent and nothing is logged for him.
5. **Given** Bo has 80 unread notifications in the period, **When** the digest is built, **Then** it
   lists the newest 50 and says "and 30 more" with a link to the inbox.
6. **Given** Bo chose weekly, **When** it's Monday 08:00 in his time zone, **Then** he receives one
   digest covering the past 7 days, and none on other days.
7. **Given** Bo was removed from a workspace, **When** his digest is built, **Then** it contains
   nothing from that workspace.
8. **Given** Bo belongs to two workspaces, **When** his digest is built, **Then** both appear in one
   email, each under its name.

---

### User Story 2 - Set up email for the deployment (Priority: P1)

Ana, the deployment admin, opens Admin → Email, picks Resend, pastes an API key, enters the From
name and address and the deployment's address, sends herself a test email, and turns email on.

**Why this priority**: no digest can be sent until email is set up.

**Independent Test**: configure a provider with a test key, send the test email, enable, and check
that people's digest settings become available.

**Acceptance Scenarios**:

1. **Given** email isn't set up, **When** Ana opens Admin → Email, **Then** she sees that the
   deployment doesn't send email, and a form for the provider, API key, From name, From address and
   the deployment's address (prefilled with the address she's using).
2. **Given** she saved the form, **When** she sends a test email, **Then** an email arrives at her own
   address and the page says it was sent; if the provider refuses, the page shows the provider's
   reason and what to check.
3. **Given** the test hasn't succeeded since the last change to the provider, key or From address,
   **When** she tries to turn email on, **Then** she can't, and the page says to send a test first.
4. **Given** the key is saved, **When** anyone views the form again, **Then** the key isn't shown; the
   page only says a key is saved and offers to replace it.
5. **Given** email is on, **When** Ana turns it off, **Then** no more digests are built or sent until
   it's back on, and digests already waiting aren't sent.
6. **Given** any change to the email setup, **When** it's saved, **Then** the audit log records who
   changed what (never the key itself).
7. **Given** a workspace admin who isn't a deployment admin, **When** they look for email setup,
   **Then** it isn't there and its endpoints refuse them.

---

### User Story 3 - Choose how often and about what (Priority: P2)

Cy wants a weekly digest without comment notifications. In the profile she chooses "Weekly",
checks her time zone, and in Notification settings unticks "Comments" in the Email digest column.

**Why this priority**: the defaults suit most people; choice matters once the email arrives.

**Independent Test**: change frequency, time zone and per-type email choices, then check which
digests are sent and what they contain.

**Acceptance Scenarios**:

1. **Given** a new or existing person, **When** they first look, **Then** their digest is daily and
   every type is on in the Email digest column.
2. **Given** Cy chooses Off, Daily or Weekly, **When** she saves, **Then** the next digest follows the
   choice, and the profile says when it will arrive ("Next digest: Monday at 08:00").
3. **Given** Cy changes her time zone, **When** the next digest is due, **Then** it's sent at 08:00 in
   the new time zone, and she doesn't get two digests or skip one for the change.
4. **Given** Cy turns off "Comments" for email, **When** her digest is built, **Then** it leaves out
   comment notifications, which still appear in her inbox.
5. **Given** a type is off in the app, **When** Cy looks at its Email digest box, **Then** it's
   unavailable and says the type is off in the app.
6. **Given** email isn't set up for the deployment, **When** Cy opens the digest setting, **Then** it
   says the deployment doesn't send email, shows her choice greyed out, and nothing is queued.

---

### User Story 4 - Unsubscribe in one click (Priority: P2)

Dee doesn't want digests. Her mail app shows "Unsubscribe" beside the sender; one click stops
them. From the link at the bottom of the email, she lands on a page with one button.

**Why this priority**: mail providers expect it, and people who can't stop email mark it as spam.

**Independent Test**: use the header action and the body link on a real digest, without signing
in, and check the setting changed.

**Acceptance Scenarios**:

1. **Given** a digest, **When** Dee's mail app uses its one-click unsubscribe, **Then** her digests turn
   off without her signing in.
2. **Given** a digest, **When** Dee opens the link at the bottom, **Then** a page names the deployment
   and offers one "Unsubscribe from digests" button; nothing changes until she presses it.
3. **Given** she pressed it, **When** the page answers, **Then** it confirms and says she can turn
   digests back on in her profile, with a link there.
4. **Given** a link that was tampered with, **When** it's used, **Then** nothing changes and the page
   says the link isn't valid and how to change the setting in the profile.
5. **Given** a link from an old digest, **When** it's used after Dee turned digests back on, **Then** it
   turns them off again (links don't expire).

---

### User Story 5 - See what was sent and what failed (Priority: P3)

Ana wants to know whether digests go out. Admin → Email shows the delivery log: each email,
whom it went to, whether it was sent or failed, and why.

**Why this priority**: needed to diagnose a broken setup, not for day-to-day use.

**Independent Test**: send digests with a provider that accepts some and refuses others, then read
the log.

**Acceptance Scenarios**:

1. **Given** digests were sent, **When** Ana opens the delivery log, **Then** she sees each email
   newest first, with the recipient, the kind (digest or test), the status, the provider's message
   reference and the time.
2. **Given** the provider was briefly unavailable, **When** a send fails, **Then** it's retried with
   growing waits, and the log shows the attempts and the final result.
3. **Given** the provider refused an address, **When** the send fails, **Then** it isn't retried, and
   the log shows "Failed" with the provider's reason.
4. **Given** log entries older than 30 days, **When** the daily cleanup runs, **Then** they're deleted.
5. **Given** many entries, **When** Ana filters by "Failed", **Then** only failures show, paged.

---

### Edge Cases

- **Email turned off mid-run:** digests not yet sent are dropped and not logged as failures;
  nothing piles up to go out when email returns.
- **Setup changed mid-run:** each email uses the setup in place when it's sent.
- **Clock changes (daylight saving):** a digest goes out at 08:00 local time on the day the clock
  changes; nobody gets two or none that day.
- **Times that don't exist or repeat:** if 08:00 doesn't exist locally, the digest goes out at the
  next valid time; if it occurs twice, only once.
- **A person signs up just before 08:00:** their first digest covers only notifications they
  received, which by 006's rules start after they joined.
- **A notification is read while the digest is being built:** it may still appear; the email never
  changes its read state.
- **A notification is merged after being listed:** the next digest lists it again only if it was
  updated after the previous digest's period ended and is still unread.
- **Email address changes:** the next digest goes to the new address.
- **Deactivated or removed from every workspace:** no digest.
- **A deleted comment:** the entry says "Comment deleted" without its text, as in the inbox.
- **A task's title changes:** the digest shows the title when it's built.
- **Very long titles or comment lines:** shortened with an ellipsis, as in the inbox.
- **The provider rate-limits a large run:** the remaining emails wait and retry; the run doesn't
  fail as a whole.
- **Duplicate runs:** a person never receives the same digest twice, even if the scheduled job runs
  twice or a send is retried after the provider accepted it.
- **Provider key revoked:** sends fail with the provider's reason in the log; the Admin page shows
  that the last sends failed and suggests sending a test.
- **No deployment address yet:** email can't be turned on until it's set.
- **A person's language:** digests use the same catalogue as the app.

## Requirements *(mandatory)*

### Functional Requirements

**Email setup (deployment admins)**

- **FR-001**: Deployment admins MUST be able to set up email in Admin: the provider (Resend or
  Postmark), its API key, the From name, the From address and the deployment's address.
- **FR-002**: The API key MUST be write-only: stored encrypted, never returned by any request or
  shown on any screen, and replaceable.
- **FR-003**: Admins MUST be able to send a test email to their own address. The result, success
  or the provider's reason for refusing, MUST be shown and logged.
- **FR-004**: Email MUST NOT be turned on until a test has succeeded since the last change to the
  provider, the key or the From address, and the deployment's address is set.
- **FR-005**: Admins MUST be able to turn email off and on. While it's off, no digest is built,
  queued or sent.
- **FR-006**: Every change to the email setup MUST be recorded in the audit log, without the key.
- **FR-007**: Only deployment admins MAY read or change the email setup or the delivery log.
- **FR-008**: Adding another provider later MUST NOT change how digests are built or logged.

**Digest settings (each person)**

- **FR-009**: Each person MUST be able to choose Off, Daily or Weekly for their digest; the default
  is Daily.
- **FR-010**: Each person MUST have a time zone, saved from their browser the first time they open
  the app after this feature, and changeable in the profile. Until it's saved, UTC applies.
- **FR-011**: Notification settings MUST show an "Email digest" choice per type, beside the "In the
  app" choice from 006, for every type including mentions and assignments; all are on by default.
  An email choice for a type that's off in the app MUST be unavailable and say why.
- **FR-012**: When email isn't on for the deployment, the digest setting MUST say so, and no digest
  is built for anyone.
- **FR-013**: The profile MUST show when the next digest is due, or that digests are off.

**Building and sending digests**

- **FR-014**: A daily digest MUST be sent at 08:00 in the person's time zone; a weekly digest at
  08:00 on Monday. Sending MAY lag the scheduled time by up to 15 minutes.
- **FR-015**: A digest MUST list the person's notifications that were updated in its period (the
  previous 24 hours, or 7 days for weekly), are unread when it's built, belong to a workspace they
  are still a member of, and are of a type they have on for email.
- **FR-016**: Entries MUST be grouped by workspace, then by task (the task's reference and title),
  newest first, each worded as in the inbox (006 Communication), with the first line of the comment
  where there is one, and "Comment deleted" when the comment is gone.
- **FR-017**: Each entry MUST link to the exact comment or change, as the inbox does; the link
  passes through sign-in when needed.
- **FR-018**: A digest MUST list at most 50 entries; when there are more, it MUST say how many more
  and link to the inbox.
- **FR-019**: No email MUST be sent when a digest would be empty.
- **FR-020**: Each digest MUST have a plain-text part and a formatted part with the same content,
  readable without images, and MUST name the deployment (its app name) as the sender.
- **FR-021**: Building or sending a digest MUST NOT change any notification's read state.
- **FR-022**: Each person MUST receive at most one digest per period, even when a run repeats or a
  send is retried.
- **FR-023**: Deactivated people and people who belong to no workspace MUST NOT receive digests.

**Unsubscribe**

- **FR-024**: Every digest MUST carry one-click unsubscribe headers that turn the person's digests
  off without signing in.
- **FR-025**: Every digest MUST end with a link to an unsubscribe page that changes nothing until
  the person presses its one button.
- **FR-026**: Unsubscribe links MUST be signed for one person, MUST NOT reveal who the person is to
  anyone else, MUST NOT expire, and MUST do nothing when tampered with.
- **FR-027**: After unsubscribing, the page MUST confirm and link to the profile to turn digests
  back on.

**Delivery and the log**

- **FR-028**: A send that fails for a temporary reason (timeout, rate limit, provider error) MUST be
  retried with growing waits, up to 5 attempts in all within about an hour.
- **FR-029**: A send the provider refuses for good (bad address, bad key, rejected sender) MUST NOT
  be retried.
- **FR-030**: Every email attempt MUST be logged: recipient, kind (digest or test), status (sent or
  failed), the provider's message reference, the error when it failed, the attempt count and the
  time.
- **FR-031**: Deployment admins MUST be able to list the log newest first, filter it by status, and
  page through it.
- **FR-032**: Log entries MUST be deleted 30 days after they were written, by the scheduled cleanup.
- **FR-033**: Admin → Email MUST show when the last digest run happened and whether its last sends
  failed.

**Data and privacy**

- **FR-034**: Email addresses, digest contents and API keys MUST NOT appear in application logs,
  error reports or URLs.
- **FR-035**: The provider MUST receive only what each email needs: the recipient, the From
  address, the subject, the body and the unsubscribe headers.

### Key Entities

- **Email setup**: the deployment's one email configuration: provider, encrypted API key, From
  name and address, the deployment's address, whether it's on, and when a test last succeeded.
- **Digest preference**: one person's frequency (off, daily, weekly), time zone, and when their
  last digest was sent.
- **Notification settings** (006): gain an email choice per type beside the in-app one.
- **Delivery log entry**: one email attempt: recipient, kind, status, provider reference, error,
  attempts, time. Kept 30 days.
- **Notification** (006): the source of every digest entry; unchanged.

## Performance and Query Budget *(constitution Principle X)*

Defined size: as in feature 006 (5,000 notifications per person within 30 days), plus 5,000
people with digests on in one deployment, all in the same time zone.

- At the defined size, every digest due at 08:00 MUST be sent by 08:15, within the provider's rate
  limits.
- Building one digest MUST stay within one job's limits at the defined size (5,000 notifications
  scanned, 50 listed).
- Saving a digest setting MUST show at once (0.1 seconds) and be saved within 1 second.
- The scheduled run MUST NOT slow requests: digests are built and sent by background jobs.
- Database queries per request (session lookup included):

| Request | Budget |
|---|---|
| Read or change digest settings | 3 |
| Read or change notification settings (with email) | 3 (unchanged from 006) |
| Unsubscribe (page or one-click) | 2 |
| Read email setup | 3 |
| Change email setup, turn on or off | 4 |
| Send a test email | 4, plus the provider call |
| One page of the delivery log | 3 |

The session and access checks take 2 of each budget (feature 001); unsubscribe has no session and
uses its signed link instead.

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| Daily digest | The person | Email subject | "{count} updates in {appName} since yesterday" (singular: "1 update in {appName} since yesterday") |
| Weekly digest | The person | Email subject | "{count} updates in {appName} this week" |
| Digest opening line | The person | Email body | "Here's what you haven't read yet." |
| Digest entries | The person | Email body | The inbox's sentences (006 Communication), grouped under the workspace name and the task's reference and title |
| More than 50 | The person | Email body | "And {count} more. Open your inbox" (link) |
| Digest footer | The person | Email body | "You get this {daily/weekly} digest because it's on in your profile. Change how often or what it includes in your profile, or unsubscribe." |
| Unsubscribe page | The person | Page | "Stop digest emails from {appName}?" Button: "Unsubscribe from digests" |
| Unsubscribed | The person | Page | "You won't get digest emails any more. You can turn them back on in your profile." |
| Bad unsubscribe link | The person | Page | "This unsubscribe link isn't valid. Sign in and change your digest in your profile." |
| Digest setting | Everyone | Profile | "Email digest: Off, Daily, Weekly. Daily digests arrive at 08:00 and weekly ones on Monday at 08:00, in your time zone." Next: "Next digest: {day} at 08:00" |
| Email not set up | Everyone | Profile | "This deployment doesn't send email yet, so there are no digests. An admin can set up email." |
| Email column | Everyone | Notification settings | Column headings "In the app" and "Email digest"; when off in the app: "Off in the app" |
| Time zone | Everyone | Profile | "Time zone" with the detected zone; hint: "Your digest arrives at 08:00 in this time zone." |
| Email setup | Deployment admins | Admin → Email | "Send notification digests by email through Resend or Postmark." Key saved: "A key is saved. Paste a new one to replace it." |
| Test sent | Deployment admins | Admin → Email | "Test email sent to {email}. Check your inbox." |
| Test failed | Deployment admins | Admin → Email | "The test email wasn't sent: {provider reason}. Check the API key and that the From address is verified with {provider}." |
| Can't turn on | Deployment admins | Admin → Email | "Send a test email first. Changing the provider, key or From address needs a new test." |
| Recent failures | Deployment admins | Admin → Email | "The last {count} emails failed. See the delivery log." |
| Delivery log empty | Deployment admins | Admin → Email | "No emails sent in the last 30 days." |
| Log retention | Deployment admins | Delivery log footer | "Delivery records are kept for 30 days." |
| Couldn't save | The person | Toast | "We couldn't save that. Check your connection and try again." |

All other wording follows `GLOSSARY.md`. New terms: Digest, Email setup, Delivery log.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: At the defined size, everyone whose digest is due at 08:00 receives it by 08:15
  their time.
- **SC-002**: A digest entry leads to the exact comment or change in one click (plus sign-in if
  needed).
- **SC-003**: Nobody receives an empty digest, a second digest for the same period, or an entry
  from a workspace they've left or a type they turned off for email.
- **SC-004**: Unsubscribing takes one click from the mail app, or one click on the page from the
  body link, without signing in.
- **SC-005**: A deployment admin sets up email, from opening Admin → Email to a successful test, in
  under 3 minutes.
- **SC-006**: No request reveals an API key, and no one but a deployment admin can read the email
  setup or the delivery log (verified by automated tests across every endpoint).
- **SC-007**: No delivery log entry is older than 30 days plus one cleanup interval.
- **SC-008**: Every new screen can be used by keyboard alone and passes the automated WCAG 2.2 AA
  check in both themes; digests read correctly as plain text.

## Assumptions

- **Builds on 006:** notifications, their wording, read states, per-type settings and deep links
  come from feature 006; a digest is a view of the inbox sent by email.
- **Builds on 001:** encrypted secrets, the audit log and Admin come from feature 001.
- **The email address on the account is the one to use.** Addresses come from invitations, sign-in
  providers or admins, as in feature 001; this feature doesn't verify them.
- **The From address is verified with the provider** by the admin, outside the app; the test email
  shows when it isn't.
- **08:00 is fixed** for now; choosing the hour or the weekday is a later improvement.
- **The scheduled job runs often enough** (at least every 15 minutes) to catch each time zone's
  08:00.
- **English only** for now, through the catalogue like the rest of the app.
- **No bounce or complaint handling:** addresses the provider stops accepting show up as failures in
  the log; webhooks that switch them off automatically are a later feature.
- **Out of scope:** immediate per-notification emails, account emails, reply-by-email, custom
  templates, SMTP, Slack and Teams (012), browser push.
