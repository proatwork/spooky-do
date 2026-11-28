-- Feature 006: notifications, follows and settings (specs/006-notifications/data-model.md).
--
-- [OWN] tables in 001's conventions: snake_case, app-generated text IDs, epoch-millisecond
-- timestamps, workspace_id on every tenant row (constitution VI).

-- [OWN] task_follow -----------------------------------------------------------------------------
create table task_follow (
  task_id text not null references task (id),
  user_id text not null references "user" ("id"),
  -- Copied from the task; every query filters by it (constitution VI).
  workspace_id text not null references "organization" ("id"),
  -- 'unfollowed' is kept so automatic following doesn't bring the person back (research R11).
  state text not null check (state in ('following', 'unfollowed')),
  created_at integer not null,
  updated_at integer not null,
  primary key (task_id, user_id)
);
create index task_follow_user_idx on task_follow (user_id, workspace_id);

-- [OWN] notification ----------------------------------------------------------------------------
create table notification (
  id text not null primary key,
  user_id text not null references "user" ("id"),
  workspace_id text not null references "organization" ("id"),
  task_id text not null references task (id),
  kind text not null check (kind in ('direct', 'update')),
  first_event_at integer not null,
  last_event_at integer not null,
  event_count integer not null check (event_count >= 1),
  read_at integer,
  -- Set with the first read and never cleared: a read notification never merges again (R5).
  ever_read integer not null default 0 check (ever_read in (0, 1)),
  created_at integer not null,
  check (read_at is null or ever_read = 1),
  check (first_event_at <= last_event_at)
);
create index notification_inbox_idx on notification (user_id, last_event_at desc, id desc);
create index notification_unread_idx on notification (user_id, last_event_at desc, id desc)
  where read_at is null;
create index notification_merge_idx on notification (user_id, task_id, kind, last_event_at);
create index notification_retention_idx on notification (last_event_at);

-- [OWN] notification_event ----------------------------------------------------------------------
create table notification_event (
  notification_id text not null references notification (id) on delete cascade,
  change_event_id text not null references change_event (id),
  reason text not null check (reason in ('mention', 'assigned', 'unassigned', 'comment',
    'status', 'priority', 'due_date', 'archived', 'restored')),
  at integer not null,
  primary key (notification_id, change_event_id, reason)
);

-- [OWN] notification_setting: a row means that update type is off (research R12) -------------
create table notification_setting (
  user_id text not null references "user" ("id"),
  type text not null check (type in ('comment', 'status', 'priority', 'due_date', 'archived')),
  updated_at integer not null,
  primary key (user_id, type)
);

-- [OWN] change_event.claim_id: the drain that processed the event (research R2). Effects are
-- guarded by it, so two drains claiming in the same millisecond still can't both apply them.
alter table change_event add column claim_id text;

-- History before this feature doesn't produce notifications (research R3).
update change_event set delivered_at = created_at where delivered_at is null;

-- Creators and assignees of open tasks follow them from the start (spec Assumptions, FR-025).
insert or ignore into task_follow (task_id, user_id, workspace_id, state, created_at, updated_at)
select t.id, t.created_by, t.workspace_id, 'following', t.created_at, t.created_at
from task t join project p on p.id = t.project_id
where t.archived_at is null and p.archived_at is null
  and t.status_category not in ('done', 'cancelled');

insert or ignore into task_follow (task_id, user_id, workspace_id, state, created_at, updated_at)
select t.id, a.user_id, t.workspace_id, 'following', a.assigned_at, a.assigned_at
from task_assignee a join task t on t.id = a.task_id join project p on p.id = t.project_id
where t.archived_at is null and p.archived_at is null
  and t.status_category not in ('done', 'cancelled');
