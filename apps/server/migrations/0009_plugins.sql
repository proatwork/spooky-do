-- Feature 011: plugins (specs/011-plugins/data-model.md).

-- [BA+] user.robot: a plugin's own member (research R3). Never signs in; left out of follows,
-- notifications, digests, pickers and member actions.
alter table "user" add column "robot" integer not null default 0 check ("robot" in (0, 1));

-- [OWN] plugin_installation ---------------------------------------------------------------------
create table plugin_installation (
  id text not null primary key,
  workspace_id text not null references "organization" ("id"),
  plugin_id text not null,
  robot_user_id text not null references "user" ("id"),
  scopes text not null default '[]' check (json_valid(scopes)),
  scopes_version integer not null default 1,
  settings text not null default '{}' check (json_valid(settings)),
  -- The deployment's origin as the installing admin saw it: plugins call the API there (R10).
  base_url text not null,
  installed_by text not null references "user" ("id"),
  installed_at integer not null,
  updated_at integer not null,
  uninstalled_at integer
);
create unique index plugin_installation_live_idx on plugin_installation (workspace_id, plugin_id)
  where uninstalled_at is null;
create index plugin_installation_plugin_idx on plugin_installation (plugin_id, uninstalled_at);

-- [OWN] plugin_delivery: one event to one installation (research R7) -----------------------------
create table plugin_delivery (
  id text not null primary key,
  installation_id text not null references plugin_installation (id),
  change_event_id text not null references change_event (id),
  event text not null,
  event_version integer not null,
  idempotency_key text not null,
  subject_id text not null,
  sequence integer not null,
  payload text not null check (json_valid(payload) and length(payload) <= 65536),
  status text not null default 'pending' check (status in ('pending', 'delivered', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at integer not null,
  last_status integer,
  last_answer text check (last_answer is null or length(last_answer) <= 500),
  created_at integer not null,
  updated_at integer not null,
  unique (installation_id, idempotency_key)
);
create index plugin_delivery_due_idx on plugin_delivery (status, next_attempt_at);
create index plugin_delivery_log_idx on plugin_delivery (installation_id, created_at, id);

-- [OWN] plugin_run: one scheduled run per installation and minute (research R8) ------------------
create table plugin_run (
  id text not null primary key,
  installation_id text not null references plugin_installation (id),
  cron text not null,
  minute integer not null,
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  created_at integer not null,
  unique (installation_id, cron, minute)
);

-- [OWN] plugin_storage (research R9) -------------------------------------------------------------
create table plugin_storage (
  installation_id text not null references plugin_installation (id),
  key text not null check (length(key) between 1 and 200),
  value text not null check (length(value) <= 65536),
  updated_at integer not null,
  primary key (installation_id, key)
);

-- [OWN] audit_log_entry: rebuilt to add the plugin actions (011 research R13) ----------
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
    'email.setup_changed', 'email.tested', 'email.enabled', 'email.disabled',
    'template.created', 'template.updated', 'template.deleted',
    'template.column_added', 'template.column_updated', 'template.column_removed',
    'workflow.settings_changed', 'label.deleted',
    'plugin.installed', 'plugin.settings_changed', 'plugin.scopes_approved',
    'plugin.uninstalled', 'plugin.replayed'
  )),
  target_type text not null check (target_type in
    ('user', 'workspace', 'member', 'invitation', 'provider', 'settings', 'deployment', 'email',
      'template', 'label', 'plugin')),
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
