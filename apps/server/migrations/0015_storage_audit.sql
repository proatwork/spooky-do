-- Feature 008: the storage audit actions (specs/008-attachments-comments/data-model.md "Rebuilt
-- for CHECKs"), written with Admin -> Files (US8). Its own migration, so the audit coverage test
-- held at every phase before it.

-- [OWN] audit_log_entry: rebuilt to add 'storage.location_changed' and 'storage.limits_changed' --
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
    'plugin.disabled', 'plugin.enabled', 'plugin.secret_regenerated',
    'project.public_link_enabled', 'project.public_link_disabled', 'project.public_link_replaced',
    'backup.started', 'backup.downloaded',
    'storage.location_changed', 'storage.limits_changed'
  )),
  target_type text not null check (target_type in
    ('user', 'workspace', 'member', 'invitation', 'provider', 'settings', 'deployment', 'email',
      'template', 'label', 'plugin', 'project', 'backup')),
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
