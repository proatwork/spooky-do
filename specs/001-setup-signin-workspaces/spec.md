# Feature Specification: Deployment Setup, Sign-In, and Workspaces

**Feature Branch**: `001-setup-signin-workspaces`

**Created**: 2026-11-27

**Status**: Draft

**Input**: User description: "Deployment setup, sign-in, and workspaces: from a freshly deployed,
locked instance to people signed in and working in the right workspaces with the right roles."

## Clarifications

### Session 2026-11-27

- Q: Which roles should a workspace have? → A: Admin, Member and Viewer. A Viewer sees everything in the workspace but can't create, edit or comment.
- Q: Should deployment admins be able to see what's inside every workspace, or only manage workspaces from outside? → A: Full access. A deployment admin has Admin rights in every workspace.
- Q: Who should be able to invite people to a workspace? → A: Admins only, meaning workspace admins and deployment admins.
- Q: When someone leaves the company, should admins only deactivate their account, or also delete it? → A: Deactivate only. Accounts are never deleted.

### Session 2026-11-27 (grilling)

- Q: How is the setup code created? → A: The operator sets it as a deployment secret. Nothing is printed. Regenerating means setting a new secret.
- Q: Can a workspace restrict which sign-in methods it accepts? → A: No. Sign-in methods are set once, for the whole deployment.
- Q: Where are allowed email domains set? → A: Once, as company domains, by the deployment admin. Each workspace only decides whether those people auto-join, and with which role.
- Q: Must the account that accepts an invitation match the invited email? → A: No. An invitation can be accepted with any Google or Microsoft account, unless "Require company email domains" is on. That setting covers the whole deployment and is off by default.
- Q: What happens when domain enforcement is switched on while outside accounts exist? → A: The admin first sees the affected accounts. They're then blocked from signing in, and outside invitations are refused. Switching it off restores access. There are no per-person exceptions.
- Q: When can a provider sign-in link to an existing account? → A: Only when the provider marks the email as verified. Otherwise the person signs in with their password and connects the provider from their profile.
- Q: Should open screens lock within 5 seconds of losing access? → A: Yes. The live connection is built in this feature.
- Q: What are the password rules and lockout? → A: At least 12 characters, no complexity rules and no expiry. 5 failed attempts block that account from that network address for 15 minutes.
- Q: What does registration ask for? → A: Name (required), password, and an optional avatar upload. The email is fixed. Position is added on the profile later.
- Q: Who sees the audit log? → A: Deployment admins see everything. Workspace admins see entries about their own workspace.
- Q: What does archiving a workspace do? → A: It becomes read-only and hidden from the switcher. Only deployment admins can archive or restore one. There's no permanent delete.
- Q: Is there onboarding? → A: Yes, for the first admin: create the first workspace, then invite colleagues, then done. Invited people skip it.
- Q: When does a password account's email count as verified, while this feature can't send email? → A: When the account was created by claiming the deployment or by accepting an invitation, because that email is fixed and was chosen by an admin.
- Q: Should a removed member who wasn't online be told at their next sign-in? → A: No. Only screens open at the time of removal show the notice. Otherwise the workspace simply disappears from their switcher.
- Q: How does a deployment admin make an existing person a workspace admin? → A: Deployment admins can add any existing user to a workspace directly with any role, effective immediately. Invitations remain for people without an account.
- Q: Does auto-join work only through Google or Microsoft in this feature? → A: Yes. Only Google, or Microsoft from the company tenant. Password self-registration with email confirmation comes with the email feature.
- Q: Can a deployment admin turn off email-and-password sign-in? → A: No. Email and password is always on in this feature. Only Google and Microsoft can be enabled or disabled.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Claim a fresh deployment (Priority: P1)

A company has just deployed the tool. While deploying, the operator set a one-time setup code
as a deployment secret. Opening the tool shows only a setup screen. The operator enters the
code and creates the first account (name, email, password and an optional avatar), and that
account becomes the deployment admin. A short onboarding follows: create the first workspace,
then invite colleagues, then done. From then on the code is useless and the setup screen never
appears again.

**Why this priority**: until a deployment is claimed it's unusable. It's also the moment a
stranger could take over, so it has to be both first and safe.

