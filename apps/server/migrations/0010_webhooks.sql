-- Feature 012: outbound webhooks (specs/012-webhooks/data-model.md).

-- [OWN] plugin_installation: several per plugin, filters, disabled state (research R1, R3, R5) ----
alter table plugin_installation add column name text check (name is null or length(name) between 1 and 60);
alter table plugin_installation add column events text check (events is null or json_valid(events));
alter table plugin_installation add column project_ids text
  check (project_ids is null or json_valid(project_ids));
alter table plugin_installation add column disabled_at integer;
alter table plugin_installation add column disabled_reason text
  check (disabled_reason is null or disabled_reason in ('failures', 'creator_left', 'admin'));
alter table plugin_installation add column consecutive_failures integer not null default 0
  check (consecutive_failures >= 0);

-- "Once per workspace" is now the install batch's rule, per manifest (research R1).
drop index plugin_installation_live_idx;
create index plugin_installation_live_idx on plugin_installation (workspace_id, plugin_id)
  where uninstalled_at is null;

pragma defer_foreign_keys = on;

-- [OWN] plugin_delivery: rebuilt; test deliveries have no change event; per-row attempts (R4, R9)
create table plugin_delivery_new (
  id text not null primary key,
  installation_id text not null references plugin_installation (id),
  change_event_id text references change_event (id),
  event text not null,
  event_version integer not null,
  idempotency_key text not null,
  subject_id text not null,
  sequence integer not null,
  payload text not null check (json_valid(payload) and length(payload) <= 65536),
  status text not null default 'pending' check (status in ('pending', 'delivered', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts between 1 and 8),
  test integer not null default 0 check (test in (0, 1)),
  next_attempt_at integer not null,
  last_status integer,
  last_answer text check (last_answer is null or length(last_answer) <= 500),
  created_at integer not null,
  updated_at integer not null,
  unique (installation_id, idempotency_key),
  check ((test = 1) = (change_event_id is null))
);

insert into plugin_delivery_new
  (id, installation_id, change_event_id, event, event_version, idempotency_key, subject_id,
    sequence, payload, status, attempts, max_attempts, test, next_attempt_at, last_status,
    last_answer, created_at, updated_at)
select id, installation_id, change_event_id, event, event_version, idempotency_key, subject_id,
  sequence, payload, status, attempts, 5, 0, next_attempt_at, last_status, last_answer,
  created_at, updated_at
from plugin_delivery;

drop table plugin_delivery;
alter table plugin_delivery_new rename to plugin_delivery;
create index plugin_delivery_due_idx on plugin_delivery (status, next_attempt_at);
create index plugin_delivery_log_idx on plugin_delivery (installation_id, created_at, id);

-- [OWN] audit_log_entry: rebuilt to add the 012 plugin actions ----------------------------------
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
    'plugin.uninstalled', 'plugin.replayed',
    'plugin.disabled', 'plugin.enabled', 'plugin.secret_regenerated'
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
