/**
 * The single-row deployment state and its claim guard (research R5, data-model.md
 * `deployment_state.id`, `deployment_state.claim_started_at`, `deployment_state.claimed_at`,
 * `deployment_state.claimed_by`). D1 has no transactions, so "claim exactly once" is a guard row:
 * only the request that inserts it (or takes over a stale one) may create the first admin.
 */
import { auditInsert } from "./audit";
import { getDb } from "./db";
import type { Actor } from "./scope";
import { markEmailVerifiedQuery } from "./users";

/** Research R5: a claim guard older than this is treated as abandoned (the Worker died mid-claim). */
export const STALE_CLAIM_MS = 2 * 60 * 1000;
const ROW_ID = 1;

export interface DeploymentState {
  claimed: boolean;
  claimStartedAt: number | null;
}

export async function getState(d1: D1Database): Promise<DeploymentState> {
  const row = await getDb(d1)
    .k.selectFrom("deployment_state")
    .select(["claimed_at", "claim_started_at"])
    .where("id", "=", ROW_ID)
    .executeTakeFirst();
  return { claimed: row?.claimed_at != null, claimStartedAt: row?.claim_started_at ?? null };
}

/**
 * Takes the claim guard. Returns false when the deployment is claimed or another claim is in
 * flight. One statement: insert the row, or take over a stale unclaimed one.
 */
export async function tryStartClaim(d1: D1Database, now: number): Promise<boolean> {
  const result = await getDb(d1)
    .k.insertInto("deployment_state")
    .values({ id: ROW_ID, claim_started_at: now })
    .onConflict((oc) =>
      oc
        .column("id")
        .doUpdateSet({ claim_started_at: now })
        .where("deployment_state.claimed_at", "is", null)
        .where("deployment_state.claim_started_at", "<", now - STALE_CLAIM_MS),
    )
    .returning("id")
    .executeTakeFirst();
  return result !== undefined;
}

/** Marks the deployment claimed. Include it in the same batch as the audit entry. */
export function markClaimedQuery(d1: D1Database, userId: string, now: number) {
  return getDb(d1)
    .k.updateTable("deployment_state")
    .set({ claimed_at: now, claimed_by: userId })
    .where("id", "=", ROW_ID)
    .where("claimed_at", "is", null);
}

/** Releases the guard after a failed claim, so the deployment can be claimed again. */
export async function releaseClaim(d1: D1Database, startedAt: number): Promise<void> {
  await getDb(d1)
    .k.deleteFrom("deployment_state")
    .where("id", "=", ROW_ID)
    .where("claimed_at", "is", null)
    .where("claim_started_at", "=", startedAt)
    .execute();
}

/**
 * Finishes a claim in one batch: the first admin's email counts as verified (spec FR-021a), the
 * deployment is marked claimed, and `deployment.claimed` is audited.
 */
export async function completeClaim(
  d1: D1Database,
  admin: Pick<Actor, "userId" | "name" | "email">,
  now: number,
): Promise<void> {
  await getDb(d1).batch([
    markEmailVerifiedQuery(d1, admin.userId),
    markClaimedQuery(d1, admin.userId, now),
    auditInsert(d1, {
      action: "deployment.claimed",
      actor: admin,
      target: { type: "deployment", id: "1" },
    }),
  ]);
}
