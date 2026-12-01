/** The R2 adapter of the attachment store port (feature 008 research R1), on the test bucket. */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { attachmentKey, storeFor } from "../../src/attachments/stores";

const text = async (stream: ReadableStream | null) => (stream ? new Response(stream).text() : null);

describe("r2AttachmentStore", () => {
  const store = storeFor(env, null);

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

  it("refuses connected locations until US8 adds them", () => {
    expect(() => storeFor(env, "loc1")).toThrow(/isn't supported/);
  });
});
