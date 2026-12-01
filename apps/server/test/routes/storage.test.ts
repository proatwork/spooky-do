/**
 * Feature 008 User Story 8 (FR-003, FR-025–FR-028, research R3, R12): Admin -> Files and uploads
 * straight to a connected bucket, against an in-process fake S3 standing in for the Worker's
 * outbound `fetch`.
 */
import { env } from "cloudflare:workers";
import { MAX_DIRECT_FILE_BYTES, UPLOAD_PERMIT_SECONDS } from "@ppm/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ApiAttachment,
  DEFAULT_LIMITS,
  setFileLimits,
  uploadRequest,
} from "../support/attachments";
import { FakeS3 } from "../support/fake-s3";
import {
  call,
  callWith,
  json,
  ORIGIN,
  req,
  signedInUser,
  type TestUser,
} from "../support/fixtures";
import { PNG_BYTES } from "../support/images";
import { createProject, createTask, type Team, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

const BUCKET = {
  endpoint: "https://s3.example.com",
  region: "eu-central-1",
  bucket: "files",
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: "very-secret-key",
};

interface Settings {
  location: { kind: string; id?: string; lastError?: { refused: boolean } | null };
  holds: { files: number; bytes: number };
  previous: { id: string; files: number }[];
  maxFileBytes: number;
  workspaceQuotaBytes: number;
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await env.DB.prepare("update deployment_settings set storage_location_id = null").run();
  await setFileLimits(DEFAULT_LIMITS);
});

/** A fake bucket behind the Worker's `fetch`, with CORS for the app's origin. */
function bucket(options: ConstructorParameters<typeof FakeS3>[2] = {}) {
  const s3 = new FakeS3(BUCKET.endpoint, BUCKET.bucket, { allowedOrigin: ORIGIN, ...options });
  vi.stubGlobal("fetch", s3.fetch);
  return s3;
}

const admin = () => signedInUser({ role: "deployment_admin" });

const settings = (as: TestUser) => call(req("/api/admin/storage", { cookie: as.cookie }));
const testConnection = (as: TestUser, body: unknown = BUCKET) =>
  call(req("/api/admin/storage/test", { method: "POST", cookie: as.cookie, body }));
const save = (as: TestUser, body: unknown) =>
  call(req("/api/admin/storage", { method: "PUT", cookie: as.cookie, body }));

async function connect(as: TestUser): Promise<Settings> {
  const res = await save(as, { location: { kind: "s3", ...BUCKET }, ...LIMITS });
  expect(res.status, await res.clone().text()).toBe(200);
  return json<Settings>(res);
}

const LIMITS = {
  maxFileBytes: DEFAULT_LIMITS.maxFileBytes,
  workspaceQuotaBytes: DEFAULT_LIMITS.quotaBytes,
};

