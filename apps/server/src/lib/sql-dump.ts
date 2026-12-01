/**
 * Restorable SQL from the database's own rows (feature 015 research R2). Pure: the backup job reads
 * `sqlite_master`, table info and pages of rows, and this module turns them into lines of SQL that
 * `wrangler d1 execute --file` restores into an empty database.
 *
 * - One statement per line, every line under D1's 100 KB statement limit.
 * - Schema first, then data, then indexes, triggers and views, so triggers don't fire on the load.
 * - Long values are built up in a staging table and inserted whole, so table checks see them whole.
 * - The final piece removes rows whose parent didn't make it (a backup isn't a snapshot), parents
 *   first, so the deferred foreign-key check at the end of the restore passes.
 */

/** D1 refuses statements over 100 KB; this leaves room for the statement around a value. */
export const STATEMENT_MAX_BYTES = 90_000;
/** In a statement that is too long, text values longer than this are staged. */
export const STAGED_VALUE_MIN_BYTES = 1_000;
/** A staged value is written in pieces of at most this many bytes of SQL. */
export const STAGED_PIECE_BYTES = 30_000;
/** Where long values are assembled during a restore; dropped at the end. */
export const STAGING_TABLE = "_ppm_restore_value";
/**
 * Tables whose rows a backup leaves out (spec Clarifications); their schema stays. `backup` too: a
 * backup would record itself as still running, which would block backups after a restore.
 */
export const DATA_EXCLUDED = new Set(["session", "verification", "login_attempt", "backup"]);
/** Tables FTS5 keeps for itself; they are rebuilt by inserting into the virtual table. */
const FTS_SHADOW_SUFFIXES = ["_data", "_idx", "_content", "_docsize", "_config"];
/** The marker the first and last lines carry, which `backup:verify` reads. */
export const BACKUP_MARKER = "-- ppm-backup";

const encoder = new TextEncoder();
const byteLength = (s: string) =>
  s.length * 3 <= STATEMENT_MAX_BYTES ? s.length : encoder.encode(s).length;

export interface SchemaObject {
  type: "table" | "index" | "trigger" | "view";
  name: string;
  tbl_name: string;
  sql: string | null;
}

export interface ColumnInfo {
  name: string;
  type: string;
  pk: number;
}

export interface ForeignKeyInfo {
  /** The constraint's number: a composite key has one row per column with the same id. */
  id: number;
  /** The referenced table. */
  table: string;
  from: string;
  /** Null when the key points at the parent's primary key. */
  to: string | null;
}

export interface TableInfo {
  columns: ColumnInfo[];
  foreignKeys: ForeignKeyInfo[];
}

/** One table's place in a backup (stored as the backup's plan). */
export interface TablePlan {
  name: string;
  /** Columns inserted, in order; `rowid` first when the table has no rowid alias. */
  columns: string[];
  /** The references to clean up after the load: child columns → parent columns. */
  references: { parent: string; pairs: [string, string][] }[];
}

export const quoteIdent = (name: string) => `"${name.replaceAll('"', '""')}"`;

const isInternal = (name: string) => name.startsWith("sqlite_") || name.startsWith("_cf_");
const isVirtual = (o: SchemaObject) => /^\s*create\s+virtual\s+table/i.test(o.sql ?? "");
const isWithoutRowid = (o: SchemaObject) => /\bwithout\s+rowid\s*$/i.test(o.sql?.trim() ?? "");

/** The tables a backup creates: every real table, minus internal and FTS5 shadow tables. */
export function backedUpTables(objects: readonly SchemaObject[]): SchemaObject[] {
  const virtual = objects.filter((o) => o.type === "table" && isVirtual(o)).map((o) => o.name);
  const shadow = new Set(virtual.flatMap((v) => FTS_SHADOW_SUFFIXES.map((s) => `${v}${s}`)));
  return objects.filter(
    (o) =>
      o.type === "table" &&
      o.sql !== null &&
      !isInternal(o.name) &&
      !shadow.has(o.name) &&
      o.name !== STAGING_TABLE,
  );
}

/**
 * The tables whose rows are written, children before parents (research R3), with their columns
 * and references. A `WITHOUT ROWID` table that isn't excluded can't be paged: it fails the backup.
 */