**Independent Test**: deploy a fresh instance with a setup code, claim it, complete onboarding,
and confirm that the setup screen and the code are both gone.

**Acceptance Scenarios**:

1. **Given** a fresh, unclaimed deployment, **When** anyone opens it, **Then** they see only the
   setup screen. No sign-in or sign-up page is reachable.
2. **Given** the setup screen, **When** someone enters a wrong code, **Then** no account is
   created and they're told the code is invalid.
3. **Given** the setup screen, **When** someone enters the correct code plus a name, valid email
   and password, **Then** that account is created as the deployment admin, signed in, and taken
   to onboarding: create the first workspace, then invite colleagues, then done. Each step can be
   skipped.
4. **Given** a claimed deployment, **When** anyone reuses the old code or visits the setup
   address, **Then** they're sent to the normal sign-in page and no account is created.
5. **Given** an unclaimed deployment whose code was lost, **When** an operator with deploy access
   sets a new setup secret, **Then** the new code works and the old one stops working. This can't
   be done from the web UI.
6. **Given** a deployment with no setup secret set, **When** anyone opens it, **Then** the setup
   screen explains that a setup code has to be set at deployment, with a link to the setup docs.
   No account can be created.

---

### User Story 2 - Sign in and out with email and password (Priority: P1)

People sign in with their email and password. Sign-up is closed: there's no public "create
account" page. People stay signed in across browser restarts until they sign out, their
session expires, or an admin ends their sessions.

**Why this priority**: every other story needs people to be able to get in and out.

**Independent Test**: with an existing account, sign in, restart the browser, confirm the
person is still signed in, sign out, and confirm protected pages need sign-in again.

**Acceptance Scenarios**:

1. **Given** an existing account, **When** the person enters the right email and password,
   **Then** they're signed in and land in their last-used workspace, or their only workspace.
2. **Given** a wrong email or password, **When** they try to sign in, **Then** they see the
   same generic error either way, which doesn't reveal whether the email exists.
3. **Given** 5 failed attempts for an account from one network address, **When** a 6th is made
   within 15 minutes, **Then** it's blocked with a message saying how long to wait. The same
   account can still sign in from other network addresses.
4. **Given** a signed-in person, **When** they sign out, **Then** that session ends immediately
   on that device.
5. **Given** anyone on a running deployment, **When** they look for a way to create an account,
   **Then** none exists unless they hold an invitation, or their company email domain
   auto-joins a workspace (User Story 5).

---

### User Story 3 - Create workspaces and invite people (Priority: P1)

The deployment admin creates workspaces (e.g. "Engineering", "HR") and appoints workspace
admins. A workspace admin invites people by email and picks a role for each. An invitee opens
the invitation link, sets a password (or uses an enabled provider), and lands in that
workspace. Invitations expire, and can be resent or revoked.

**Why this priority**: invitations are how anyone except the first admin gets in.

**Independent Test**: as deployment admin, create a workspace, invite a colleague, accept the
invitation in another browser, and confirm the colleague sees that workspace and nothing else.

**Acceptance Scenarios**:

1. **Given** a deployment admin, **When** they create a workspace and name a workspace admin,
   **Then** that workspace admin can manage the workspace's members.
2. **Given** a workspace admin, **When** they invite an email with a role, **Then** an
   invitation is created. If email sending is configured it goes out by email. If not, a
   copyable invitation link is shown to the admin.
3. **Given** a valid invitation, **When** the invitee opens the link, **Then** the registration
   form asks for name (required), password and an optional avatar, and shows the invited email
   as fixed text. On submit, their account is created and they land in the workspace with the
   chosen role, with no onboarding.
3a. **Given** a valid invitation, **When** the invitee chooses Google or Microsoft instead,
   **Then** any account from that provider is accepted (unless domain enforcement is on, User
   Story 5). The name and avatar are taken from the provider, and no password is asked for.
4. **Given** an invitation for an email that already has an account, **When** that person opens
   the link, **Then** they sign in with their existing account and the workspace is added to it.
   No duplicate account is created.
5. **Given** an expired or revoked invitation, **When** someone opens the link, **Then** they
   see a page explaining that and saying who to ask for a new one.
6. **Given** a pending invitation, **When** the admin resends it, **Then** the old link stops
   working and a new link with a fresh expiry is issued.

