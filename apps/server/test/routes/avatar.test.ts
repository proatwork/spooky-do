import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { call, callWith, json, ORIGIN, signedInUser } from "../support/fixtures";
import { JPEG_BYTES, PNG_BYTES } from "../support/images";
import { countingD1, expectBudget } from "../support/query-budget";

function upload(cookie: string, bytes: Uint8Array, contentType = "image/png") {
  return new Request(`${ORIGIN}/api/me/avatar`, {
    method: "PUT",
    headers: { cookie, origin: ORIGIN, "content-type": contentType },
    body: bytes,
  });
}

function get(path: string, cookie: string, headers: Record<string, string> = {}) {
  return new Request(`${ORIGIN}${path}`, { headers: { cookie, ...headers } });
}

describe("avatars (FR-008b, R11)", () => {
  it("stores an image under a content-hash key with the sniffed type", async () => {
    const u = await signedInUser();
    // The client claims WebP; the bytes are PNG. The stored type follows the bytes.
    const res = await call(upload(u.cookie, PNG_BYTES, "image/webp"));
    expect(res.status).toBe(200);
    const { image } = await json<{ image: string }>(res);
    expect(image).toMatch(/^\/api\/avatars\/[A-Za-z0-9]+-[0-9a-f]{64}$/);
    const served = await call(get(image, u.cookie));
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
    expect(served.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(served.headers.get("etag")).toBeTruthy();
    const user = await getDb(env.DB)
      .k.selectFrom("user")
      .select("image")
      .where("id", "=", u.id)
      .executeTakeFirstOrThrow();
    expect(user.image).toBe(image);
  });

  it("answers 304 when the ETag matches", async () => {
    const u = await signedInUser();
    const { image } = await json<{ image: string }>(
      await call(upload(u.cookie, JPEG_BYTES, "image/jpeg")),
    );
    const first = await call(get(image, u.cookie));
    const etag = first.headers.get("etag") as string;
    const second = await call(get(image, u.cookie, { "if-none-match": etag }));
    expect(second.status).toBe(304);
  });

  it("rejects files that aren't PNG, JPEG or WebP", async () => {
    const u = await signedInUser();
    const res = await call(
      upload(u.cookie, new TextEncoder().encode("<svg xmlns='x'/>"), "image/png"),
    );
    expect(res.status).toBe(415);
    expect((await json(res)).code).toBe("AVATAR_TYPE");
  });

  it("rejects images over 2 MB", async () => {
    const u = await signedInUser();
    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    big.set(PNG_BYTES);
    const res = await call(upload(u.cookie, big));
    expect(res.status).toBe(413);
    expect((await json(res)).code).toBe("AVATAR_TOO_LARGE");
  });

  it("removes the avatar so the person is shown by initials", async () => {
    const u = await signedInUser();
    const { image } = await json<{ image: string }>(await call(upload(u.cookie, PNG_BYTES)));
    const res = await call(
      new Request(`${ORIGIN}/api/me/avatar`, {
        method: "DELETE",
        headers: { cookie: u.cookie, origin: ORIGIN },
      }),
    );
    expect(res.status).toBe(204);
    const user = await getDb(env.DB)
      .k.selectFrom("user")
      .select("image")
      .where("id", "=", u.id)
      .executeTakeFirstOrThrow();
    expect(user.image).toBeNull();
    expect((await call(get(image, u.cookie))).status).toBe(404);
  });

  it("requires a session to read avatars", async () => {
    const u = await signedInUser();
    const { image } = await json<{ image: string }>(await call(upload(u.cookie, PNG_BYTES)));
    expect((await call(new Request(`${ORIGIN}${image}`))).status).toBe(401);
  });

  it("stays within its query budgets (PUT 2, GET 2 plus R2)", async () => {
    const u = await signedInUser();
    const counter = countingD1(env.DB);
    await callWith(get("/api/me", u.cookie), { DB: counter.db });
    const res = await expectBudget(counter, 3, () =>
      callWith(upload(u.cookie, PNG_BYTES), { DB: counter.db }),
    );
    const { image } = await json<{ image: string }>(res);
    await expectBudget(counter, 2, () => callWith(get(image, u.cookie), { DB: counter.db }));
  });
});
