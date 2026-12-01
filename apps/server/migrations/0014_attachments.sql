-- Feature 008: attachments and rich comments (specs/008-attachments-comments/data-model.md).

-- [OWN] storage_location: a connected S3-compatible bucket (research R12) -----------------------
create table storage_location (
  id text not null primary key,
  endpoint text not null check (endpoint like 'https://%' and length(endpoint) <= 500),
  region text not null check (length(region) between 1 and 100),
  bucket text not null check (length(bucket) between 1 and 255),
  access_key_id text not null check (length(access_key_id) between 1 and 255),
  secret_key_enc text not null check (secret_key_enc like '$ba$%'),
  created_by text not null references "user" ("id"),
  created_at integer not null,
  tested_at integer not null,
  retired_at integer,
  last_error text check (last_error is null or length(last_error) <= 500),
  last_error_at integer,
  check ((last_error is null) = (last_error_at is null))
);

-- [OWN] attachment: a file or a Dropbox link on a task or one comment --------------------------
create table attachment (
  id text not null primary key,
  workspace_id text not null references "organization" ("id"),
  project_id text not null references project (id),
  task_id text not null references task (id),
  comment_id text references comment (id),
  kind text not null check (kind in ('file', 'dropbox')),
  status text not null check (status in ('draft', 'pending', 'ready')),
  name text not null check (length(name) between 1 and 255),
  type text check (type is null or length(type) <= 255),
  preview_type text check (preview_type is null
    or preview_type in ('image/png', 'image/jpeg', 'image/gif', 'image/webp')),
  size integer check (size is null or size >= 0),
  location_id text references storage_location (id),
  object_key text,
  url text check (url is null or length(url) <= 2000),
  created_by text not null references "user" ("id"),
  created_at integer not null,
  removed_at integer,
  removed_by text references "user" ("id"),
  check ((kind = 'file') = (object_key is not null and size is not null and url is null)),
  check (kind = 'file' or (status = 'ready' and location_id is null and preview_type is null
    and url is not null and object_key is null and size is null)),
  check ((removed_at is null) = (removed_by is null))
);
create index attachment_task_idx on attachment (task_id, created_at) where removed_at is null;
create index attachment_comment_idx on attachment (comment_id) where comment_id is not null;
create index attachment_unfinished_idx on attachment (status, created_at) where status != 'ready';
create index attachment_removed_idx on attachment (removed_at) where removed_at is not null;
create index attachment_location_idx on attachment (location_id) where location_id is not null;

-- [OWN] workspace_file_usage: bytes of live built-in files per workspace (FR-003) --------------
create table workspace_file_usage (
  workspace_id text not null primary key references "organization" ("id"),
  bytes integer not null default 0 check (bytes >= 0)
);

-- [OWN] deployment_settings: the file limits and the storage location (research R12) ----------
alter table deployment_settings add column max_file_bytes integer not null default 25000000
  check (max_file_bytes between 1 and 100000000);
alter table deployment_settings add column workspace_quota_bytes integer not null
  default 5000000000 check (workspace_quota_bytes >= 0);
alter table deployment_settings add column storage_location_id text
  references storage_location (id);

-- [OWN] comment: replies and resolved threads. Added columns, not a rebuild, so 0008's
-- comment_fts triggers stay (research R6).
alter table comment add column parent_id text references comment (id);
alter table comment add column resolved_at integer;
alter table comment add column resolved_by text references "user" ("id");
create index comment_parent_idx on comment (parent_id) where parent_id is not null;

-- [OWN] comment_reaction: one of the six emoji per person (spec Clarifications) ---------------
create table comment_reaction (
  comment_id text not null references comment (id),
  user_id text not null references "user" ("id"),
  emoji text not null check (emoji in ('👍', '👎', '😄', '🎉', '❤️', '👀')),
  workspace_id text not null references "organization" ("id"),
  created_at integer not null,
  primary key (comment_id, user_id, emoji)
);

-- [OWN] notification_event: rebuilt to add the `reply` reason (research R7) --------------------
create table notification_event_new (
  notification_id text not null references notification (id) on delete cascade,
  change_event_id text not null references change_event (id),
  reason text not null check (reason in ('mention', 'reply', 'assigned', 'unassigned', 'comment',
    'status', 'priority', 'due_date', 'archived', 'restored')),
  at integer not null,
  primary key (notification_id, change_event_id, reason)
);
insert into notification_event_new (notification_id, change_event_id, reason, at)
select notification_id, change_event_id, reason, at from notification_event;
drop table notification_event;
alter table notification_event_new rename to notification_event;