describe("Admin -> Files (US8 scenarios 1–3, 6, FR-025)", () => {
  it("starts on built-in storage, for deployment admins only", async () => {
    const da = await admin();
    const t = await team();
    const res = await settings(da);
    expect(res.status).toBe(200);
    expect(await json<Settings>(res)).toMatchObject({
      location: { kind: "builtin" },
      previous: [],
      maxFileBytes: DEFAULT_LIMITS.maxFileBytes,
      workspaceQuotaBytes: DEFAULT_LIMITS.quotaBytes,
    });
    for (const who of [t.admin, t.member]) {
      expect((await settings(who)).status).toBe(403);
      expect((await testConnection(who)).status).toBe(403);
      expect((await save(who, { location: { kind: "builtin" }, ...LIMITS })).status).toBe(403);
    }
  });

  it("tests a bucket and says which step failed", async () => {
    const da = await admin();
    bucket();
    expect(await json(await testConnection(da))).toEqual({ ok: true, step: null, message: null });
    bucket({ refuse: true });
    expect(await json(await testConnection(da))).toMatchObject({ ok: false, step: "auth" });
    bucket({ broken: true });
    expect(await json(await testConnection(da))).toMatchObject({ ok: false, step: "write" });
    bucket({ allowedOrigin: "https://elsewhere.test" });
    const cors = await json<{ ok: boolean; step: string; message: string }>(
      await testConnection(da),
    );
    expect(cors).toMatchObject({ ok: false, step: "cors" });
    expect(cors.message).toContain(ORIGIN);
    // The test file never stays behind.
    const s3 = bucket();
    await testConnection(da);
    expect(s3.objects.size).toBe(0);
  });

  it("refuses an address the app mustn't call", async () => {
    const da = await admin();
    bucket();
    const res = await testConnection(da, { ...BUCKET, endpoint: "http://169.254.169.254" });
    expect(res.status).toBe(422);
    expect((await json<{ code: string }>(res)).code).toBe("UNSAFE_URL");
  });

  it("saves only a bucket that passes, never shows the secret, and audits the change", async () => {
    const da = await admin();
    bucket({ refuse: true });
    const refused = await save(da, { location: { kind: "s3", ...BUCKET }, ...LIMITS });
    expect(refused.status).toBe(422);
    expect(await json(refused)).toMatchObject({
      code: "STORAGE_TEST_FAILED",
      details: { step: "auth" },
    });
    expect((await json<Settings>(await settings(da))).location.kind).toBe("builtin");

    bucket();
    const saved = await connect(da);
    expect(saved.location).toMatchObject({
      kind: "s3",
      endpoint: BUCKET.endpoint,
      lastError: null,
    });
    const read = await (await settings(da)).text();
    expect(read).not.toContain(BUCKET.secretAccessKey);
    expect(JSON.stringify(saved)).not.toContain(BUCKET.secretAccessKey);
    const stored = await env.DB.prepare("select secret_key_enc from storage_location").first<{
      secret_key_enc: string;
    }>();
    expect(stored?.secret_key_enc).toMatch(/^\$ba\$/);
    const audit = await env.DB.prepare(
      "select action, details from audit_log_entry where action like 'storage.%' order by at",
    ).all<{ action: string; details: string }>();
    expect(audit.results.map((a) => a.action)).toContain("storage.location_changed");
    expect(audit.results.map((a) => a.details).join()).not.toContain(BUCKET.secretAccessKey);
  });

  it("changes the built-in limits, up to the Workers request limit, with an audit entry", async () => {
    const da = await admin();
    const res = await save(da, { maxFileBytes: 10_000_000, workspaceQuotaBytes: 1_000_000_000 });
    expect(await json(res)).toMatchObject({
      maxFileBytes: 10_000_000,
      location: { kind: "builtin" },
    });
    expect((await save(da, { maxFileBytes: 100_000_001, workspaceQuotaBytes: 1 })).status).toBe(
      422,
    );
    const entry = await env.DB.prepare(
      "select details from audit_log_entry where action = 'storage.limits_changed' order by at desc",
    ).first<{ details: string }>();
    expect(JSON.parse(entry?.details ?? "{}")).toMatchObject({
      maxFileBytes: { to: 10_000_000 },
    });
  });
});

/** Uploads one file the way the app does with a connected bucket: permit, PUT, complete. */
async function direct(t: Team, ref: string, bytes: Uint8Array, s3: FakeS3, put = bytes) {
  const start = await call(
    req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/attachments/uploads`, {
      method: "POST",
      cookie: t.member.cookie,
      body: { name: "shot.png", size: bytes.length, type: "image/png" },
    }),
  );
  expect(start.status, await start.clone().text()).toBe(201);
  const permit = await json<{
    attachment: ApiAttachment;
    uploadUrl: string;
    headers: Record<string, string>;
    expiresAt: number;
  }>(start);
  if (put.length > 0 || bytes.length === 0) {
    await s3.fetch(permit.uploadUrl, { method: "PUT", headers: permit.headers, body: put });
  }
  const complete = await call(
    req(`/api/workspaces/${t.workspaceId}/attachments/${permit.attachment.id}/complete`, {
      method: "POST",
      cookie: t.member.cookie,
    }),
  );
  return { permit, complete };
}

const files = async (t: Team, ref: string) =>
  json<{ files: ApiAttachment[]; direct: boolean; maxFileBytes: number }>(
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/attachments`, { cookie: t.member.cookie }),
    ),
  );

const download = (t: Team, id: string) =>
  call(
    req(`/api/workspaces/${t.workspaceId}/attachments/${id}/content`, { cookie: t.viewer.cookie }),
  );