---

### User Story 4 - Sign in with Google or Microsoft (Priority: P2)

The deployment admin turns on Google and/or Microsoft sign-in in the app's settings by pasting
each provider's credentials. No redeploy is needed. A "Test" action proves the setup works
before it's enabled for everyone. Once enabled, the sign-in page shows the matching button.

**Why this priority**: most companies already sign in with Google or Microsoft. But email and
password alone make the product usable, so this can come second.

**Independent Test**: enter test credentials for one provider, run "Test", enable it, and sign
in with it from a fresh browser.

**Acceptance Scenarios**:

1. **Given** a deployment admin in sign-in settings, **When** they paste a provider's
   credentials and run "Test", **Then** they get a clear success message, or a failure message
   that says what to fix.
2. **Given** a provider is enabled, **When** anyone opens the sign-in page, **Then** that
   provider's button appears.
3. **Given** an existing account with a given email, **When** that person signs in with a
   provider that marks the same email as verified, **Then** they end up in the same account, and
   the provider is linked to it.
3a. **Given** an existing account, **When** a provider sign-in presents the same email but
   doesn't mark it verified, **Then** nothing is linked. The person is told to sign in with their
   password and connect the provider from their profile.
4. **Given** saved provider credentials, **When** anyone views the settings again, **Then** the
   secret is never shown again. It can only be replaced.
5. **Given** a provider sign-in for an email with no account, no invitation and no
   auto-joining company domain, **When** it completes, **Then** no account is created and the person is
   told how to get access.

---

### User Story 5 - Company domains, automatic joining and domain enforcement (Priority: P2)

The deployment admin sets the company's email domains once (e.g. `@acme.com`). Each workspace
admin decides whether people from those domains join their workspace automatically on first
sign-in, and with which role. Separately, the deployment admin can turn on **"Require company
email domains"**. It's off by default, and when on, only accounts on the company domains can
join or sign in.

**Why this priority**: without it, a company of hundreds would have to invite everyone one by
one, and IT couldn't keep personal accounts out.

**Independent Test**: set a company domain, turn on auto-join for one workspace, and have a new
person from that domain sign in with Google. Confirm they land there with the default role.
Then turn on enforcement and confirm a Gmail account can no longer sign in.

**Acceptance Scenarios**:

1. **Given** company domain `@acme.com` and a workspace with auto-join on, **When** someone with
   a verified `@acme.com` email signs in for the first time, **Then** their account is created
   and they join that workspace with its default role.
2. **Given** several workspaces with auto-join on, **When** such a person first signs in,
   **Then** they join all of those workspaces.
3. **Given** enforcement is off, **When** an admin invites an email outside the company domains,
   **Then** the invitation is sent normally.
4. **Given** outside-domain accounts exist, **When** the deployment admin turns enforcement on,
   **Then** they first see the list of affected accounts. After confirming, those accounts can't
   sign in, and invitations to outside emails are refused.
5. **Given** enforcement is on, **When** the deployment admin turns it off, **Then** the blocked
   outside accounts can sign in again.

---

### User Story 6 - Manage members and roles (Priority: P2)

Workspace admins change roles and remove members. Removing someone, or lowering their access,
takes effect immediately, including on screens they already have open. A person can belong to
several workspaces and switch between them.

**Why this priority**: teams change, and access has to follow quickly. A stale permission in an
internal tool is a confidentiality problem.

**Independent Test**: with the member signed in on another device, remove them from a
workspace. Confirm their open screen loses access and shows the removal notice within 5 seconds.

**Acceptance Scenarios**:

1. **Given** a member with an open workspace screen, **When** an admin removes them, **Then**
   within 5 seconds that screen loses access and shows the removal notice.
2. **Given** a member, **When** an admin changes their role, **Then** the new permissions apply
   to their very next action.
3. **Given** a person in several workspaces, **When** they use the workspace switcher, **Then**
   they see only the workspaces they belong to.
4. **Given** a workspace with a single admin, **When** that admin tries to leave or demote
   themselves, **Then** they're blocked and told to appoint another admin first.

---

### User Story 7 - Password reset (Priority: P3)

When email sending is configured, people reset their own password through an emailed link.
When it isn't, the reset page tells them to ask an admin, and admins can reset any password
from the admin panel.

