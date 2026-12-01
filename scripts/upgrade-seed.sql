-- Seed data for `pnpm upgrade:test` (feature 015 research R8), written against the schema as of
-- 0010_webhooks.sql (SEED_AFTER in scripts/upgrade-test.ts). Every migration after that runs on
-- these rows. Update it only when SEED_AFTER moves to a newer released migration.

insert into "user" (id, name, email, "emailVerified", role, "createdAt", "updatedAt") values
  ('u_admin', 'Ada Admin', 'ada@acme.test', 1, 'deployment_admin', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z'),
  ('u_bo', 'Bo Member', 'bo@acme.test', 1, 'user', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z');

insert into "organization" (id, name, slug, "createdAt") values
  ('w_eng', 'Engineering', 'engineering', '2026-11-01T00:00:00.000Z');

insert into "member" (id, "organizationId", "userId", role, "createdAt") values
  ('m_ada', 'w_eng', 'u_admin', 'admin', '2026-11-01T00:00:00.000Z'),
  ('m_bo', 'w_eng', 'u_bo', 'member', '2026-11-01T00:00:00.000Z');

insert into project (id, workspace_id, key, name, description, template_id, created_by, created_at, updated_at) values
  ('p_onb', 'w_eng', 'ONB', 'Onboarding', 'First week', 'wft_starter', 'u_admin', 1, 1);

insert into task (id, workspace_id, project_id, number, title, description, column_id, status_category, rank, priority, created_by, updated_by, created_at, updated_at) values
  ('t_1', 'w_eng', 'p_onb', 1, 'Prepare laptop', 'Install the **tools**', 'wfc_todo', 'todo', 'd0001', 'high', 'u_admin', 'u_admin', 1, 1),
  ('t_2', 'w_eng', 'p_onb', 2, 'Café menu «Вход»', '', 'wfc_done', 'done', 'd0002', 'none', 'u_bo', 'u_bo', 2, 2);
-- A subtask: the parent is a reference to the same table.
insert into task (id, workspace_id, project_id, number, title, column_id, status_category, rank, parent_id, depth, created_by, updated_by, created_at, updated_at) values
  ('t_3', 'w_eng', 'p_onb', 3, 'Install VPN', 'wfc_todo', 'todo', 'd0003', 't_1', 2, 'u_admin', 'u_admin', 3, 3);

insert into task_assignee (task_id, user_id, assigned_by, assigned_at) values ('t_1', 'u_bo', 'u_admin', 1);

insert into comment (id, workspace_id, project_id, task_id, author_id, body, created_at) values
  ('c_1', 'w_eng', 'p_onb', 't_1', 'u_bo', 'Done by @[Ada Admin](mention:u_admin)', 3);

insert into label (id, workspace_id, name, name_key, color, created_by, created_at, updated_at) values
  ('l_bug', 'w_eng', 'Bug', 'bug', 'rose', 'u_admin', 1, 1);
insert into task_label (task_id, label_id, added_by, added_at) values ('t_1', 'l_bug', 'u_admin', 1);

insert into change_event (id, workspace_id, project_id, subject_type, subject_id, sequence, action, actor_id, via, changes, created_at) values
  ('e_1', 'w_eng', 'p_onb', 'task', 't_1', 1, 'task.created', 'u_admin', 'app', '{}', 1),
  ('e_2', 'w_eng', 'p_onb', 'task', 't_2', 1, 'task.created', 'u_bo', 'app', '{}', 2);

insert into audit_log_entry (id, at, actor_user_id, actor_snapshot, action, target_type, target_id, workspace_id) values
  ('a_1', 1, 'u_admin', '{"name":"Ada Admin"}', 'workspace.created', 'workspace', 'w_eng', 'w_eng'),
  ('a_2', 2, 'u_admin', '{"name":"Ada Admin"}', 'plugin.installed', 'plugin', 'i_hooks', 'w_eng');

insert into plugin_installation (id, workspace_id, plugin_id, robot_user_id, base_url, installed_by, installed_at, updated_at, name, events) values
  ('i_hooks', 'w_eng', 'webhooks', 'u_bo', 'https://pm.acme.test', 'u_admin', 1, 1, 'CI', '["task.created"]');

insert into plugin_delivery (id, installation_id, change_event_id, event, event_version, idempotency_key, subject_id, sequence, payload, next_attempt_at, created_at, updated_at) values
  ('d_1', 'i_hooks', 'e_1', 'task.created', 1, 'k_1', 't_1', 1, '{"id":"e_1"}', 1, 1, 1);