describe("uploads to a connected bucket (US8 scenarios 4–5, FR-027, FR-028)", () => {
  it("uploads straight to the bucket, checks the file, and downloads it through the app", async () => {
    const da = await admin();
    const s3 = bucket();
    await connect(da);
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Video" });
    const listed = await files(t, task.ref);
    expect(listed).toMatchObject({ direct: true, maxFileBytes: MAX_DIRECT_FILE_BYTES });
    // Built-in uploads are off while a bucket is connected.
    expect((await call(uploadRequest(t.workspaceId, task.ref, t.member.cookie, "x"))).status).toBe(
      422,
    );

    const png = new Uint8Array([...PNG_BYTES, 1, 2, 3]);
    const { permit, complete } = await direct(t, task.ref, png, s3);
    expect(permit.expiresAt).toBeLessThanOrEqual(Date.now() + UPLOAD_PERMIT_SECONDS * 1000);
    // Nothing shows until the upload is completed.
    expect(complete.status).toBe(200);
    const done = (await json<{ attachment: ApiAttachment }>(complete)).attachment;
    expect(done).toMatchObject({ previewType: "image/png", size: png.length });
    expect((await files(t, task.ref)).files.map((f) => f.id)).toEqual([done.id]);
    const res = await download(t, done.id);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(png);
    // No workspace quota on a connected bucket.
    const usage = await env.DB.prepare(
      "select coalesce(sum(bytes), 0) as n from workspace_file_usage where workspace_id = ?",
    )
      .bind(t.workspaceId)
      .first<{ n: number }>();
    expect(usage?.n).toBe(0);
  });

  it("refuses a stored file of another size and deletes it; says when nothing was stored", async () => {
    const da = await admin();
    const s3 = bucket();
    await connect(da);
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Sizes" });
    const { permit, complete } = await direct(
      t,
      task.ref,
      new Uint8Array(10),
      s3,
      new Uint8Array(12),
    );
    expect(complete.status).toBe(409);
    expect((await json<{ code: string }>(complete)).code).toBe("UPLOAD_MISMATCH");
    expect(s3.objects.size).toBe(0);
    const row = await env.DB.prepare("select id from attachment where id = ?")
      .bind(permit.attachment.id)
      .first();
    expect(row).toBeNull();

    const missing = await direct(t, task.ref, new Uint8Array(4), s3, new Uint8Array(0));
    expect((await json<{ code: string }>(missing.complete)).code).toBe("UPLOAD_MISSING");
    expect((await files(t, task.ref)).files).toEqual([]);
  });

  it("completes a comment-box upload as a draft that the comment then claims", async () => {
    const da = await admin();
    const s3 = bucket();
    await connect(da);
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Drafts" });
    const start = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/attachments/uploads`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { name: "shot.png", size: 3 },
      }),
    );
    const { attachment, uploadUrl, headers } = await json<{
      attachment: ApiAttachment;
      uploadUrl: string;
      headers: Record<string, string>;
    }>(start);
    await s3.fetch(uploadUrl, { method: "PUT", headers, body: new Uint8Array(3) });
    const done = await call(
      req(`/api/workspaces/${t.workspaceId}/attachments/${attachment.id}/complete?draft=true`, {
        method: "POST",
        cookie: t.member.cookie,
      }),
    );
    expect(done.status).toBe(200);
    expect((await files(t, task.ref)).files).toEqual([]);
    const posted = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/comments`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { body: "With a file", attachmentIds: [attachment.id] },
      }),
    );
    expect(posted.status).toBe(201);
    expect((await files(t, task.ref)).files.map((f) => f.id)).toEqual([attachment.id]);
  });

  it("refuses a type a header can't carry, and answers a second complete with NOT_FOUND", async () => {
    const da = await admin();
    const s3 = bucket();
    await connect(da);
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Types" });
    const bad = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/attachments/uploads`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { name: "x", size: 1, type: "text/plain\nx-evil: 1" },
      }),
    );
    expect(bad.status).toBe(422);
    const { permit } = await direct(t, task.ref, new Uint8Array([1]), s3);
    const again = await call(
      req(`/api/workspaces/${t.workspaceId}/attachments/${permit.attachment.id}/complete`, {
        method: "POST",
        cookie: t.member.cookie,
      }),
    );
    expect(again.status).toBe(404);
  });

  it("refuses files over 5 GB, and lets only the uploader complete", async () => {
    const da = await admin();
    const s3 = bucket();
    await connect(da);
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Big" });
    const big = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/attachments/uploads`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { name: "huge.mov", size: MAX_DIRECT_FILE_BYTES + 1 },
      }),
    );
    expect(big.status).toBe(413);
    const start = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/attachments/uploads`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { name: "a.bin", size: 1 },
      }),
    );
    const { attachment, uploadUrl, headers } = await json<{
      attachment: ApiAttachment;
      uploadUrl: string;
      headers: Record<string, string>;
    }>(start);
    await s3.fetch(uploadUrl, { method: "PUT", headers, body: new Uint8Array(1) });
    const other = await call(
      req(`/api/workspaces/${t.workspaceId}/attachments/${attachment.id}/complete`, {
        method: "POST",
        cookie: t.admin.cookie,
      }),
    );
    expect(other.status).toBe(404);
  });

  it("keeps earlier files readable where they are, lists a replaced bucket, and shows its error", async () => {
    const da = await admin();
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Switch" });
    const before = await call(uploadRequest(t.workspaceId, task.ref, t.member.cookie, "built-in"));
    const builtin = (await json<{ attachment: ApiAttachment }>(before)).attachment;

    const s3 = bucket();
    const saved = await connect(da);
    const { complete } = await direct(t, task.ref, new Uint8Array([1, 2, 3]), s3);
    const inBucket = (await json<{ attachment: ApiAttachment }>(complete)).attachment;
    expect(await (await download(t, builtin.id)).text()).toBe("built-in");

    const back = await json<Settings>(await save(da, { location: { kind: "builtin" }, ...LIMITS }));
    expect(back.location.kind).toBe("builtin");
    expect(back.previous).toEqual([
      { id: saved.location.id, endpoint: BUCKET.endpoint, bucket: BUCKET.bucket, files: 1 },
    ]);
    expect((await download(t, inBucket.id)).status).toBe(200);

    // Revoked keys: the download fails plainly, and Admin -> Files says why.
    s3.options.refuse = true;
    const refused = await download(t, inBucket.id);
    expect(refused.status).toBe(503);
    expect((await json<{ message: string }>(refused)).message).toBe(
      "Files can't be reached right now. Try again in a few minutes.",
    );
    const row = await env.DB.prepare("select last_error from storage_location where id = ?")
      .bind(saved.location.id)
      .first<{ last_error: string }>();
    expect(row?.last_error).toMatch(/^auth: /);
    // A success clears the error.
    s3.options.refuse = false;
    expect((await download(t, inBucket.id)).status).toBe(200);
    const cleared = await env.DB.prepare("select last_error from storage_location where id = ?")
      .bind(saved.location.id)
      .first<{ last_error: string | null }>();
    expect(cleared?.last_error).toBeNull();
  });
});

describe("query budgets (spec Performance)", () => {
  it("reads and saves settings in 3, starts in 4 and completes in 5", async () => {
    const da = await admin();
    const s3 = bucket();
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: da.cookie }));
    expect(
      (await expectBudget(counter, 3, () => run(req("/api/admin/storage", { cookie: da.cookie }))))
        .status,
    ).toBe(200);
    const saved = await expectBudget(counter, 3, () =>
      run(
        req("/api/admin/storage", {
          method: "PUT",
          cookie: da.cookie,
          body: { location: { kind: "s3", ...BUCKET }, ...LIMITS },
        }),
      ),
    );
    expect(saved.status).toBe(200);

    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Budget" });
    await run(req("/api/me", { cookie: t.member.cookie }));
    const start = await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/attachments/uploads`, {
          method: "POST",
          cookie: t.member.cookie,
          body: { name: "b.bin", size: 2 },
        }),
      ),
    );
    expect(start.status).toBe(201);
    const { attachment, uploadUrl, headers } = await json<{
      attachment: ApiAttachment;
      uploadUrl: string;
      headers: Record<string, string>;
    }>(start);
    await s3.fetch(uploadUrl, { method: "PUT", headers, body: new Uint8Array(2) });
    const done = await expectBudget(counter, 5, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/attachments/${attachment.id}/complete`, {
          method: "POST",
          cookie: t.member.cookie,
        }),
      ),
    );
    expect(done.status).toBe(200);
  });
});
