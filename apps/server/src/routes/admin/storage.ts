/**
 * Admin -> Files (feature 008 User Story 8, contracts/http-api.md "Admin -> Files", research
 * R12): which location takes new uploads, "Test connection" for a bucket, and the built-in
 * limits. Deployment admins only (FR-025). The secret key is write-only.
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { checkOutboundUrl, MAX_BUILTIN_FILE_BYTES } from "@ppm/shared";
import {
  type DirectUploadStore,
  StorageError,
  s3AttachmentStore,
} from "../../attachments/s3-store";
import type { AppEnv } from "../../http/context";
import { AppError } from "../../http/errors";
import { errorResponses, jsonContent } from "../../http/schemas";
import { requireSession } from "../../http/session";
import { newId } from "../../lib/ids";
import { requireDeploymentAdmin } from "../../permissions/deployment-admin";
import { encryptSecret } from "../../ports/secrets";
import { saveStorage, storageSettings } from "../../repositories/storage";

/** What "Test connection" writes, reads back and deletes. */
const TEST_BYTES = 16;
/** Where the test file goes; it never stays. */
const TEST_PREFIX = "ppm-connection-test/";
const FIELD_MAX = 255;

export const TEST_STEPS = ["write", "read", "delete", "cors", "auth"] as const;
export type TestStep = (typeof TEST_STEPS)[number];

const bucketFields = z.object({
  endpoint: z.string().max(500),
  region: z.string().min(1).max(100),
  bucket: z.string().min(1).max(FIELD_MAX),
  accessKeyId: z.string().min(1).max(FIELD_MAX),
  secretAccessKey: z.string().min(1).max(500),
});

const LocationErrorSchema = z.object({
  refused: z.boolean(),
  message: z.string(),
  at: z.number(),
});

export const StorageSettingsSchema = z
  .object({
    location: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("builtin") }),
      z.object({
        kind: z.literal("s3"),
        id: z.string(),
        endpoint: z.string(),
        region: z.string(),
        bucket: z.string(),
        accessKeyId: z.string(),
        testedAt: z.number(),
        lastError: LocationErrorSchema.nullable(),
      }),
    ]),
    holds: z.object({ files: z.number(), bytes: z.number() }),
    previous: z.array(
      z.object({ id: z.string(), endpoint: z.string(), bucket: z.string(), files: z.number() }),
    ),
    maxFileBytes: z.number(),
    workspaceQuotaBytes: z.number(),
  })
  .openapi("StorageSettings");

const TestResultSchema = z
  .object({ ok: z.boolean(), step: z.enum(TEST_STEPS).nullable(), message: z.string().nullable() })
  .openapi("StorageTestResult");

const saveBody = z.object({
  location: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("builtin") }),
      bucketFields.extend({ kind: z.literal("s3") }),
    ])
    .optional(),
  maxFileBytes: z.number().int(),
  workspaceQuotaBytes: z.number().int(),
});

const guard = [requireSession, requireDeploymentAdmin];

const getRoute = createRoute({
  method: "get",
  path: "/api/admin/storage",
  middleware: guard,
  responses: { 200: jsonContent(StorageSettingsSchema), ...errorResponses(401, 403) },
});

const testRoute = createRoute({
  method: "post",
  path: "/api/admin/storage/test",
  middleware: guard,
  request: {
    body: { content: { "application/json": { schema: bucketFields } }, required: true },
  },
  responses: { 200: jsonContent(TestResultSchema), ...errorResponses(401, 403, 422) },
});

const putRoute = createRoute({
  method: "put",
  path: "/api/admin/storage",
  middleware: guard,
  request: { body: { content: { "application/json": { schema: saveBody } }, required: true } },
  responses: { 200: jsonContent(StorageSettingsSchema), ...errorResponses(401, 403, 422) },
});

/** The bucket's store, after the address passes the outbound check (feature 012 R7). */
function bucketFor(fields: z.infer<typeof bucketFields>): DirectUploadStore {
  const reason = checkOutboundUrl(fields.endpoint);
  if (reason === "invalid") {
    throw new AppError("VALIDATION_FAILED", {
      issues: [{ path: "endpoint", message: "url expected" }],
    });
  }
  if (reason) throw new AppError("UNSAFE_URL", { issues: [{ path: "endpoint", message: reason }] });
  return s3AttachmentStore({
    endpoint: fields.endpoint,
    region: fields.region,
    bucket: fields.bucket,
    accessKeyId: fields.accessKeyId,
    secretAccessKey: fields.secretAccessKey,
  });
}

