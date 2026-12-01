/**
 * Constitution II "Restores MUST be rehearsed" (feature 015 User Story 2, FR-010, SC-002): seed varied
 * data, back it up, wipe the database, restore the file in one transaction as `wrangler d1 execute
 * --file` does, and check every table and search come back the same. Its own file: it wipes the
 * database.
 */
import { env } from "cloudflare:workers";
import { mentionToken } from "@ppm/shared";
import { expect, it } from "vitest";
import { type BackupJob, beginBackup, runBackupStep } from "../../src/jobs/backups";
import { DATA_EXCLUDED, recordedRowCounts } from "../../src/lib/sql-dump";
import { type Backup, getBackup, readSchema } from "../../src/repositories/backups";
import { uploadRequest } from "../support/attachments";
import { call, json, req } from "../support/fixtures";
import { createProject, createTask, team } from "../support/projects";

async function backupText(): Promise<{ text: string; backup: Backup }> {
  const quiet = { send: async (_: BackupJob) => {} };
  const e = { ...env, BACKUP_QUEUE: quiet } as unknown as Env;
  const started = (await beginBackup(e, "manual", null)) as Backup;
  while ((await runBackupStep(e, started.id)) === "next") {}
  const backup = (await getBackup(env.DB, started.id)) as Backup;
  let text = "";
  for (const key of backup.pieceKeys) {
    const object = (await env.BACKUPS.get(key)) as R2ObjectBody;
    text += await new Response(object.body.pipeThrough(new DecompressionStream("gzip"))).text();
  }
  return { text, backup };
}

async function snapshot(tables: readonly string[]) {
  const out: Record<string, unknown[]> = {};
  for (const t of tables) {
    out[t] = (
      await env.DB.prepare(`select rowid as _r, * from "${t}" order by rowid`).all()
    ).results;
  }
  return out;
}

const search = async (word: string) =>
  (
    await env.DB.prepare(
      "select s.task_id from task_fts f join task_search s on s.rowid = f.rowid where task_fts match ? order by s.task_id",
    )
      .bind(word)
      .all<{ task_id: string }>()
  ).results.map((r) => r.task_id);

it("restores every table and the search index from a backup", async () => {
  // Varied data: long multi-byte text, quotes and newlines, subtasks, comments with mentions,
  // labels, an archived task.
  const t = await team();
  const { project } = await createProject(t);
  const long = `Вход «${"многоязычный текст\n".repeat(2_600)}» it's  two  spaces`.slice(0, 50_000);
  const big = await createTask(t, project.key, { title: "Restorable zephyr", description: long });
  const child = await createTask(t, project.key, { title: "Child zephyr", parent: big.ref });
  await call(
    req(`/api/workspaces/${t.workspaceId}/tasks/${child.ref}/comments`, {
      method: "POST",
      cookie: t.member.cookie,
      body: { body: `Ask ${mentionToken(t.admin.id, t.admin.name)}\nabout 'quotes'` },
    }),
  );
  const label = await json<{ label: { id: string } }>(
    await call(
      req(`/api/workspaces/${t.workspaceId}/labels`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { name: "Bug", color: "rose" },
      }),
    ),
  );
  await call(
    req(`/api/workspaces/${t.workspaceId}/tasks/${big.ref}/labels/${label.label.id}`, {
      method: "PUT",
      cookie: t.member.cookie,
    }),
  );
  // Feature 008 FR-024: file records come back too (their content stays in its bucket).
  const fileRes = await call(
    uploadRequest(t.workspaceId, big.ref, t.member.cookie, "file content", { name: "plan.pdf" }),
  );
  expect(fileRes.status).toBe(201);
  const gone = await createTask(t, project.key, { title: "Archived zephyr" });
  await call(
    req(`/api/workspaces/${t.workspaceId}/tasks/${gone.ref}/archive`, {
      method: "POST",
      cookie: t.member.cookie,
    }),
  );

  const { text, backup } = await backupText();
  const plan = backup.plan ?? [];
  const tables = plan.map((p) => p.name);
  const before = await snapshot(tables);
  const searchBefore = await search("zephyr");
  expect(searchBefore).toHaveLength(3);
  expect(before.task?.length).toBeGreaterThanOrEqual(3);
  expect(before.attachment).toHaveLength(1);
  expect(before.workspace_file_usage).toHaveLength(1);

  // Wipe: every trigger, view, index and table, as a new empty database would be.
  const schema = await readSchema(env.DB);
  const drops = [
    ...schema.objects.filter((o) => o.type === "trigger").map((o) => `DROP TRIGGER "${o.name}"`),
    ...schema.objects.filter((o) => o.type === "view").map((o) => `DROP VIEW "${o.name}"`),
    ...schema.objects
      .filter((o) => o.type === "index" && o.sql !== null)
      .map((o) => `DROP INDEX "${o.name}"`),
    // Tables the plan doesn't page (sessions and the like) first, then children before parents.
    ...schema.objects
      .filter(
        (o) =>
          o.type === "table" &&
          !tables.includes(o.name) &&
          !o.name.startsWith("sqlite_") &&
          !o.name.startsWith("_cf_") &&
          !/_fts_(data|idx|content|docsize|config)$/.test(o.name),
      )
      .map((o) => `DROP TABLE "${o.name}"`),
    ...tables.map((name) => `DROP TABLE "${name}"`),
  ];
  await env.DB.batch([
    env.DB.prepare("PRAGMA defer_foreign_keys = true"),
    ...drops.map((s) => env.DB.prepare(s)),
  ]);
  expect(
    (
      await env.DB.prepare("select count(*) as n from sqlite_master where name = 'task'").first<{
        n: number;
      }>()
    )?.n,
  ).toBe(0);

  // Restore in one transaction, the way `wrangler d1 execute --file` imports a file.
  const lines = text.split("\n").filter((l) => l.trim() !== "" && !l.startsWith("--"));
  await env.DB.batch(lines.map((l) => env.DB.prepare(l)));

  const after = await snapshot(tables);
  for (const table of tables) expect(after[table], table).toEqual(before[table]);
  expect(await search("zephyr")).toEqual(searchBefore);
  const restored = await env.DB.prepare("select description from task where id = ?")
    .bind(big.id)
    .first<{ description: string }>();
  expect(restored?.description).toBe(long);
  for (const excluded of DATA_EXCLUDED) {
    const n = await env.DB.prepare(`select count(*) as n from "${excluded}"`).first<{
      n: number;
    }>();
    expect(n?.n, excluded).toBe(0);
  }
  expect(
    (await env.DB.prepare("select name from sqlite_master where name = '_ppm_restore_value'").all())
      .results,
  ).toEqual([]);
  expect((await env.DB.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
  expect(recordedRowCounts(text)).toEqual(
    Object.fromEntries(tables.map((tb) => [tb, before[tb]?.length ?? 0])),
  );
  // Triggers are back: a new task is indexed for search.
  await env.DB.prepare(
    "insert into task (id, workspace_id, project_id, number, title, column_id, status_category, rank, created_by, created_at, updated_by, updated_at) select 'new-task', workspace_id, project_id, 999, 'Fresh zephyr', column_id, status_category, 'd9999', created_by, 0, created_by, 0 from task where id = ?",
  )
    .bind(big.id)
    .run();
  expect(await search("fresh")).toEqual(["new-task"]);
});