**Why this priority**: it's needed, but at first an admin can always step in.

**Independent Test**: with email configured, complete a self-service reset. Without email,
confirm the page says to ask an admin, and complete an admin-driven reset.

**Acceptance Scenarios**:

1. **Given** email is configured, **When** someone requests a reset, **Then** they always see
   the same confirmation, whether or not the email exists, and the reset link expires.
2. **Given** email is not configured, **When** someone opens the reset page, **Then** it tells
   them to contact their administrator.
3. **Given** an admin resets a member's password, **When** the reset completes, **Then** all of
   that member's existing sessions end and the member must set a new password at next sign-in.

---

### User Story 8 - Deployment admin oversight (Priority: P3)

The deployment admin sees every user and every workspace. They can deactivate users, end
anyone's sessions, appoint more deployment admins, and read an audit log of admin actions.

**Why this priority**: important for running the deployment over time. Not needed to get
started.

**Independent Test**: deactivate a signed-in user and confirm they're signed out everywhere and
can't sign back in. Then confirm the action appears in the audit log.

**Acceptance Scenarios**:

1. **Given** an active user, **When** the deployment admin deactivates them, **Then** all of
   their sessions end within 5 seconds and they can't sign in until reactivated.
2. **Given** the deployment has only one deployment admin, **When** someone tries to deactivate
   or demote that admin, **Then** the action is blocked with an explanation.
3. **Given** any admin action, **When** it completes, **Then** the audit log shows who did it,
   what they did, the target, and when.

---

### Edge Cases

- **Two people enter the setup code at the same moment:** exactly one account becomes the
  deployment admin. The other person is told the deployment was just claimed and is sent to
  sign-in.
- **Invitation to an email that already has an account:** the workspace is added to the
  existing account.
- **Invitation to an email that's already a member of that workspace:** the admin is told the
  person is already a member, and no invitation is sent.
- **Invitation to an email outside the company domains:** sent normally while enforcement is
  off. Refused, with an explanation, while it's on.
- **Invitation link forwarded to someone else:** whoever opens it can join, because any Google
  or Microsoft account is accepted. This trade-off was accepted for convenience. Turning on
  domain enforcement limits it to company accounts.
- **Google or Microsoft disabled while people who use it are signed in:**
  - Their current sessions continue.
  - Their next sign-in must use another available method.
  - The admin is shown how many people use only that provider, and can also end those people's
    sessions.
- **Last workspace admin leaves or is demoted:** blocked (User Story 6).
- **Only deployment admin deactivated or demoted:** blocked (User Story 8).
- **Auto-join with email and password:** not possible in this feature, because there's no
  self-registration with email confirmation. Auto-join works only through Google, or Microsoft
  from the configured company tenant, because those confirm verified addresses. The admin is told
  this when turning auto-join on.
- **Existing user added directly by a deployment admin:** no notice is sent. The workspace
  appears in their switcher the next time their screen loads their workspaces.
- **Opening an archived workspace:** members see its content read-only, under "Show archived"
  in the workspace switcher.
- **Repeated failed sign-ins:** a temporary block, with a message that says when to try again.
- **Deactivated user opens an old link:** sent to the sign-in page, which says the account is
  deactivated and to contact an admin.

## Requirements *(mandatory)*

### Functional Requirements

**Setup**

- **FR-001**: An unclaimed deployment MUST show only the setup screen and MUST NOT allow any
  account to be created without the valid one-time setup code. The operator sets the code as a
  deployment secret, and it MUST never be displayed or logged by the product.
- **FR-002**: The setup code MUST be single-use. It MUST stop working as soon as the first
  account is created, and claiming MUST succeed exactly once even under simultaneous attempts.
- **FR-003**: Operators with deploy access MUST be able to replace the setup code of an
  unclaimed deployment by setting a new secret, which invalidates the previous one. This MUST NOT
  be possible from the web UI. Without a secret set, the setup screen explains how to set one.
- **FR-003a**: After claiming, the first admin MUST be offered onboarding: create the first
  workspace, then invite colleagues, then done. Each step can be skipped. Invited people skip
  onboarding.

**Accounts and sessions**