export function planTables(
  objects: readonly SchemaObject[],
  info: Readonly<Record<string, TableInfo>>,
): TablePlan[] {
  const tables = backedUpTables(objects).filter((o) => !DATA_EXCLUDED.has(o.name));
  const unpageable = tables.filter(isWithoutRowid).map((o) => o.name);
  if (unpageable.length > 0) {
    throw new Error(`Can't back up WITHOUT ROWID tables: ${unpageable.join(", ")}`);
  }
  const plans = new Map<string, TablePlan>();
  for (const t of tables) {
    const tableInfo = info[t.name] ?? { columns: [], foreignKeys: [] };
    const pks = tableInfo.columns.filter((c) => c.pk > 0);
    const aliased = pks.length === 1 && pks[0]?.type.toUpperCase() === "INTEGER";
    const names = tableInfo.columns.map((c) => c.name);
    // One reference per constraint: two keys to the same parent are checked separately.
    const byConstraint = new Map<number, { parent: string; pairs: [string, string][] }>();
    for (const fk of tableInfo.foreignKeys) {
      const parentInfo = info[fk.table];
      const parentPk = parentInfo?.columns.find((c) => c.pk === 1)?.name ?? "rowid";
      const ref = byConstraint.get(fk.id) ?? { parent: fk.table, pairs: [] };
      ref.pairs.push([fk.from, fk.to ?? parentPk]);
      byConstraint.set(fk.id, ref);
    }
    plans.set(t.name, {
      name: t.name,
      // A table whose INTEGER PRIMARY KEY is its rowid restores it through that column.
      columns: aliased ? names : ["rowid", ...names],
      references: [...byConstraint.values()],
    });
  }
  return childrenFirst([...plans.values()]);
}

/** Orders tables so each comes before the tables it references; ties and cycles by name. */
function childrenFirst(plans: TablePlan[]): TablePlan[] {
  const names = new Set(plans.map((p) => p.name));
  // How many children still point at each table: a table is ready once none are left.
  const pending = new Map(plans.map((p) => [p.name, 0]));
  for (const p of plans) {
    for (const r of p.references) {
      if (r.parent !== p.name && names.has(r.parent)) {
        pending.set(r.parent, (pending.get(r.parent) ?? 0) + 1);
      }
    }
  }
  const byName = new Map(plans.map((p) => [p.name, p]));
  const out: TablePlan[] = [];
  const left = new Set(names);
  while (left.size > 0) {
    const ready = [...left].filter((n) => (pending.get(n) ?? 0) === 0).sort();
    // A cycle: take the first by name and carry on.
    const next = ready[0] ?? [...left].sort()[0];
    if (next === undefined) break;
    left.delete(next);
    const plan = byName.get(next) as TablePlan;
    out.push(plan);
    for (const r of plan.references) {
      if (r.parent !== next && left.has(r.parent)) {
        pending.set(r.parent, (pending.get(r.parent) ?? 0) - 1);
      }
    }
  }
  return out;
}

/** `sqlite_master` SQL on one line: comments dropped, line breaks outside quotes collapsed. */
export function oneLine(sql: string): string {
  let out = "";
  let quote: string | null = null;
  const space = () => {
    if (out !== "" && !out.endsWith(" ")) out += " ";
  };
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i] as string;
    if (quote) {
      // A line break inside a literal can't be kept on one line without changing its meaning.
      if (c === "\n" || c === "\r") {
        throw new Error(
          "The schema has a line break inside a quoted name or text, which a backup can't keep.",
        );
      }
      out += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      quote = c;
      out += c;
    } else if (c === "[") {
      quote = "]";
      out += c;
    } else if (c === "-" && sql[i + 1] === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
      space();
    } else if (c === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      i = end === -1 ? sql.length : end + 1;
      space();
    } else if (c === " " || c === "\n" || c === "\r" || c === "\t") space();
    else out += c;
  }
  // Whitespace is collapsed outside quotes only: literals keep their exact text.
  return out.trim();
}

const hasLineBreak = (value: string) => value.includes("\n") || value.includes("\r");

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Text on one line. Text with line breaks is written as its UTF-8 bytes cast back to text: one
 * expression however many lines it has (a chain of `|| char(10) ||` would pass SQLite's limit of
 * 1,000 nested expressions after about 500 lines).
 */
function textLiteral(value: string): string {
  if (hasLineBreak(value)) return `CAST(X'${hex(encoder.encode(value))}' AS TEXT)`;
  return `'${value.replaceAll("'", "''")}'`;
}

function bytesLiteral(bytes: Uint8Array): string {
  return `X'${hex(bytes)}'`;
}

/** A value as SQL: NULL, a number, quoted text on one line, or a blob. */
export function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "string") return textLiteral(value);
  if (value instanceof ArrayBuffer) return bytesLiteral(new Uint8Array(value));
  if (ArrayBuffer.isView(value)) {
    return bytesLiteral(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
  }
  if (Array.isArray(value)) return bytesLiteral(Uint8Array.from(value as number[]));
  return textLiteral(String(value));
}

/**
 * Splits text so each piece's literal stays within `maxBytes`. Text with line breaks is written as
 * hex (two characters a byte), so its pieces are measured that way, and every piece is written in
 * the same form as the whole value would be.
 */
export function textPieces(value: string, maxBytes = STAGED_PIECE_BYTES): string[] {
  const asHex = hasLineBreak(value);
  const pieces: string[] = [];
  let current = "";
  let size = asHex ? "CAST(X'' AS TEXT)".length : 2;
  const start = size;
  for (const ch of value) {
    const bytes = encoder.encode(ch).length;
    const cost = asHex ? 2 * bytes : ch === "'" ? 2 : bytes;
    if (size + cost > maxBytes && current !== "") {
      pieces.push(current);
      current = "";
      size = start;
    }
    current += ch;
    size += cost;
  }
  pieces.push(current);
  return pieces;
}

