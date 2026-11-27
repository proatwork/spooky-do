/**
 * Change records (feature 003 data-model.md `change_event`, constitution IV and VIII): every write
 * to a project, task or assignee adds one of these to the same `batch()`. They're the outbox later
 * features deliver to plugins, webhooks and the activity feed, and they attribute every change.
 */
import { CHANGE_ACTIONS, type ChangeAction, type ChangeSubject, type ChangeVia } from "@ppm/shared";
import { type Compilable, type RawBuilder, sql } from "kysely";
import { newId } from "../lib/ids";
import type { Db } from "./db";

/** Lets a raw SQL statement take part in a `batch()` like a Kysely query. */
export function raw(db: Db, query: RawBuilder<unknown>): Compilable {
  return { compile: () => query.compile(db.k) };
}

export interface ChangeInput {
  workspaceId: string;
  projectId: string | null;
  subject: { type: ChangeSubject; id: string };
  action: ChangeAction;
  actorId: string;
  via: ChangeVia;
  /** Changed fields and their new values; references as IDs only, to keep payloads small. */
  changes: Record<string, unknown>;
  at: number;
}

/**
 * The insert for one change record. `sequence` is computed in the same statement, per subject
 * (data-model.md `change_event.sequence`), so concurrent batches can't share one.
 */
export function changeEventInsert(
  db: Db,
  input: ChangeInput,
  /** Written only when this holds, e.g. when the change it records actually happened. */
  guard: RawBuilder<unknown> = sql`1`,
): Compilable {
  if (!(CHANGE_ACTIONS as readonly string[]).includes(input.action)) {
    throw new Error(`Unknown change action: ${input.action}`);
  }
  return raw(
    db,
    sql`insert into change_event
      (id, workspace_id, project_id, subject_type, subject_id, sequence, action, actor_id, via,
       changes, created_at)
      select ${newId()}, ${input.workspaceId}, ${input.projectId}, ${input.subject.type},
        ${input.subject.id}, next_sequence, ${input.action}, ${input.actorId},
        ${input.via}, ${JSON.stringify(input.changes)}, ${input.at}
      from (select coalesce(max(sequence), 0) + 1 as next_sequence from change_event
        where subject_type = ${input.subject.type} and subject_id = ${input.subject.id})
      -- The guard sits outside the aggregate, which always yields one row.
      where (${guard})`,
  );
}