- **FR-004**: People MUST be able to sign in with email (as the username) and password.
- **FR-005**: There MUST be no public sign-up. An account can be created only by:
  - claiming the deployment with the setup code
  - accepting an invitation
  - auto-joining through a company email domain, when the email is verified
- **FR-006**: Guest or anonymous accounts MUST NOT exist.
- **FR-007**: Sessions MUST survive browser restarts. They MUST end on sign-out, on expiry, when
  an admin ends them, or when the account is deactivated.
- **FR-008**: After 5 failed sign-in attempts for one account from one network address,
  further attempts from that address MUST be blocked for 15 minutes, with a message stating when
  to try again. Other addresses are unaffected. Sign-in errors MUST NOT reveal whether an email
  exists.
- **FR-008a**: Passwords MUST be at least 12 characters. There MUST be no complexity rules and
  no forced expiry.
- **FR-008b**: Registration MUST ask for name (required), password (unless Google or Microsoft is
  used) and an optional avatar upload, with the email shown as fixed text. People MUST be able
  to edit their name, avatar and an optional position (job title) on their profile later. With
  Google or Microsoft, name and avatar are taken from the provider. A person with no avatar is
  shown by their initials.

**Workspaces, invitations and members**

- **FR-009**: Deployment admins MUST be able to create, rename, archive and restore
  workspaces, and to appoint and remove workspace admins. To appoint one, a deployment admin
  adds an existing user directly with a role, effective immediately and without an invitation.
  Only deployment admins can add existing users directly; people without an account are
  invited (FR-010). An archived workspace MUST be
  read-only for everyone in it, and hidden from the workspace switcher except under "Show
  archived". Workspaces MUST NOT be permanently deletable.
- **FR-010**: Only workspace admins and deployment admins MUST be able to invite people. Members
  and Viewers MUST NOT be able to. Admins invite by email, with a role.
  - When email sending is configured, the invitation is emailed.
  - When it isn't, the admin gets a copyable link.
- **FR-011**: Invitations MUST expire, and admins MUST be able to resend them (issuing a new link
  and invalidating the old one) and revoke them.
- **FR-012**: Accepting an invitation with an email that already has an account MUST add the
  workspace to that account, never create a duplicate.
- **FR-013**: Workspace roles MUST be exactly Admin, Member and Viewer.
  - **Admin:** manages members, roles, invitations and the workspace's auto-join setting.
  - **Member:** works in the workspace.
  - **Viewer:** can see everything in the workspace but can't create, edit or comment.
- **FR-014**: Workspace admins MUST be able to change roles and remove members. Removing
  someone or lowering their access MUST take effect within 5 seconds, including on open
  screens.
- **FR-015**: A workspace MUST always keep at least one admin, and the deployment MUST always
  keep at least one active deployment admin.
- **FR-016**: A person MUST be able to belong to several workspaces and switch between them. They
  MUST NOT be able to see a workspace, its member list or its content unless they belong to it.
  The only exception is deployment admins.
- **FR-016a**: Deployment admins MUST have Admin rights in every workspace, including its
  content, without being added as members. Their actions are recorded like anyone else's. The
  "at least one workspace admin" rule (FR-015) counts explicit workspace admins only.

**Google and Microsoft**

- **FR-017**: Deployment admins MUST be able to enable and disable Google and Microsoft sign-in
  in the app. Each needs its credentials entered and a successful "Test" before it can be
  enabled, and no redeploy is required. Email-and-password sign-in is always on and can't be
  disabled.
- **FR-018**: Saved secrets (provider credentials, passwords) MUST never be shown again after
  saving. They can only be replaced.
- **FR-019**: A Google or Microsoft sign-in MUST link to an existing account only when the
  provider marks the matching email as verified. Otherwise it MUST NOT link, and MUST point the
  person to sign in with their password and connect the provider from their profile.
- **FR-019a**: An invitation MUST be acceptable with any Google or Microsoft account, even one
  that doesn't match the invited email, unless domain enforcement is on (FR-021a).

**Company domains and auto-join**

- **FR-020**: Deployment admins MUST be able to set the company email domains. Workspace admins
  MUST be able to turn auto-join for company-domain people on or off for their workspace, and
  choose the default role. Workspaces MUST NOT restrict sign-in methods; those are set for the
  whole deployment.
