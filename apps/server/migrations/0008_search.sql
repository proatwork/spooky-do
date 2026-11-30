-- Feature 010: the search index (specs/010-search/data-model.md, research R1).
--
-- Regular FTS5 tables that keep their own copy of the text, keyed by the integer rowids of two
-- mapping tables: `task` and `comment` have text primary keys, so their implicit rowids aren't
-- stable. Triggers keep the index in the same statement as every write (constitution XV).

create table task_search (
  rowid integer primary key,
  task_id text not null unique references task (id)
);

create virtual table task_fts using fts5(
  title, description,
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '2 3 4'
);

create table comment_search (
  rowid integer primary key,
  comment_id text not null unique references comment (id)
);

create virtual table comment_fts using fts5(
  body,
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '2 3 4'
);

-- Tasks ----------------------------------------------------------------------------------------
create trigger task_search_ai after insert on task begin
  insert into task_search (task_id) values (new.id);
  insert into task_fts (rowid, title, description)
    values ((select rowid from task_search where task_id = new.id), new.title, new.description);
end;

create trigger task_search_au after update of title, description on task begin
  delete from task_fts where rowid = (select rowid from task_search where task_id = new.id);
  insert into task_fts (rowid, title, description)
    values ((select rowid from task_search where task_id = new.id), new.title, new.description);
end;

create trigger task_search_ad after delete on task begin
  delete from task_fts where rowid = (select rowid from task_search where task_id = old.id);
  delete from task_search where task_id = old.id;
end;

-- Comments: only live ones (a deleted comment's body is null) --------------------------------
create trigger comment_search_ai after insert on comment when new.body is not null begin
  insert into comment_search (comment_id) values (new.id);
  insert into comment_fts (rowid, body)
    values ((select rowid from comment_search where comment_id = new.id), new.body);
end;

create trigger comment_search_au after update of body on comment begin
  delete from comment_fts where rowid = (select rowid from comment_search where comment_id = new.id);
  delete from comment_search where comment_id = new.id and new.body is null;
  insert or ignore into comment_search (comment_id) select new.id where new.body is not null;
  insert into comment_fts (rowid, body)
    select (select rowid from comment_search where comment_id = new.id), new.body
    where new.body is not null;
end;

create trigger comment_search_ad after delete on comment begin
  delete from comment_fts where rowid = (select rowid from comment_search where comment_id = old.id);
  delete from comment_search where comment_id = old.id;
end;

-- Backfill -------------------------------------------------------------------------------------
insert into task_search (task_id) select id from task;
insert into task_fts (rowid, title, description)
  select s.rowid, t.title, t.description from task_search s join task t on t.id = s.task_id;

insert into comment_search (comment_id) select id from comment where body is not null;
insert into comment_fts (rowid, body)
  select s.rowid, c.body from comment_search s join comment c on c.id = s.comment_id;

-- Filters-only searches list newest updated first (research R3).
create index task_updated_idx on task (workspace_id, archived_at, updated_at);
