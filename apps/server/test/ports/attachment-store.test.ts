/** The R2 adapter of the attachment store port (feature 008 research R1), on the test bucket. */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { attachmentKey, builtinStore, storeFor } from "../../src/attachments/stores";

const text = async (stream: ReadableStream | null) => (stream ? new Response(stream).text() : null);

describe("r2AttachmentStore", () => {
  const store = builtinStore(env);

  it("puts a stream of known length, reads it whole or in part, and deletes it", async () => {
    const key = attachmentKey("w1", "a1");
    const bytes = new TextEncoder().encode("hello attachments");
    await store.put(key, new Response(bytes).body as ReadableStream, bytes.length);
    expect(await store.head(key)).toEqual({ size: bytes.length });
    expect(await text(await store.read(key))).toBe("hello attachments");
    expect(await text(await store.read(key, { offset: 6, length: 11 }))).toBe("attachments");
    await store.delete(key);
    expect(await store.head(key)).toBeNull();
    expect(await store.read(key)).toBeNull();
  });

  it("refuses a stream that is shorter than announced", async () => {
    const bytes = new TextEncoder().encode("short");
    await expect(
      store.put(attachmentKey("w1", "a2"), new Response(bytes).body as ReadableStream, 10),
    ).rejects.toThrow();
  });

  it("is the store of a file with no location", async () => {
    const key = attachmentKey("w1", "a3");
    await (await storeFor(env, null)).put(key, new Uint8Array([1, 2, 3]), 3);
    expect(await store.head(key)).toEqual({ size: 3 });
  });

  it("refuses a connected bucket whose secret can't be decrypted", async () => {
    const location = {
      id: "loc1",
      endpoint: "https://s3.test",
      region: "us-east-1",
      bucket: "b",
      accessKeyId: "AK",
      secretKeyEnc: "$ba$1$not-a-payload",
    };
    await expect(storeFor(env, location)).rejects.toMatchObject({ failure: "auth" });
  });
});
