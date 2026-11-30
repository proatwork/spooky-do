-- Feature 009: labels and workflow templates (specs/009-labels-templates/data-model.md).
--
-- [OWN] tables in 003's conventions. CHECK lists equal the lists in
-- packages/shared/src/workflows.ts (test/repositories/migration-0007.test.ts).

-- [OWN] label ----------------------------------------------------------------------------------
create table label (
  id text not null primary key,
  workspace_id text not null references "organization" ("id"),
  name text not null check (length(name) between 1 and 40),
  -- labelNameKey(name): trimmed, NFKC, lower-cased in the app (research R1).
  name_key text not null,
  color text not null default 'neutral' check (color in
    ('neutral', 'blue', 'indigo', 'violet', 'rose', 'orange', 'green', 'teal', 'graphite')),
  created_by text not null references "user" ("id"),
  created_at integer not null,
  updated_at integer not null,
  unique (workspace_id, name_key)
);

-- [OWN] task_label: the join table (constitution VIII) -----------------------------------------
create table task_label (
  task_id text not null references task (id),
  label_id text not null references label (id),
  added_by text not null references "user" ("id"),
  added_at integer not null,
  primary key (task_id, label_id)
);
create index task_label_label_idx on task_label (label_id);

-- [OWN] workflow_template: scopes, versions, soft delete (research R3, R7) ---------------------
alter table workflow_template add column project_id text references project (id);
alter table workflow_template add column name_key text not null default '';
alter table workflow_template add column version integer not null default 1;
alter table workflow_template add column created_by text references "user" ("id");
alter table workflow_template add column updated_at integer not null default 0;
alter table workflow_template add column updated_by text references "user" ("id");
alter table workflow_template add column deleted_at integer;
update workflow_template set name_key = lower(trim(name));
create unique index workflow_template_name_idx
  on workflow_template (coalesce(workspace_id, ''), name_key)
  where project_id is null and deleted_at is null;
create index workflow_template_project_idx on workflow_template (project_id)
  where project_id is not null;

-- [OWN] workflow_column: icon, rank, soft removal (research R2, R4) ----------------------------
-- `position` stays unique per template as a creation slot; order is (rank, id).
alter table workflow_column add column icon text not null default 'circle';
alter table workflow_column add column rank text not null default '';
alter table workflow_column add column removed_at integer;
alter table workflow_column add column removed_by text references "user" ("id");
alter table workflow_column add column replaced_by text references workflow_column (id);
update workflow_column set icon = case category
  when 'backlog' then 'circle-dashed'
  when 'todo' then 'circle'
  when 'in_progress' then 'circle-half'
  when 'done' then 'circle-check'
  else 'circle-x' end;
-- Fractional-indexing keys in position order: 'a' and one base-62 digit (a0…a9, aA…az), valid
-- for up to 62 columns per template (R4; the limit is 20).
update workflow_column set rank = 'a' || substr(
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
  (select count(*) from workflow_column c
    where c.template_id = workflow_column.template_id and c.position < workflow_column.position) + 1,
  1);
create index workflow_column_template_idx on workflow_column (template_id, removed_at, rank, id);

-- [OWN] deployment_settings: the company default (FR-017) --------------------------------------
-- Null reads as the starter: SQLite can't add a referencing column with a non-null default.
alter table deployment_settings add column default_template_id text
  references workflow_template (id);

-- [OWN] workspace_workflow: the workspace default and the detach lock (FR-009, FR-022) ---------
create table workspace_workflow (
  workspace_id text not null primary key references "organization" ("id"),
  default_template_id text references workflow_template (id),
  allow_detach integer not null default 1 check (allow_detach in (0, 1)),
  updated_at integer not null,
  updated_by text references "user" ("id")
);

-- [OWN] column_move: the re-mapping work list (research R5) ------------------------------------
create table column_move (
  id text not null primary key,
  project_id text not null references project (id),
  from_column_id text not null references workflow_column (id),
  to_column_id text not null references workflow_column (id),
  kind text not null check (kind in ('removed', 'category', 'detached', 'linked')),
  actor_id text not null references "user" ("id"),
  via text not null check (via in ('app', 'api', 'mcp', 'plugin')),
  created_at integer not null,
  unique (project_id, from_column_id)
);
create index column_move_created_idx on column_move (created_at);
create index column_move_from_idx on column_move (from_column_id);

-- [OWN] audit_log_entry: rebuilt to add the template and label actions (research R10) ----------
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
    'workflow.settings_changed', 'label.deleted'
  )),
  target_type text not null check (target_type in
    ('user', 'workspace', 'member', 'invitation', 'provider', 'settings', 'deployment', 'email',
      'template', 'label')),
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
