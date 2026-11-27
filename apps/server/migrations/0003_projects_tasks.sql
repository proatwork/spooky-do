-- Feature 003: projects and tasks (specs/003-projects-tasks/data-model.md).
--
-- [OWN] tables in 001's conventions: snake_case, app-generated text IDs, epoch-millisecond
-- timestamps, fixed enums enforced by CHECK. The CHECK lists must equal the lists in
-- packages/shared/src/projects.ts (test/repositories/projects-schema.test.ts).
-- change_event.action deliberately has no CHECK (research R8).

-- [OWN] workflow_template ----------------------------------------------------------------------
create table workflow_template (
  id text not null primary key,
  -- Null for deployment-wide templates (constitution XVI).
  workspace_id text references "organization" ("id"),
  name text not null check (length(name) between 1 and 80),
  created_at integer not null
);

-- [OWN] workflow_column ------------------------------------------------------------------------
create table workflow_column (
  id text not null primary key,
  template_id text not null references workflow_template (id),
  name text not null check (length(name) between 1 and 40),
  category text not null
    check (category in ('backlog', 'todo', 'in_progress', 'done', 'cancelled')),
  position integer not null,
  color text not null,
  unique (template_id, position)
);

-- [OWN] project --------------------------------------------------------------------------------
create table project (
  id text not null primary key,
  workspace_id text not null references "organization" ("id"),
  key text not null check (key glob '[A-Z][A-Z0-9]*' and length(key) between 2 and 6),
  name text not null check (length(name) between 1 and 80),
  description text check (description is null or length(description) <= 2000),
  template_id text not null references workflow_template (id),
  next_task_number integer not null default 1 check (next_task_number >= 1),
  show_subtasks_on_board integer not null default 0 check (show_subtasks_on_board in (0, 1)),
  created_by text not null references "user" ("id"),
  created_at integer not null,
  updated_at integer not null,
  archived_at integer,
  archived_by text references "user" ("id"),
  check ((archived_at is null) = (archived_by is null)),
  -- Archived projects included, so task numbers never collide (spec Edge Cases).
  unique (workspace_id, key)
);
create index project_workspace_idx on project (workspace_id, archived_at, name);

-- [OWN] task -----------------------------------------------------------------------------------
create table task (
  id text not null primary key,
  -- Copied from the project; every query filters by it (constitution VI).
  workspace_id text not null references "organization" ("id"),
  project_id text not null references project (id),
  number integer not null check (number >= 1),
  title text not null check (length(title) between 1 and 300),
  description text not null default '' check (length(description) <= 50000),
  column_id text not null references workflow_column (id),
  status_category text not null
    check (status_category in ('backlog', 'todo', 'in_progress', 'done', 'cancelled')),
  rank text not null,
  priority text not null default 'none'
    check (priority in ('none', 'low', 'medium', 'high', 'urgent')),
  due_date text
    check (due_date is null or due_date glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  parent_id text references task (id),
  depth integer not null default 1 check (depth between 1 and 5),
  descendant_count integer not null default 0 check (descendant_count >= 0),
  descendant_done_count integer not null default 0
    check (descendant_done_count between 0 and descendant_count),
  created_by text not null references "user" ("id"),
  updated_by text not null references "user" ("id"),
  created_at integer not null,
  updated_at integer not null,
  archived_at integer,
  archived_by text references "user" ("id"),
  archive_root_id text references task (id),
  check ((archived_at is null) = (archived_by is null)),
  check ((archived_at is null) = (archive_root_id is null)),
  check ((parent_id is null) = (depth = 1)),
  unique (project_id, number)
);
create index task_board_idx on task (project_id, column_id, archived_at, depth, rank, id);
create index task_parent_idx on task (parent_id, archived_at);
create index task_open_count_idx on task (project_id, archived_at, status_category);
create index task_archive_idx on task (project_id, archived_at) where archived_at is not null;
create index task_archive_root_idx on task (archive_root_id) where archive_root_id is not null;

-- [OWN] task_assignee --------------------------------------------------------------------------
create table task_assignee (
  task_id text not null references task (id),
  user_id text not null references "user" ("id"),
  assigned_by text not null references "user" ("id"),
  assigned_at integer not null,
  primary key (task_id, user_id)
);
create index task_assignee_user_idx on task_assignee (user_id);

-- [OWN] change_event: the outbox (constitution IV) ---------------------------------------------
create table change_event (
  id text not null primary key,
  workspace_id text not null references "organization" ("id"),
  project_id text references project (id),
  subject_type text not null check (subject_type in ('project', 'task')),
  subject_id text not null,
  sequence integer not null check (sequence >= 1),
  -- No CHECK: the list grows with every feature (research R8); validated in packages/shared.
  action text not null,
  actor_id text not null references "user" ("id"),
  via text not null check (via in ('app', 'api', 'mcp', 'plugin')),
  changes text not null check (json_valid(changes)),
  created_at integer not null,
  delivered_at integer,
  unique (subject_type, subject_id, sequence)
);
create index change_event_delivery_idx on change_event (delivered_at, created_at);

-- Seed: the starter template (research R13). Every workspace uses it until template management
-- exists (spec Assumptions).
insert into workflow_template (id, workspace_id, name, created_at)
values ('wft_starter', null, 'Starter', 0);
insert into workflow_column (id, template_id, name, category, position, color) values
  ('wfc_todo', 'wft_starter', 'To Do', 'todo', 1, 'neutral'),
  ('wfc_in_progress', 'wft_starter', 'In Progress', 'in_progress', 2, 'neutral'),
  ('wfc_done', 'wft_starter', 'Done', 'done', 3, 'neutral');
