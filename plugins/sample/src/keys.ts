/**
 * The sample plugin's storage keys (feature 011 research R12). Kept out of src/index.ts, whose
 * exports the Workers runtime reads as the Worker's entrypoints.
 */
export const COUNT_PREFIX = "count:";
export const SUMMARY_PREFIX = "summary:";
const ISO_DATE_LENGTH = "YYYY-MM-DD".length;

export const countKey = (eventName: string) => `${COUNT_PREFIX}${eventName}`;

/** The summary key for the UTC day of `epochMs`. */
export const summaryKey = (epochMs: number) =>
  `${SUMMARY_PREFIX}${new Date(epochMs).toISOString().slice(0, ISO_DATE_LENGTH)}`;
