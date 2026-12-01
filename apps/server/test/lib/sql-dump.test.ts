/** Feature 015 research R2: the SQL a backup is made of. */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  BACKUP_MARKER,
  backedUpTables,
  finalLines,
  oneLine,
  orphanCleanup,
  planTables,
  recordedRowCounts,
  rowStatements,
  type SchemaObject,
  STAGING_TABLE,
  STATEMENT_MAX_BYTES,
  schemaLines,
  sqlLiteral,
  type TableInfo,
  textPieces,
} from "../../src/lib/sql-dump";

const bytes = (s: string) => new TextEncoder().encode(s).length;
const table = (name: string, sql: string): SchemaObject => ({
  type: "table",
  name,
  tbl_name: name,
  sql,
});

describe("sqlLiteral", () => {
  it("writes nulls, numbers, text on one line and blobs", () => {
    expect(sqlLiteral(null)).toBe("NULL");
    expect(sqlLiteral(undefined)).toBe("NULL");
    expect(sqlLiteral(42)).toBe("42");
    expect(sqlLiteral(-1.5)).toBe("-1.5");
    expect(sqlLiteral(Number.NaN)).toBe("NULL");
    expect(sqlLiteral(true)).toBe("1");
    expect(sqlLiteral("it's")).toBe("'it''s'");
    // Line breaks: the UTF-8 bytes cast back to text, one expression however many lines.
    expect(sqlLiteral("a\nb\r\né")).toBe("CAST(X'610a620d0ac3a9' AS TEXT)");
    expect(sqlLiteral(new Uint8Array([0, 255, 16]))).toBe("X'00ff10'");
    expect(sqlLiteral([1, 2])).toBe("X'0102'");
    expect(sqlLiteral(new Uint8Array([7]).buffer)).toBe("X'07'");
  });
});

describe("oneLine", () => {
  it("keeps spaces inside literals exactly and refuses a line break inside one", () => {
    expect(oneLine("create table x (a text default 'a  b',\n\n   b text check (b <> '  '))")).toBe(
      "create table x (a text default 'a  b', b text check (b <> '  '))",
    );
    expect(() => oneLine("create table x (a text default 'one\ntwo')")).toThrow(/line break/);
  });

  it("drops comments and line breaks outside quotes, keeping quoted text", () => {
    const sql = `create table t (
  -- a comment with 'quotes' and ; inside
  a text not null check (a in ('x -- y', 'z')), /* block
  comment */ b integer
)`;
    expect(oneLine(sql)).toBe(
      "create table t ( a text not null check (a in ('x -- y', 'z')), b integer )",
    );
  });
});

