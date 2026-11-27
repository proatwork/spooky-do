-- Feature 001: deployment setup, sign-in and workspaces (specs/001-setup-signin-workspaces/data-model.md).
--
-- better-auth tables [BA] come from `pnpm auth:generate` (auth@1.7.26, research R16). Their column
-- names stay in better-auth's camelCase so the library works unchanged. Our CHECKs, defaults and
-- extra columns [BA+] were added before this file was first committed, because SQLite can't add
-- constraints to an existing table without rebuilding it. Our own tables [OWN] use snake_case and
-- integer epoch-millisecond timestamps (constitution VIII).

-- [BA+] user ---------------------------------------------------------------------------------
create table "user" (
  "id" text not null primary key,
  "name" text not null check (length("name") between 1 and 100),
  "email" text not null unique check ("email" = lower("email")),
  "emailVerified" integer not null default 0 check ("emailVerified" in (0, 1)),
  "image" text,
  "createdAt" date not null,
  "updatedAt" date not null,
  "role" text not null default 'user' check ("role" in ('user', 'deployment_admin')),
  "banned" integer not null default 0 check ("banned" in (0, 1)),
  "banReason" text,
  "banExpires" date,
  "position" text check ("position" is null or length("position") <= 100),
  "mustChangePassword" integer not null default 0 check ("mustChangePassword" in (0, 1)),
  "lastWorkspaceId" text references "organization" ("id")
);

-- [BA+] session ------------------------------------------------------------------------------
create table "session" (
  "id" text not null primary key,
  "expiresAt" date not null,
  "token" text not null unique,
  "createdAt" date not null,
  "updatedAt" date not null,
  "ipAddress" text,
  "userAgent" text,
  "userId" text not null references "user" ("id") on delete cascade,
  "activeOrganizationId" text,
  -- Impersonation is never granted (permissions/roles.ts), so this stays null.
  "impersonatedBy" text check ("impersonatedBy" is null)
);
create index "session_userId_idx" on "session" ("userId");

-- [BA] account -------------------------------------------------------------------------------
create table "account" (
  "id" text not null primary key,
  "accountId" text not null,
  "providerId" text not null check ("providerId" in ('credential', 'google', 'microsoft')),
  "userId" text not null references "user" ("id") on delete cascade,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" date,
  "refreshTokenExpiresAt" date,
  "scope" text,
  "password" text,
  "createdAt" date not null,
  "updatedAt" date not null,
  unique ("providerId", "accountId")
);
create index "account_userId_idx" on "account" ("userId");

-- [BA] verification --------------------------------------------------------------------------
create table "verification" (
  "id" text not null primary key,
  "identifier" text not null,
  "value" text not null,
  "expiresAt" date not null,
  "createdAt" date not null,
  "updatedAt" date not null
);
create index "verification_identifier_idx" on "verification" ("identifier");

-- [BA+] organization (workspace) -------------------------------------------------------------
create table "organization" (
  "id" text not null primary key,
  "name" text not null check (length("name") between 1 and 80),
  "slug" text not null unique,
  "logo" text,
  "createdAt" date not null,
  "metadata" text,
  "archivedAt" integer,
  "archivedBy" text references "user" ("id"),
  "autoJoinEnabled" integer not null default 0 check ("autoJoinEnabled" in (0, 1)),
  "autoJoinRole" text not null default 'member' check ("autoJoinRole" in ('member', 'viewer'))
);
-- Names are unique among active workspaces, case-insensitively.
create unique index "organization_active_name_uq" on "organization" (lower("name"))
  where "archivedAt" is null;

-- [BA] member --------------------------------------------------------------------------------
create table "member" (
  "id" text not null primary key,
  "organizationId" text not null references "organization" ("id") on delete cascade,
  "userId" text not null references "user" ("id") on delete cascade,
  "role" text not null check ("role" in ('admin', 'member', 'viewer')),
  "createdAt" date not null,
  unique ("organizationId", "userId")
);
create index "member_organizationId_idx" on "member" ("organizationId");
create index "member_userId_idx" on "member" ("userId");

