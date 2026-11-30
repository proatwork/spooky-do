/**
 * Task order within a column (feature 003 research R3): fractional rank keys, so moving a task
 * writes only its own row. Ties between equal keys are broken by ID, so everyone sees the same
 * order (SC-008).
 */
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";

/** Past this length a column is renumbered on the next move into it (research R3). */
export const MAX_RANK_LENGTH = 64;

/**
 * A key strictly between `before` and `after` (either may be null for an open end), or null when
 * none exists because the neighbours share a key or are out of order. Then the column needs
 * renumbering.
 */
export function rankBetween(before: string | null, after: string | null): string | null {
  if (before !== null && after !== null && before >= after) return null;
  return generateKeyBetween(before, after);
}

/** `count` keys after `last` (or from the start), in order: appending tasks to a column. */
export function ranksAfter(last: string | null, count: number): string[] {
  return generateNKeysBetween(last, null, count);
}

/** `count` evenly spaced keys for renumbering a whole column, in order. */
export function freshRanks(count: number): string[] {
  return generateNKeysBetween(null, null, count);
}

export interface Ranked {
  rank: string;
  id: string;
}

/** The board's order: by rank, then by ID for equal ranks. */
export function compareRanked(a: Ranked, b: Ranked): number {
  if (a.rank !== b.rank) return a.rank < b.rank ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function needsRenumbering(rank: string | null): boolean {
  return rank === null || rank.length > MAX_RANK_LENGTH;
}