describe("backedUpTables and planTables", () => {
  const objects: SchemaObject[] = [
    table("project", "CREATE TABLE project (id text primary key)"),
    table(
      "task",
      "CREATE TABLE task (id text primary key, project_id text references project (id))",
    ),
    table("task_search", "CREATE TABLE task_search (rowid integer primary key, task_id text)"),
    table("task_fts", "CREATE VIRTUAL TABLE task_fts USING fts5(title)"),
    table("task_fts_data", "CREATE TABLE 'task_fts_data'(id INTEGER PRIMARY KEY, block BLOB)"),
    table("task_fts_config", "CREATE TABLE 'task_fts_config'(k PRIMARY KEY, v) WITHOUT ROWID"),
    table("session", "CREATE TABLE session (id text primary key)"),
    table("login_attempt", "CREATE TABLE login_attempt (a text, primary key (a)) without rowid"),
    table("sqlite_sequence", "CREATE TABLE sqlite_sequence(name,seq)"),
    table("_cf_KV", "CREATE TABLE _cf_KV (key text primary key)"),
    table("d1_migrations", "CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY, name TEXT)"),
  ];
  const info: Record<string, TableInfo> = {
    project: { columns: [{ name: "id", type: "TEXT", pk: 1 }], foreignKeys: [] },
    task: {
      columns: [
        { name: "id", type: "TEXT", pk: 1 },
        { name: "project_id", type: "TEXT", pk: 0 },
      ],
      foreignKeys: [{ id: 0, table: "project", from: "project_id", to: "id" }],
    },
    task_search: {
      columns: [
        { name: "rowid", type: "INTEGER", pk: 1 },
        { name: "task_id", type: "TEXT", pk: 0 },
      ],
      foreignKeys: [{ id: 0, table: "task", from: "task_id", to: null }],
    },
    task_fts: { columns: [{ name: "title", type: "", pk: 0 }], foreignKeys: [] },
    d1_migrations: {
      columns: [
        { name: "id", type: "INTEGER", pk: 1 },
        { name: "name", type: "TEXT", pk: 0 },
      ],
      foreignKeys: [],
    },
  };

  it("creates real tables only, leaving out internal and FTS5 shadow tables", () => {
    expect(backedUpTables(objects).map((o) => o.name)).toEqual([
      "project",
      "task",
      "task_search",
      "task_fts",
      "session",
      "login_attempt",
      "d1_migrations",
    ]);
  });

  it("writes children before parents, with rowid unless the key is its alias", () => {
    const plan = planTables(objects, info);
    expect(plan.map((p) => p.name)).toEqual([
      "d1_migrations",
      "task_fts",
      "task_search",
      "task",
      "project",
    ]);
    const columns = Object.fromEntries(plan.map((p) => [p.name, p.columns]));
    expect(columns.task).toEqual(["rowid", "id", "project_id"]);
    expect(columns.task_search).toEqual(["rowid", "task_id"]);
    expect(columns.task_fts).toEqual(["rowid", "title"]);
    expect(columns.d1_migrations).toEqual(["id", "name"]);
    expect(plan.find((p) => p.name === "task_search")?.references).toEqual([
      { parent: "task", pairs: [["task_id", "id"]] },
    ]);
  });

  it("checks two keys to the same parent as two references", () => {
    const plan = planTables(
      [
        table("user", "CREATE TABLE user (id text primary key)"),
        table("install", "CREATE TABLE install (id text primary key, robot text, by text)"),
      ],
      {
        user: { columns: [{ name: "id", type: "TEXT", pk: 1 }], foreignKeys: [] },
        install: {
          columns: [
            { name: "id", type: "TEXT", pk: 1 },
            { name: "robot", type: "TEXT", pk: 0 },
            { name: "by", type: "TEXT", pk: 0 },
          ],
          foreignKeys: [
            { id: 0, table: "user", from: "robot", to: "id" },
            { id: 1, table: "user", from: "by", to: "id" },
          ],
        },
      },
    );
    expect(plan.find((p) => p.name === "install")?.references).toEqual([
      { parent: "user", pairs: [["robot", "id"]] },
      { parent: "user", pairs: [["by", "id"]] },
    ]);
  });

  it("refuses a WITHOUT ROWID table it would have to page", () => {
    expect(() =>
      planTables(
        [...objects, table("pairs", "CREATE TABLE pairs (a, b, primary key (a, b)) WITHOUT ROWID")],
        info,
      ),
    ).toThrow(/WITHOUT ROWID tables: pairs/);
  });

  it("cleans orphans parents first and writes indexes, triggers and the counts last", () => {
    const plan = planTables(objects, info);
    expect(orphanCleanup(plan)).toEqual([
      'DELETE FROM "task" WHERE "task"."project_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "project" AS "parent" WHERE "parent"."id" = "task"."project_id");',
      'DELETE FROM "task_search" WHERE "task_search"."task_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "task" AS "parent" WHERE "parent"."id" = "task_search"."task_id");',
    ]);
    const lines = finalLines(
      [
        ...objects,
        {
          type: "index",
          name: "task_idx",
          tbl_name: "task",
          sql: "CREATE INDEX task_idx\n ON task (project_id)",
        },
        { type: "index", name: "sqlite_autoindex_task_1", tbl_name: "task", sql: null },
        {
          type: "trigger",
          name: "t_ai",
          tbl_name: "task",
          sql: "CREATE TRIGGER t_ai AFTER INSERT ON task BEGIN\n  SELECT 1;\nEND",
        },
      ],
      plan,
      { task: 2 },
    );
    expect(lines.slice(-4)).toEqual([
      "CREATE INDEX task_idx ON task (project_id);",
      "CREATE TRIGGER t_ai AFTER INSERT ON task BEGIN SELECT 1; END;",
      `DROP TABLE "${STAGING_TABLE}";`,
      `${BACKUP_MARKER} rows {"task":2}`,
    ]);
    expect(recordedRowCounts(lines.join("\n"))).toEqual({ task: 2 });
    expect(recordedRowCounts("nothing")).toBeNull();
  });

  it("starts with the header, deferred foreign keys and the staging table", () => {
    const lines = schemaLines({ id: "b1" }, objects);
    expect(lines[0]).toBe(`${BACKUP_MARKER} v1 {"id":"b1"}`);
    expect(lines[1]).toBe("PRAGMA defer_foreign_keys = true;");
    expect(lines).toContain("CREATE VIRTUAL TABLE task_fts USING fts5(title);");
    expect(lines).toContain("CREATE TABLE session (id text primary key);");
    expect(lines.at(-1)).toBe(`CREATE TABLE "${STAGING_TABLE}" ("k" TEXT PRIMARY KEY, "v" TEXT);`);
  });
});

