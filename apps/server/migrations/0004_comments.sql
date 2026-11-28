-- Feature 004: comments and activity (specs/004-comments-activity/data-model.md).
--
-- [OWN] tables in 001's conventions: snake_case, app-generated text IDs, epoch-millisecond
-- timestamps. Comment events go to change_event with the task as subject (research R2), so
-- change_event itself is unchanged apart from one index.

-- [OWN] comment ---------------------------------------------------------------------------------
create table comment (
  id text not null primary key,
  -- Copied from the task; every query filters by it (constitution VI).
  workspace_id text not null references "organization" ("id"),
  project_id text not null references project (id),
  task_id text not null references task (id),
  author_id text not null references "user" ("id"),
  -- Null once deleted: the text is gone for good (research R4).
  body text,
  created_at integer not null,
  edited_at integer,
  deleted_at integer,
  deleted_by text references "user" ("id"),
  -- A comment has text exactly when it isn't deleted.
  check ((deleted_at is null) = (body is not null)),
  check ((deleted_at is null) = (deleted_by is null))
);
create index comment_task_idx on comment (task_id, created_at);

-- [OWN] comment_mention -------------------------------------------------------------------------
create table comment_mention (
  comment_id text not null references comment (id),
  user_id text not null references "user" ("id"),
  -- Copied for scoping and for the later notifications feature.
  workspace_id text not null references "organization" ("id"),
  primary key (comment_id, user_id)
);
create index comment_mention_user_idx on comment_mention (user_id, comment_id);

-- [OWN] task.comment_count: live comments only, kept in each comment write's batch (research R5).
alter table task add column comment_count integer not null default 0 check (comment_count >= 0);

-- [OWN] change_event: the project's activity, newest first (research R9).
create index change_event_project_idx on change_event (project_id, created_at desc, id desc);