function insert(table: TablePlan, values: string[]): string {
  return `INSERT INTO ${quoteIdent(table.name)} (${table.columns.map(quoteIdent).join(", ")}) VALUES (${values.join(", ")});`;
}

/**
 * The statements that restore one row (`row` holds the plan's columns in order). Usually one
 * insert; a row too long for one statement stages its long text values first.
 */
export function rowStatements(table: TablePlan, row: readonly unknown[]): string[] {
  const literals = row.map(sqlLiteral);
  const statement = insert(table, literals);
  if (byteLength(statement) <= STATEMENT_MAX_BYTES) return [statement];
  const staging = quoteIdent(STAGING_TABLE);
  const lines: string[] = [];
  const values = literals.map((literal, i) => {
    const value = row[i];
    if (typeof value !== "string" || byteLength(literal) <= STAGED_VALUE_MIN_BYTES) return literal;
    const key = `'v${i}'`;
    const asHex = hasLineBreak(value);
    const piece = (p: string) =>
      asHex ? `CAST(X'${hex(encoder.encode(p))}' AS TEXT)` : `'${p.replaceAll("'", "''")}'`;
    const [first = "", ...rest] = textPieces(value);
    lines.push(`INSERT INTO ${staging} ("k", "v") VALUES (${key}, ${piece(first)});`);
    for (const p of rest) {
      lines.push(`UPDATE ${staging} SET "v" = "v" || ${piece(p)} WHERE "k" = ${key};`);
    }
    return `(SELECT "v" FROM ${staging} WHERE "k" = ${key})`;
  });
  lines.push(insert(table, values), `DELETE FROM ${staging};`);
  return lines;
}

/** The first piece: a header, deferred foreign keys, every table and the staging table. */
export function schemaLines(
  header: Record<string, unknown>,
  objects: readonly SchemaObject[],
): string[] {
  return [
    `${BACKUP_MARKER} v1 ${JSON.stringify(header)}`,
    "PRAGMA defer_foreign_keys = true;",
    ...backedUpTables(objects).map((o) => `${oneLine(o.sql as string)};`),
    `CREATE TABLE ${quoteIdent(STAGING_TABLE)} ("k" TEXT PRIMARY KEY, "v" TEXT);`,
  ];
}

/** Rows whose parent is missing, deleted parents first so chains clear in one pass. */
export function orphanCleanup(plan: readonly TablePlan[]): string[] {
  const written = new Set(plan.map((p) => p.name));
  const lines: string[] = [];
  for (const table of [...plan].reverse()) {
    for (const ref of table.references) {
      if (!written.has(ref.parent) && !DATA_EXCLUDED.has(ref.parent)) continue;
      const child = quoteIdent(table.name);
      const present = ref.pairs.map(([from]) => `${child}.${quoteIdent(from)} IS NOT NULL`);
      // The parent is aliased, so a self-reference (a subtask's parent) compares two rows.
      const match = ref.pairs.map(
        ([from, to]) => `"parent".${quoteIdent(to)} = ${child}.${quoteIdent(from)}`,
      );
      lines.push(
        `DELETE FROM ${child} WHERE ${present.join(" AND ")} AND NOT EXISTS (SELECT 1 FROM ${quoteIdent(ref.parent)} AS "parent" WHERE ${match.join(" AND ")});`,
      );
    }
  }
  return lines;
}

/** The last piece: orphan cleanup, indexes, triggers and views, then the row counts. */
export function finalLines(
  objects: readonly SchemaObject[],
  plan: readonly TablePlan[],
  rowCounts: Readonly<Record<string, number>>,
): string[] {
  const tables = new Set(backedUpTables(objects).map((o) => o.name));
  const after = (type: SchemaObject["type"]) =>
    objects
      .filter((o) => o.type === type && o.sql !== null && !isInternal(o.name))
      .filter((o) => type === "view" || tables.has(o.tbl_name))
      .map((o) => `${oneLine(o.sql as string)};`);
  return [
    ...orphanCleanup(plan),
    ...after("index"),
    ...after("trigger"),
    ...after("view"),
    `DROP TABLE ${quoteIdent(STAGING_TABLE)};`,
    `${BACKUP_MARKER} rows ${JSON.stringify(rowCounts)}`,
  ];
}

/** Reads the row counts back from a backup's text (for `backup:verify` and tests). */
export function recordedRowCounts(text: string): Record<string, number> | null {
  const at = text.lastIndexOf(`${BACKUP_MARKER} rows `);
  if (at === -1) return null;
  const line = text.slice(at + `${BACKUP_MARKER} rows `.length).split("\n")[0] ?? "";
  return JSON.parse(line) as Record<string, number>;
}