describe("rowStatements", () => {
  const plan = { name: "task", columns: ["rowid", "id", "body", "n"], references: [] };

  it("is one insert for an ordinary row", () => {
    expect(rowStatements(plan, [1, "t1", "hi", null])).toEqual([
      `INSERT INTO "task" ("rowid", "id", "body", "n") VALUES (1, 't1', 'hi', NULL);`,
    ]);
  });

  it("stages long multi-byte values so every line stays under the limit", () => {
    const long = `${"Вход ".repeat(10_000)}'quote'\n${"é".repeat(20_000)}`;
    const lines = rowStatements(plan, [2, "t2", long, 3]);
    expect(lines.length).toBeGreaterThan(3);
    for (const line of lines) {
      expect(bytes(line)).toBeLessThan(STATEMENT_MAX_BYTES);
      expect(line.includes("\n")).toBe(false);
    }
    expect(lines[0]?.startsWith(`INSERT INTO "${STAGING_TABLE}"`)).toBe(true);
    expect(lines.at(-2)).toBe(
      `INSERT INTO "task" ("rowid", "id", "body", "n") VALUES (2, 't2', (SELECT "v" FROM "${STAGING_TABLE}" WHERE "k" = 'v2'), 3);`,
    );
    expect(lines.at(-1)).toBe(`DELETE FROM "${STAGING_TABLE}";`);
  });

  it("splits text into pieces that join back to the value", () => {
    const value = `a'b\n${"ж".repeat(50)}`;
    const pieces = textPieces(value, 20);
    expect(pieces.length).toBeGreaterThan(3);
    expect(pieces.join("")).toBe(value);
  });
});

describe("restoring values in the database (D1's SQLite)", () => {
  const plan = { name: "dump_probe", columns: ["rowid", "body"], references: [] };

  async function roundTrip(value: string) {
    await env.DB.exec(
      `CREATE TABLE IF NOT EXISTS dump_probe (body TEXT CHECK (length(body) > 0)); CREATE TABLE IF NOT EXISTS "${STAGING_TABLE}" ("k" TEXT PRIMARY KEY, "v" TEXT); DELETE FROM dump_probe;`,
    );
    const lines = rowStatements(plan, [1, value]);
    await env.DB.batch(lines.map((l) => env.DB.prepare(l)));
    return (
      await env.DB.prepare("select body from dump_probe where rowid = 1").first<{ body: string }>()
    )?.body;
  }

  it("brings back a value of 2,000 lines, written whole", async () => {
    const value = Array.from({ length: 2000 }, (_, i) => `line ${i} it's`).join("\n");
    expect(rowStatements(plan, [1, value])).toHaveLength(1);
    expect(await roundTrip(value)).toBe(value);
  });

  it("brings back a long value of many lines through staging, every line under the limit", async () => {
    const value = Array.from({ length: 6000 }, (_, i) => `строка ${i}\r`).join("\n");
    const lines = rowStatements(plan, [1, value]);
    expect(lines.length).toBeGreaterThan(3);
    for (const line of lines) expect(bytes(line)).toBeLessThan(STATEMENT_MAX_BYTES);
    expect(await roundTrip(value)).toBe(value);
  });
});