/**
 * "Test connection" (research R12): write a small file, read it back, delete it, then ask the
 * bucket whether it takes uploads from the app's address. The first step that fails is the
 * answer; refused keys at any step are `auth`.
 */
export async function testBucket(
  store: DirectUploadStore,
  origin: string,
): Promise<{ ok: true } | { ok: false; step: TestStep; message: string }> {
  const key = `${TEST_PREFIX}${newId()}`;
  const content = crypto.getRandomValues(new Uint8Array(TEST_BYTES));
  let step: TestStep = "write";
  /** After a failure past the write, the test file goes anyway, if the bucket lets it. */
  const cleanUp = () => store.delete(key).catch(() => {});
  try {
    await store.put(key, content, TEST_BYTES);
    step = "read";
    const read = await store.read(key);
    const back = read ? new Uint8Array(await new Response(read).arrayBuffer()) : null;
    if (!back || back.length !== TEST_BYTES || back.some((b, i) => b !== content[i])) {
      await cleanUp();
      return { ok: false, step, message: "The file read back isn't the one written." };
    }
    step = "delete";
    await store.delete(key);
    step = "cors";
    if (!(await store.probeCors(origin))) {
      return { ok: false, step, message: `No CORS rule allows PUT from ${origin}.` };
    }
    return { ok: true };
  } catch (error) {
    if (!(error instanceof StorageError)) throw error;
    if (step === "read") await cleanUp();
    return { ok: false, step: error.failure === "auth" ? "auth" : step, message: error.message };
  }
}

/** The app's own address: where the browser uploads from, which the bucket's CORS must allow. */
const appOrigin = (url: string) => new URL(url).origin;

export const adminStorageRoutes = new OpenAPIHono<AppEnv>()
  .openapi(getRoute, async (c) => c.json(await storageSettings(c.env.DB), 200))
  .openapi(testRoute, async (c) => {
    const result = await testBucket(bucketFor(c.req.valid("json")), appOrigin(c.req.url));
    return c.json(
      result.ok
        ? { ok: true, step: null, message: null }
        : { ok: false, step: result.step, message: result.message },
      200,
    );
  })
  .openapi(putRoute, async (c) => {
    const body = c.req.valid("json");
    if (body.maxFileBytes < 1 || body.maxFileBytes > MAX_BUILTIN_FILE_BYTES) {
      throw new AppError("VALIDATION_FAILED", {
        issues: [{ path: "maxFileBytes", message: "out of range" }],
        max: MAX_BUILTIN_FILE_BYTES,
      });
    }
    if (body.workspaceQuotaBytes < 1) {
      throw new AppError("VALIDATION_FAILED", {
        issues: [{ path: "workspaceQuotaBytes", message: "out of range" }],
      });
    }
    let location: Parameters<typeof saveStorage>[3]["location"];
    if (body.location?.kind === "s3") {
      const fields = body.location;
      // Saved only after passing the test again, here, with these keys (FR-025).
      const result = await testBucket(bucketFor(fields), appOrigin(c.req.url));
      if (!result.ok) {
        throw new AppError("STORAGE_TEST_FAILED", { step: result.step, message: result.message });
      }
      location = {
        kind: "s3",
        id: newId(),
        endpoint: fields.endpoint,
        region: fields.region,
        bucket: fields.bucket,
        accessKeyId: fields.accessKeyId,
        secretKeyEnc: await encryptSecret(c.var.config.secretsKey, fields.secretAccessKey),
        testedAt: Date.now(),
      };
    } else if (body.location) {
      location = { kind: "builtin" };
    }
    const before = await storageSettings(c.env.DB);
    const after = await saveStorage(c.env.DB, c.var.principal, before, {
      ...(location ? { location } : {}),
      maxFileBytes: body.maxFileBytes,
      workspaceQuotaBytes: body.workspaceQuotaBytes,
    });
    return c.json(after, 200);
  });
