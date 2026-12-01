/**
 * Admin → Backups (feature 015 contracts "Backups", User Story 3): deployment admins list backups
 * with the database's size, start one, and download a complete one as a single `.sql.gz`.
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { BACKUP_LIST_LIMIT, DATABASE_LIMIT_BYTES } from "@ppm/shared";
import type { AppEnv } from "../../http/context";
import { AppError } from "../../http/errors";
import { errorResponses, jsonContent } from "../../http/schemas";
import { requireSession } from "../../http/session";
import { backupDownloadStream, beginBackup } from "../../jobs/backups";
import { requireDeploymentAdmin } from "../../permissions/deployment-admin";
import { type Backup, backupForDownload, listBackups } from "../../repositories/backups";

export const BackupSchema = z
  .object({
    id: z.string(),
    status: z.enum(["running", "complete", "failed"]),
    trigger: z.enum(["schedule", "manual"]),
    startedAt: z.number(),
    finishedAt: z.number().nullable(),
    pieces: z.number(),
    bytes: z.number(),
    rows: z.number(),
    error: z.string().nullable(),
  })
  .openapi("Backup");

const toApi = (b: Backup): z.infer<typeof BackupSchema> => ({
  id: b.id,
  status: b.status,
  trigger: b.trigger,
  startedAt: b.startedAt,
  finishedAt: b.finishedAt,
  pieces: b.pieces,
  bytes: b.bytes,
  rows: b.rows,
  error: b.error,
});

const guard = [requireSession, requireDeploymentAdmin];

const listRoute = createRoute({
  method: "get",
  path: "/api/admin/backups",
  middleware: guard,
  responses: {
    200: jsonContent(
      z.object({
        backups: z.array(BackupSchema),
        databaseBytes: z.number(),
        databaseLimitBytes: z.number(),
        lastCompleteAt: z.number().nullable(),
      }),
    ),
    ...errorResponses(401, 403),
  },
});

const startRoute = createRoute({
  method: "post",
  path: "/api/admin/backups",
  middleware: guard,
  responses: {
    202: jsonContent(z.object({ backup: BackupSchema }), "Started"),
    ...errorResponses(401, 403, 409),
  },
});

const downloadRoute = createRoute({
  method: "get",
  path: "/api/admin/backups/{backupId}/download",
  middleware: guard,
  request: { params: z.object({ backupId: z.string() }) },
  responses: {
    200: {
      description: "The backup as one gzip file of SQL.",
      content: { "application/gzip": { schema: z.string().openapi({ format: "binary" }) } },
    },
    ...errorResponses(401, 403, 404),
  },
});

export const adminBackupRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const result = await listBackups(c.env.DB, BACKUP_LIST_LIMIT);
    return c.json(
      {
        backups: result.backups.map(toApi),
        databaseBytes: result.databaseBytes,
        databaseLimitBytes: DATABASE_LIMIT_BYTES,
        lastCompleteAt: result.lastCompleteAt,
      },
      200,
    );
  })
  .openapi(startRoute, async (c) => {
    const backup = await beginBackup(c.env, "manual", c.var.principal);
    if (!backup) throw new AppError("BACKUP_RUNNING");
    return c.json({ backup: toApi(backup) }, 202);
  })
  .openapi(downloadRoute, async (c) => {
    const backup = await backupForDownload(
      c.env.DB,
      c.req.valid("param").backupId,
      c.var.principal,
    );
    if (!backup) throw new AppError("NOT_FOUND");
    const date = new Date(backup.startedAt).toISOString().slice(0, 10);
    return new Response(backupDownloadStream(c.env, backup), {
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="ppm-backup-${date}-${backup.id.slice(0, 8)}.sql.gz"`,
        "Cache-Control": "no-store",
      },
    }) as never;
  });
