-- Feature 007: email digests (specs/007-email/data-model.md).
--
-- [OWN] tables in 001's conventions: snake_case, app-generated text IDs, epoch-millisecond
-- timestamps; secrets as `$ba$` payloads (001 research R12).

-- [OWN] email_setup: the deployment's one email configuration (research R2) -------------------
create table email_setup (
  id integer not null primary key check (id = 1),
  provider text not null check (provider in ('resend', 'postmark')),
  api_key_enc text not null check (api_key_enc like '$ba$%'),
  from_name text not null check (length(from_name) between 1 and 100),
  from_address text not null
    check (from_address = lower(from_address) and length(from_address) <= 254),
  -- Postmark only: the message stream to send on (research R1).
  message_stream text check (message_stream is null or length(message_stream) between 1 and 50),
  app_url text not null check (length(app_url) <= 200
    and (app_url like 'https://%' or app_url like 'http://localhost%' or app_url like 'http://127.0.0.1%')),
  enabled integer not null default 0 check (enabled in (0, 1)),
  credentials_updated_at integer not null,
  last_test_at integer,
  last_test_ok integer check (last_test_ok is null or last_test_ok in (0, 1)),
  last_test_message text,
  last_run_at integer,
  updated_at integer not null,
  updated_by text not null references "user" ("id"),
  -- FR-004: on only after a passing test newer than the last credential change (as
  -- sign_in_provider). coalesce: a NULL comparison would otherwise pass the CHECK.
  check (enabled = 0 or coalesce(last_test_ok = 1 and last_test_at >= credentials_updated_at, 0))
);

-- [OWN] notification_email_setting: a row means that type is off for email (research R11) ------
create table notification_email_setting (
  user_id text not null references "user" ("id"),
  type text not null check (type in ('mention', 'assignment', 'comment', 'status', 'priority',
    'due_date', 'archived')),
  updated_at integer not null,
  primary key (user_id, type)
);

-- [OWN] email_delivery: the send ledger and the delivery log (research R4, R12) ---------------
create table email_delivery (
  -- Also Resend's idempotency key (research R6).
  id text not null primary key,
  user_id text references "user" ("id"),
  recipient text not null,
  kind text not null check (kind in ('digest', 'test')),
  period_key text,
  period_start integer,
  period_end integer,
  status text not null check (status in ('pending', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  provider text check (provider is null or provider in ('resend', 'postmark')),
  provider_message_id text,
  error text check (error is null or length(error) <= 500),
  entry_count integer,
  created_at integer not null,
  updated_at integer not null,
  check (kind = 'test' or (user_id is not null and period_key is not null
    and period_start is not null and period_end is not null))
);
-- At most one digest per person per period (FR-022).
create unique index email_delivery_period_idx on email_delivery (user_id, period_key)
  where kind = 'digest';
create index email_delivery_log_idx on email_delivery (created_at desc, id desc);
create index email_delivery_status_idx on email_delivery (status, created_at desc, id desc);

-- [BA+] user: digest preference (research R3) ---------------------------------------------------
alter table "user" add column "digestFrequency" text not null default 'daily'
  check ("digestFrequency" in ('off', 'daily', 'weekly'));
alter table "user" add column "timeZone" text
  check ("timeZone" is null or length("timeZone") between 1 and 64);
-- The next scheduled 08:00; null means "compute at the next scan".
alter table "user" add column "digestDueAt" integer;
create index user_digest_due_idx on "user" ("digestDueAt") where "digestFrequency" <> 'off';

-- [OWN] audit_log_entry: rebuilt to add the email actions (research R13) ------------------------
-- SQLite can't alter a CHECK. Same columns and indexes; every row is copied.
pragma defer_foreign_keys = on;

create table audit_log_entry_new (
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
    'settings.domains_changed', 'settings.enforcement_changed',
    'email.setup_changed', 'email.tested', 'email.enabled', 'email.disabled'
  )),
  target_type text not null check (target_type in
    ('user', 'workspace', 'member', 'invitation', 'provider', 'settings', 'deployment', 'email')),
  target_id text,
  target_snapshot text not null default '{}' check (json_valid(target_snapshot)),
  workspace_id text,
  details text not null default '{}' check (json_valid(details))
);

insert into audit_log_entry_new
  (id, at, actor_user_id, actor_snapshot, action, target_type, target_id, target_snapshot,
    workspace_id, details)
select id, at, actor_user_id, actor_snapshot, action, target_type, target_id, target_snapshot,
  workspace_id, details
from audit_log_entry;

drop table audit_log_entry;
alter table audit_log_entry_new rename to audit_log_entry;
create index audit_log_entry_at_idx on audit_log_entry (at, id);
create index audit_log_entry_workspace_at_idx on audit_log_entry (workspace_id, at, id);
