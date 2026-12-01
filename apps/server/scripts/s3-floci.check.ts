/**
 * `pnpm test:s3` (feature 008 research R1b): the connected-bucket flow against Floci, a local AWS
 * emulator the owner runs in Docker (`floci/floci`, `-p 55000:4566`). Skipped with a message when
 * Floci isn't reachable. Floci doesn't check signatures; the AWS example test does.
 *
 *   S3_TEST_ENDPOINT=http://localhost:55000 pnpm test:s3
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { AwsClient } from "aws4fetch";
import { s3AttachmentStore } from "../src/attachments/s3-store.ts";

const ENDPOINT = process.env.S3_TEST_ENDPOINT ?? "http://localhost:55000";
const REGION = "us-east-1";
const KEYS = { accessKeyId: "test", secretAccessKey: "test" };
const APP_ORIGIN = "https://ppm.test";
const REACH_TIMEOUT_MS = 2000;

async function reachable(): Promise<boolean> {
  try {
    await fetch(ENDPOINT, { signal: AbortSignal.timeout(REACH_TIMEOUT_MS) });
    return true;
  } catch {
    return false;
  }
}

/** A fresh bucket whose CORS allows PUT from the app's origin only. */
async function makeBucket(): Promise<string> {
  const bucket = `ppm-test-${randomUUID().slice(0, 8)}`;
  const client = new AwsClient({ ...KEYS, region: REGION, service: "s3" });
  const created = await client.fetch(`${ENDPOINT}/${bucket}`, { method: "PUT" });
  assert.ok(created.ok, `create bucket: ${created.status} ${await created.text()}`);
  const cors = `<CORSConfiguration><CORSRule><AllowedOrigin>${APP_ORIGIN}</AllowedOrigin><AllowedMethod>PUT</AllowedMethod><AllowedHeader>content-type</AllowedHeader></CORSRule></CORSConfiguration>`;
  const set = await client.fetch(`${ENDPOINT}/${bucket}?cors`, {
    method: "PUT",
    headers: { "content-type": "application/xml" },
    body: cors,
  });
  assert.ok(set.ok, `set CORS: ${set.status} ${await set.text()}`);
  return bucket;
}

test("the direct-upload flow against Floci", async (t) => {
  if (!(await reachable())) {
    t.skip(
      `Floci isn't reachable at ${ENDPOINT}; start it with docker run -p 55000:4566 floci/floci`,
    );
    return;
  }
  const bucket = await makeBucket();
  const store = s3AttachmentStore({ endpoint: ENDPOINT, region: REGION, bucket, ...KEYS });
  const key = `att/w1/${randomUUID()}`;
  const content = new TextEncoder().encode("\u0089PNG\r\n\u001a\n and the rest");

  // The browser's part: PUT to the permit with the signed type.
  const permit = await store.presignPut(key, "image/png", 900);
  const put = await fetch(permit.url, { method: "PUT", headers: permit.headers, body: content });
  assert.ok(put.ok, `presigned PUT: ${put.status} ${await put.text()}`);

  // The completion check: the size, then the first bytes for the preview type.
  assert.deepEqual(await store.head(key), { size: content.length });
  const start = await store.read(key, { offset: 0, length: 4 });
  assert.ok(start);
  assert.deepEqual(new Uint8Array(await new Response(start).arrayBuffer()), content.slice(0, 4));

  // The download, through the app.
  const whole = await store.read(key);
  assert.ok(whole);
  assert.deepEqual(new Uint8Array(await new Response(whole).arrayBuffer()), content);

  // Removal, and a missing object reads as missing.
  await store.delete(key);
  assert.equal(await store.head(key), null);
  assert.equal(await store.read(key), null);
});

test("Test connection's CORS probe against Floci: allowed and refused", async (t) => {
  if (!(await reachable())) {
    t.skip(`Floci isn't reachable at ${ENDPOINT}`);
    return;
  }
  const bucket = await makeBucket();
  const store = s3AttachmentStore({ endpoint: ENDPOINT, region: REGION, bucket, ...KEYS });
  assert.equal(await store.probeCors(APP_ORIGIN), true);
  assert.equal(await store.probeCors("https://elsewhere.test"), false);
});