- **FR-021**: Auto-join MUST require a verified email. In this feature, only sign-ins through
  Google, or Microsoft from the configured company tenant, qualify. Password self-registration
  with email confirmation is deferred to the email feature.
- **FR-021a**: Deployment admins MUST be able to turn **"Require company email domains"** on or
  off. It's off by default. Before it's turned on, the affected outside-domain accounts MUST be
  listed. While it's on, outside-domain accounts can't sign in or accept invitations, and
  invitations to outside emails are refused. Turning it off restores access. While it's on, an
  email counts as on a company domain only if it is **verified**:
  - a password account created by claiming the deployment or by accepting an invitation, since
    that email is fixed and was chosen by an admin
  - a Google email marked verified
  - a Microsoft email from the company tenant

  Any other provider email is treated as outside the domains, because someone could set it to a
  company address in their own tenant.

**Password reset**

- **FR-022**: Password reset MUST be self-service by email when email is configured, and
  admin-driven otherwise. An admin reset MUST end all of that person's sessions.

**Oversight and audit**

- **FR-023a**: User accounts MUST NOT be deletable. Deactivation is the only way to remove a
  person's access. A deactivated person's name and email stay on their past work.
- **FR-023**: Deployment admins MUST be able to:
  - list all users and workspaces
  - deactivate and reactivate users
  - end any user's sessions
  - appoint other deployment admins
- **FR-024**: Every admin action MUST be recorded in an audit log with who did it, what was done,
  the target and when. Deployment admins see all entries. Workspace admins see the entries about
  their own workspace. Records MUST stay readable after the people involved are renamed or
  deactivated, or their workspaces are archived.

**Language**

- **FR-025**: All user-facing text MUST use the glossary terms (deployment, workspace, member,
  admin, invitation). It MUST go through the translation catalog, with English as the first
  language.

### Key Entities

- **Deployment**: the company's single instance. It is either unclaimed or claimed.
- **Setup code**: a one-time secret, set by the operator at deployment, that allows claiming an
  unclaimed deployment. It is used up, or replaced by setting a new secret.
- **Deployment settings**: the company email domains, and whether "Require company email
  domains" is on.
- **User account**:
  - a person, identified by email
  - has a name (required), and an optional avatar and position (job title)
  - status: active or deactivated
  - may have a password and linked Google or Microsoft identities
  - may be a deployment admin, which means Admin rights in every workspace
- **Sign-in method configuration**: per deployment. Email and password is always on. Google and
  Microsoft each have:
  - enabled or disabled
  - credentials, write-only
  - the result of the last "Test"
- **Session**: a signed-in device for a user. It can be ended individually or all at once.
- **Workspace**: a team or department, with a name, status (active or archived) and an
  auto-join setting (on or off, plus a default role).
- **Membership**: links a user to a workspace with a role (Admin, Member or Viewer).
- **Invitation**:
  - workspace, email and role
  - who invited them
  - expiry
  - status: pending, accepted, expired or revoked
- **Audit log entry**: who acted, the action, the target and when. A snapshot keeps it readable
  after renames, deactivations and archiving.

## Communication *(constitution Principle XIII)*