-- [BA+] invitation ---------------------------------------------------------------------------
create table "invitation" (
  "id" text not null primary key,
  "organizationId" text not null references "organization" ("id") on delete cascade,
  "email" text not null check ("email" = lower("email")),
  "role" text not null check ("role" in ('admin', 'member', 'viewer')),
  "status" text not null
    check ("status" in ('pending', 'accepting', 'accepted', 'canceled', 'expired', 'rejected')),
  "expiresAt" date not null,
  "createdAt" date not null,
  "inviterId" text not null references "user" ("id") on delete cascade,
  -- [+] When the `accepting` guard was taken; a guard older than 2 minutes is stale (R6).
  "acceptingAt" integer
);
create index "invitation_organizationId_idx" on "invitation" ("organizationId");
create index "invitation_email_idx" on "invitation" ("email");

-- [OWN] deployment_state: single row, the claim guard (research R5) ---------------------------
create table deployment_state (
  id integer primary key check (id = 1),
  claim_started_at integer not null,
  claimed_at integer,
  claimed_by text references "user" ("id")
);

-- [OWN] deployment_settings: single row -------------------------------------------------------
create table deployment_settings (
  id integer primary key check (id = 1),
  company_domains text not null default '[]'
    check (json_valid(company_domains) and json_type(company_domains) = 'array'
      and json_array_length(company_domains) <= 20),
  require_company_domains integer not null default 0 check (require_company_domains in (0, 1)),
  config_version integer not null default 1 check (config_version >= 1),
  updated_at integer not null,
  updated_by text references "user" ("id")
);
insert into deployment_settings (id, company_domains, require_company_domains, config_version, updated_at)
values (1, '[]', 0, 1, 0);

-- [OWN] sign_in_provider ----------------------------------------------------------------------
create table sign_in_provider (
  provider text not null primary key check (provider in ('google', 'microsoft')),
  enabled integer not null default 0 check (enabled in (0, 1)),
  client_id text not null,
  client_secret_enc text not null check (client_secret_enc like '$ba$%'),
  pending_client_id text,
  pending_client_secret_enc text check (pending_client_secret_enc is null or pending_client_secret_enc like '$ba$%'),
  pending_microsoft_tenant_id text,
  microsoft_tenant_id text,
  credentials_updated_at integer not null,
  last_test_at integer,
  last_test_ok integer check (last_test_ok is null or last_test_ok in (0, 1)),
  last_test_message text,
  updated_by text not null references "user" ("id"),
  -- FR-017: enabled only after a passing test that is newer than the last credential change.
  -- coalesce: a NULL comparison would otherwise pass the CHECK.
  check (enabled = 0 or coalesce(last_test_ok = 1 and last_test_at >= credentials_updated_at, 0))
);

-- [OWN] login_attempt: per account + network address lockout (research R8) --------------------
create table login_attempt (
  email_lower text not null check (email_lower = lower(email_lower)),
  ip text not null,
  failures integer not null check (failures >= 0),
  window_started_at integer not null,
  locked_until integer,
  primary key (email_lower, ip)
) without rowid;

-- [OWN] audit_log_entry: append-only (FR-024) -------------------------------------------------
create table audit_log_entry (
  id text not null primary key,
  at integer not null,
  actor_user_id text,
  actor_snapshot text not null check (json_valid(actor_snapshot)),
  action text not null check (action in (
    'deployment.claimed',
    'workspace.created', 'workspace.renamed', 'workspace.archived', 'workspace.restored',
    'workspace.auto_join_changed',
    'member.added', 'member.role_changed', 'member.removed',
    'invitation.created', 'invitation.resent', 'invitation.revoked', 'invitation.accepted',
    'user.deactivated', 'user.reactivated', 'user.sessions_ended', 'user.password_reset_by_admin',
    'deployment_admin.granted', 'deployment_admin.revoked',
    'provider.credentials_changed', 'provider.tested', 'provider.enabled', 'provider.disabled',
    'settings.domains_changed', 'settings.enforcement_changed'
  )),
  target_type text not null check (target_type in
    ('user', 'workspace', 'member', 'invitation', 'provider', 'settings', 'deployment')),
  target_id text,
  target_snapshot text not null default '{}' check (json_valid(target_snapshot)),
  workspace_id text,
  details text not null default '{}' check (json_valid(details))
);
create index audit_log_entry_at_idx on audit_log_entry (at, id);
create index audit_log_entry_workspace_at_idx on audit_log_entry (workspace_id, at, id);
