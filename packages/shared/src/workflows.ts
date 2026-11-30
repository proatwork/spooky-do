/**
 * Labels and workflow templates (feature 009 data-model.md "Shared constants"). These lists are
 * the one source of truth: the migration's CHECK lists are tested against them, and the server
 * and web app validate with them.
 */
import { z } from "zod";
import { ACCENTS } from "./appearance";
import { STATUS_CATEGORIES, type StatusCategory } from "./projects";

/** data-model.md `label.color`, `workflow_column.color`: neutral plus 002's tested accents (R2). */
export const COLOR_PRESETS = ["neutral", ...ACCENTS] as const;
export type ColorPreset = (typeof COLOR_PRESETS)[number];
export const DEFAULT_COLOR: ColorPreset = "neutral";

/** data-model.md `workflow_column.icon` (research R2). */
export const COLUMN_ICONS = [
  "circle-dashed",
  "circle",
  "circle-half",
  "circle-check",
  "circle-x",
  "eye",
  "flag",
  "clock",
  "pause",
  "rocket",
  "bug",
  "inbox",
  "star",
] as const;
export type ColumnIcon = (typeof COLUMN_ICONS)[number];

/** A new column's icon until someone picks another (research R2). */
export const DEFAULT_ICON: Record<StatusCategory, ColumnIcon> = {
  backlog: "circle-dashed",
  todo: "circle",
  in_progress: "circle-half",
  done: "circle-check",
  cancelled: "circle-x",
};

/** data-model.md `label.name`. */
export const MAX_LABEL_NAME_LENGTH = 40;
/** Spec FR-006. */
export const MAX_LABELS_PER_WORKSPACE = 200;
export const MAX_LABELS_PER_TASK = 20;
/** data-model.md `workflow_template.name` (003). */
export const MAX_TEMPLATE_NAME_LENGTH = 80;
/** data-model.md `workflow_column.name` (003). */
export const MAX_COLUMN_NAME_LENGTH = 40;
/** Spec FR-011. */
export const MAX_COLUMNS_PER_TEMPLATE = 20;
/** Per workspace, and for the company (spec Clarifications). */
export const MAX_TEMPLATES_PER_SCOPE = 50;

/** data-model.md `column_move.kind`: why tasks are being re-mapped (research R5). */
export const COLUMN_MOVE_KINDS = ["removed", "category", "detached", "linked"] as const;
export type ColumnMoveKind = (typeof COLUMN_MOVE_KINDS)[number];

/** Tasks moved per batch, batches per queue message, projects told per announce step. */
export const WORKFLOW_MOVE_CHUNK = 200;
export const WORKFLOW_MAX_CHUNKS = 25;
export const WORKFLOW_ANNOUNCE_PAGE = 100;
/** The minute cron wakes the re-map worker when work has waited this long (research R5). */
export const WORKFLOW_STALE_MS = 60_000;

/** The template the deployment starts with and falls back to (003 research R13, FR-017). */
export const STARTER_TEMPLATE_ID = "wft_starter";

/**
 * What makes two label or template names the same (data-model.md `label.name_key`): case and
 * compatibility forms don't count, so "Bug", "bug" and "ＢＵＧ" collide.
 */
export function labelNameKey(name: string): string {
  return name.trim().normalize("NFKC").toLowerCase();
}

export const colorSchema = z.enum(COLOR_PRESETS);
export const columnIconSchema = z.enum(COLUMN_ICONS);
export const labelNameSchema = z.string().trim().min(1).max(MAX_LABEL_NAME_LENGTH);
export const templateNameSchema = z.string().trim().min(1).max(MAX_TEMPLATE_NAME_LENGTH);
export const columnNameSchema = z.string().trim().min(1).max(MAX_COLUMN_NAME_LENGTH);

export const labelInputSchema = z
  .object({ name: labelNameSchema, color: colorSchema.optional() })
  .strict();
export const labelPatchSchema = z
  .object({ name: labelNameSchema.optional(), color: colorSchema.optional() })
  .strict();

export const columnInputSchema = z
  .object({
    name: columnNameSchema,
    category: z.enum(STATUS_CATEGORIES),
    color: colorSchema.optional(),
    icon: columnIconSchema.optional(),
  })
  .strict();

interface MappableColumn {
  id: string;
  name: string;
  category: StatusCategory;
}

/**
 * The mapping a switch or link starts from (spec FR-021): each column goes to the target column
 * with the same name, else the first with the same category, else the target's first column.
 */
export function defaultMapping(
  from: readonly MappableColumn[],
  to: readonly MappableColumn[],
): Record<string, string> {
  const first = to[0];
  if (!first) return {};
  const mapping: Record<string, string> = {};
  for (const column of from) {
    const key = labelNameKey(column.name);
    const target =
      to.find((t) => labelNameKey(t.name) === key) ??
      to.find((t) => t.category === column.category) ??
      first;
    mapping[column.id] = target.id;
  }
  return mapping;
}
