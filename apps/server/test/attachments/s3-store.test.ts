/**
 * The connected-bucket adapter (feature 008 research R1, R1b) against an in-process fake S3:
 * signing, path-style addresses, presigned uploads, error mapping and the CORS probe. The SigV4
 * signing itself is checked against AWS's published presigned-URL example.
 */
import { AwsClient } from "aws4fetch";
import { describe, expect, it } from "vitest";
import { StorageError, s3AttachmentStore } from "../../src/attachments/s3-store";
import { FakeS3 } from "../support/fake-s3";

const CONFIG = {
  endpoint: "https://s3.example.com/",
  region: "eu-central-1",
  bucket: "files",
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: "secret",
};

function setup(options: ConstructorParameters<typeof FakeS3>[2] = {}) {
  const s3 = new FakeS3("https://s3.example.com", "files", options);
  return { s3, store: s3AttachmentStore(CONFIG, (r) => s3.fetch(r)) };
}

const text = async (stream: ReadableStream | null) => (stream ? new Response(stream).text() : null);

describe("the S3 adapter", () => {
  it("signs every call and uses path-style addresses", async () => {
    const { s3, store } = setup();
    await store.put("att/w1/a b", new TextEncoder().encode("hello"), 5);
    const put = s3.seen[0];
    expect(put?.method).toBe("PUT");
    expect(put?.url).toBe("https://s3.example.com/files/att/w1/a%20b");
    expect(put?.headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/eu-central-1\/s3\/aws4_request, /,
    );
    expect(put?.headers["x-amz-content-sha256"]).toBeDefined();
    expect(new TextDecoder().decode(s3.object("att/w1/a b"))).toBe("hello");
  });

  it("checks, reads whole or in part, and deletes", async () => {
    const { s3, store } = setup();
    await store.put("k", new TextEncoder().encode("hello world"), 11);
    expect(await store.head("k")).toEqual({ size: 11 });
    expect(await text(await store.read("k"))).toBe("hello world");
    expect(await text(await store.read("k", { offset: 6, length: 5 }))).toBe("world");
    expect(s3.seen.at(-1)?.headers.range).toBe("bytes=6-10");
    await store.delete("k");
    expect(await store.head("k")).toBeNull();
    expect(await store.read("k")).toBeNull();
    // Deleting what isn't there is fine.
    await store.delete("k");
  });

  it("reads only the asked-for bytes from a bucket that ignores Range", async () => {
    const whole = async () => new Response("hello world", { status: 200 });
    const store = s3AttachmentStore(CONFIG, whole);
    expect(await text(await store.read("k", { offset: 0, length: 5 }))).toBe("hello");
    expect(await text(await store.read("k", { offset: 6, length: 3 }))).toBe("wor");
  });

  it("follows no redirect", async () => {
    const seen: Request[] = [];
    const store = s3AttachmentStore(CONFIG, async (r) => {
      seen.push(r);
      return new Response(null, { status: 307, headers: { location: "http://10.0.0.1/" } });
    });
    await expect(store.head("k")).rejects.toMatchObject({ failure: "unavailable" });
    expect(seen[0]?.redirect).toBe("manual");
  });

  it("presigns one PUT with its type signed, for 15 minutes", async () => {
    const { store } = setup();
    const permit = await store.presignPut("att/w1/f", "image/png", 900);
    const url = new URL(permit.url);
    expect(`${url.origin}${url.pathname}`).toBe("https://s3.example.com/files/att/w1/f");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(url.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
    expect(url.searchParams.get("X-Amz-Credential")).toMatch(
      /^AKIDEXAMPLE\/\d{8}\/eu-central-1\/s3\/aws4_request$/,
    );
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-type;host");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(permit.headers).toEqual({ "content-type": "image/png" });
  });

  it.each([
    ["refused keys", { refuse: true }, "auth"],
    ["an outage", { broken: true }, "unavailable"],
    ["no network", { unreachable: true }, "unavailable"],
  ] as const)("maps %s to a storage error", async (_, options, failure) => {
    const { store } = setup(options);
    await expect(store.head("k")).rejects.toMatchObject({ failure });
    await expect(store.put("k", new Uint8Array(1), 1)).rejects.toBeInstanceOf(StorageError);
  });

  it("probes CORS: allowed, refused, and unreachable", async () => {
    expect(
      await setup({ allowedOrigin: "https://ppm.test" }).store.probeCors("https://ppm.test"),
    ).toBe(true);
    expect(
      await setup({ allowedOrigin: "https://other.test" }).store.probeCors("https://ppm.test"),
    ).toBe(false);
    expect(await setup().store.probeCors("https://ppm.test")).toBe(false);
    await expect(
      setup({ unreachable: true }).store.probeCors("https://ppm.test"),
    ).rejects.toMatchObject({ failure: "unavailable" });
    // A preflight is never signed, as a browser's isn't.
    const { s3, store } = setup({ allowedOrigin: "https://ppm.test" });
    await store.probeCors("https://ppm.test");
    expect(s3.seen[0]?.headers.authorization).toBeUndefined();
    expect(s3.seen[0]?.headers["access-control-request-method"]).toBe("PUT");
  });
});

describe("SigV4 (research R1b)", () => {
  it("reproduces AWS's presigned URL example", async () => {
    // "Authenticating Requests: Using Query Parameters (AWS Signature Version 4)", Amazon S3 API
    // Reference: GET /test.txt on examplebucket, 2013-05-24, valid 86400 seconds.
    const client = new AwsClient({
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      region: "us-east-1",
      service: "s3",
    });
    const url = new URL("https://examplebucket.s3.amazonaws.com/test.txt");
    url.searchParams.set("X-Amz-Expires", "86400");
    const signed = await client.sign(url.toString(), {
      method: "GET",
      aws: { signQuery: true, datetime: "20130524T000000Z" },
    });
    expect(new URL(signed.url).searchParams.get("X-Amz-Signature")).toBe(
      "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });
});