| Event | Who needs to know | How they're told | Wording (English source) |
|---|---|---|---|
| Unclaimed deployment opened | Whoever opens it | Setup screen | "Set up your workspace tool. Enter the setup code you set when deploying to create the first admin account." |
| No setup code set | Whoever opens it | Setup screen | "This deployment has no setup code yet. Set one as a deployment secret, then reload this page." Link: "How to set a setup code". |
| Wrong setup code | That person | Inline error | "That setup code isn't valid. Check the code you set when deploying." |
| Onboarding | First admin | Guided steps | "Create your first workspace", then "Invite your colleagues", then "You're all set." Each step has a "Skip" button. |
| Deployment claimed by someone else | The second person | Redirect plus notice | "This deployment was just set up. Sign in with your account, or ask the admin for an invitation." |
| Sign-in failed | That person | Inline error | "Email or password is incorrect." |
| Sign-in blocked by rate limit | That person | Inline error | "Too many attempts. Try again in {minutes} minutes." |
| Invitation sent (email configured) | Invitee | Email | Subject: "{inviter} invited you to {workspace}". Body: "Join {workspace} as {role}. This invitation expires on {date}." Button: "Accept invitation". |
| Invitation created (no email) | Inviting admin | Dialog | "Email isn't set up, so send this link to {email} yourself. It expires on {date}." |
| Invitation expired or revoked | Invitee | Landing page | "This invitation has expired" or "This invitation was withdrawn", followed by "Ask {inviter} or a {workspace} admin for a new one." |
| Removed from a workspace | The removed member | Live notice on screens open at the time (nothing is shown later) | "You no longer have access to {workspace}. Contact {admin} if this is a mistake." |
| Role changed | That member | In-app notice | "Your role in {workspace} is now {role}." |
| Account deactivated | That user | Sign-in page | "Your account is deactivated. Contact your administrator." |
| Destructive admin action | The acting admin | Confirmation dialog | States the consequences, e.g. "Deactivate Ana? This ends 3 active sessions and blocks sign-in." or "Remove Ana from HR? Ana loses access immediately." |
| Provider "Test" result | Deployment admin | Inline result | "Google sign-in works." or "Google rejected the credentials: {provider reason}. Check the client ID and secret." |
| Provider disabled | Deployment admin | Confirmation dialog | "{n} people sign in only with {provider}. They'll need another method next time. End their sessions now?" |
| Password reset without email | That person | Reset page | "Password reset by email isn't available here. Ask your administrator to reset it." |
| Auto-join turned on without email configured | Workspace admin | Inline notice | "Without email, only people signing in with Google, or with Microsoft from your company tenant, can join automatically." |
| Domain enforcement turned on | Deployment admin | Confirmation dialog | "{n} accounts outside {domains} will be blocked from signing in: {list}. Pending invitations to outside emails will stop working." |
| Blocked by domain enforcement | That person | Sign-in page | "Only {domains} accounts can sign in here. Contact your administrator." |
| Provider email not verified | That person | Sign-in page | "We couldn't confirm this email with {provider}. Sign in with your password, then connect {provider} from your profile." |
| Password too short | That person | Inline error | "Use at least 12 characters." |

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Starting from a fresh deploy, an admin can claim the deployment, create a
  workspace and get a colleague signed in within 10 minutes, using only in-app guidance.
- **SC-002**: Every attempt to create an account without a setup code, an invitation or a
  verified company-domain auto-join is refused (100% in security tests).
- **SC-003**: Removing someone, deactivating them or lowering their access takes effect on all
  of their open sessions within 5 seconds.
- **SC-004**: 95% of sign-ins complete within 2 seconds of submitting.
- **SC-005**: 90% of invitees join on their first attempt, without help from an admin.
- **SC-006**: No saved secret is ever shown back in the UI (verified by tests).
- **SC-007**: Every admin action appears in the audit log, and no admin action is missing from it
  (verified by tests).

## Assumptions

- **Out of scope (later features):**
  - projects, tasks and comments
  - notifications beyond the access notices above
  - search
  - MCP
  - plugins and webhooks
  - configuring the email service
  - 2FA and passkeys
  - any sign-in method other than email and password, Google and Microsoft
- **Project restrictions:** limiting a member or an invitation to specific projects needs
  projects, which arrive in feature 002. In this feature everyone has access to all projects,
  and the per-project restriction ships with 002.
- **Workspaces:** only deployment admins create workspaces.
- **Deployment admins:** there can be more than one.
- **Default durations:**
  - Invitations expire after 7 days.
  - Sessions last 30 days, renewed while in use.
  - Password reset links expire after 1 hour.
- **Avatars:** images up to 2 MB (PNG, JPEG or WebP), cropped square.
- **Email:** configuring email sending is a later feature. This feature only checks whether
  email is configured and behaves correctly either way.
- **Verified emails:** Google confirms verified email addresses. Microsoft doesn't by default. A
  Microsoft email counts as verified only when the deployment admin has entered the company's own
  Microsoft tenant and the sign-in comes from that tenant. Other Microsoft accounts can still
  accept invitations, but can't auto-join or be linked automatically (see `research.md` R4).
- **Performance and query budgets:** the constitution's per-endpoint database query budgets
  (Principle X) are set in the plan. This spec states only the user-facing targets in Success
  Criteria.
