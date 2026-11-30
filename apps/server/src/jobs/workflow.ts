/**
 * Workflow jobs on the `ppm-workflow` queue (feature 009 research R5, R9):
 *
 * - **move** drains the `column_move` work list a chunk at a time, up to `WORKFLOW_MAX_CHUNKS`
 *   per message, then sends itself again while work remains. Each project whose move finishes is
 *   told to refetch, and the outbox is woken for the `task.moved` events written.
 * - **announce** tells every project linked to a template that its columns changed, a page of
 *   projects per step.
 */
import { WORKFLOW_ANNOUNCE_PAGE, WORKFLOW_MAX_CHUNKS, WORKFLOW_STALE_MS } from "@ppm/shared";
import { publishFromJob } from "../live/publish";
import { wakeOutbox } from "../ports/jobs";
import { hasStaleMoves, linkedProjects, processChunk } from "../repositories/workflow-moves";

export type WorkflowJob =
  | { kind: "move" }
  | { kind: "announce"; templateId: string; after: string | null };

export const MOVE_JOB: WorkflowJob = { kind: "move" };

/** Asks the worker to drain the moves. Never throws: the cron wake-up catches a lost one. */
export async function wakeMoves(queue: Queue<WorkflowJob>): Promise<void> {
  try {
    await queue.send(MOVE_JOB, { contentType: "json" });
  } catch (error) {
    console.error("workflow wake-up failed", String(error));
  }
}

/** Starts telling linked projects about a template change. Never throws (best-effort live). */
export async function announceTemplate(queue: Queue<WorkflowJob>, templateId: string) {
  try {
    await queue.send({ kind: "announce", templateId, after: null }, { contentType: "json" });
  } catch (error) {
    console.error("workflow announce failed", String(error));
  }
}

async function tell(env: Env, projectId: string, projectKey: string) {
  await publishFromJob(env, { type: "WORKFLOW_CHANGED", projectId, projectKey });
}

/** Drains moves for one message's worth of chunks (research R5). Returns the chunks done. */
export async function runMoves(env: Env, now: () => number): Promise<number> {
  let chunks = 0;
  let wrote = false;
  const finished = new Set<string>();
  try {
    while (chunks < WORKFLOW_MAX_CHUNKS) {
      const result = await processChunk(env.DB, now());
      if (result.kind === "idle") break;
      chunks++;
      if (result.kind === "moved") wrote = true;
      if (result.kind === "finished") finished.add(result.projectId);
    }
  } finally {
    // Even when a later chunk fails (and the message retries), projects that already finished
    // are told: their `column_move` rows are gone, so a retry wouldn't tell them again.
    if (wrote) await wakeOutbox(env.EVENTS);
    if (finished.size > 0) await tellFinished(env, finished);
  }
  if (chunks >= WORKFLOW_MAX_CHUNKS) await wakeMoves(env.WORKFLOW_QUEUE);
  return chunks;
}

async function tellFinished(env: Env, finished: Set<string>): Promise<void> {
  try {
    const keys = await env.DB.prepare(
      "select id, key from project where id in (select value from json_each(?))",
    )
      .bind(JSON.stringify([...finished]))
      .all<{ id: string; key: string }>();
    await Promise.all(keys.results.map((p) => tell(env, p.id, p.key)));
  } catch (error) {
    console.error("workflow finish publish failed", String(error));
  }
}

/** One page of the announcement; the next page is its own message (research R9). */
export async function runAnnounce(
  env: Env,
  job: Extract<WorkflowJob, { kind: "announce" }>,
): Promise<number> {
  const page = await linkedProjects(env.DB, job.templateId, job.after, WORKFLOW_ANNOUNCE_PAGE);
  await Promise.all(page.map((p) => tell(env, p.id, p.key)));
  const last = page.at(-1);
  if (page.length === WORKFLOW_ANNOUNCE_PAGE && last) {
    // Best-effort, as live updates are: a lost page leaves boards to refetch on their own.
    try {
      await env.WORKFLOW_QUEUE.send(
        { kind: "announce", templateId: job.templateId, after: last.id },
        { contentType: "json" },
      );
    } catch (error) {
      console.error("workflow announce failed", String(error));
    }
  }
  return page.length;
}

export async function workflowBatch(batch: MessageBatch<WorkflowJob>, env: Env, now: () => number) {
  for (const message of batch.messages) {
    const job = message.body;
    if (job.kind === "announce") await runAnnounce(env, job);
    else await runMoves(env, now);
    message.ack();
  }
}

/** The minute cron's wake-up for moves that have waited (a lost message, research R5). */
export async function sweepMoves(env: Env, now: number): Promise<void> {
  if (await hasStaleMoves(env.DB, now - WORKFLOW_STALE_MS)) await wakeMoves(env.WORKFLOW_QUEUE);
}
