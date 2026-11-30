import { describe, expect, it, vi } from "vitest";
import { ApiCallError, apiClient, type FetchLike, UNKNOWN_ERROR_CODE } from "../src/index";

const access = { baseUrl: "https://ppm.test/", token: "tok" };
const MESSAGE_QUOTE_MAX = 200;

function recording(response: () => Response) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    calls.push({ url: String(input), init });
    return response();
  };
  return { calls, fetchImpl };
}

const errorOf = (p: Promise<unknown>) => p.catch((e: unknown) => e);

describe("apiClient", () => {
  it.each(["post", "patch", "put", "delete"] as const)(
    "%s prefixes /api, sends the token and a JSON body, and parses the answer",
    async (m) => {
      const { calls, fetchImpl } = recording(() => Response.json({ task: { id: "t1" } }));
      const out = await apiClient(access, fetchImpl)[m]<{ task: { id: string } }>(
        "/workspaces/w1/tasks/t1",
        { title: "x" },
      );
      expect(out.task.id).toBe("t1");
      expect(calls[0]?.url).toBe("https://ppm.test/api/workspaces/w1/tasks/t1");
      expect(calls[0]?.init?.method).toBe(m.toUpperCase());
      expect(calls[0]?.init?.headers).toEqual({
        authorization: "Bearer tok",
        "content-type": "application/json",
      });
      expect(calls[0]?.init?.body).toBe(JSON.stringify({ title: "x" }));
    },
  );

  it.each(["get", "post", "delete"] as const)(
    "%s without a body sends no body or content type",
    async (m) => {
      const { calls, fetchImpl } = recording(() => Response.json({}));
      await apiClient(access, fetchImpl)[m]("/x");
      expect(calls[0]?.init?.method).toBe(m.toUpperCase());
      expect(calls[0]?.init?.body).toBeUndefined();
      expect(calls[0]?.init?.headers).toEqual({ authorization: "Bearer tok" });
    },
  );

  it("returns undefined for 204 and for an empty body", async () => {
    const noContent = recording(() => new Response(null, { status: 204 }));
    expect(await apiClient(access, noContent.fetchImpl).delete("/x")).toBeUndefined();
    const empty = recording(() => new Response("", { status: 200 }));
    expect(await apiClient(access, empty.fetchImpl).post("/x")).toBeUndefined();
  });

  it("throws ApiCallError for a 2xx whose body isn't JSON", async () => {
    const { fetchImpl } = recording(() => new Response("<html>", { status: 200 }));
    const error = await errorOf(apiClient(access, fetchImpl).get("/x"));
    expect(error).toBeInstanceOf(ApiCallError);
    expect(error).toMatchObject({ status: 200, code: UNKNOWN_ERROR_CODE });
  });

  it("throws ApiCallError with the core's code, message and details", async () => {
    const { fetchImpl } = recording(() =>
      Response.json(
        { code: "FORBIDDEN", message: "Not allowed.", details: { scope: "tasks:write" } },
        { status: 403 },
      ),
    );
    const error = await errorOf(apiClient(access, fetchImpl).get("/x"));
    expect(error).toBeInstanceOf(ApiCallError);
    expect(error).toMatchObject({
      name: "ApiCallError",
      status: 403,
      code: "FORBIDDEN",
      message: "Not allowed.",
      details: { scope: "tasks:write" },
    });
  });

  it("uses the code as the message when the core sends none", async () => {
    const { fetchImpl } = recording(() => Response.json({ code: "RATE_LIMITED" }, { status: 429 }));
    await expect(apiClient(access, fetchImpl).get("/x")).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
      message: "RATE_LIMITED",
    });
  });

  it("quotes at most 200 characters of a non-JSON error body", async () => {
    const { fetchImpl } = recording(() => new Response("y".repeat(1000), { status: 502 }));
    const error = (await errorOf(apiClient(access, fetchImpl).get("/x"))) as ApiCallError;
    expect(error).toMatchObject({ status: 502, code: UNKNOWN_ERROR_CODE });
    expect(error.message).toBe(`The API answered 502: ${"y".repeat(MESSAGE_QUOTE_MAX)}`);
  });

  it("says only the status for an empty error body", async () => {
    const { fetchImpl } = recording(() => new Response(null, { status: 503 }));
    await expect(apiClient(access, fetchImpl).get("/x")).rejects.toMatchObject({
      status: 503,
      code: UNKNOWN_ERROR_CODE,
      message: "The API answered 503",
    });
  });

  it.each([
    ["JSON without a code", JSON.stringify({ oops: true })],
    ["JSON null", "null"],
    ["a JSON array", "[1]"],
  ])("falls back to the status for %s", async (_label, body) => {
    const { fetchImpl } = recording(() => new Response(body, { status: 500 }));
    await expect(apiClient(access, fetchImpl).get("/x")).rejects.toMatchObject({
      status: 500,
      code: UNKNOWN_ERROR_CODE,
      message: `The API answered 500: ${body}`,
    });
  });

  it("refuses a path without a leading slash", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    await expect(apiClient(access, fetchImpl).get("x")).rejects.toThrow(/start with/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("apiClient storage", () => {
  it("gets a value with GET, URL-encoding the key", async () => {
    const { calls, fetchImpl } = recording(() => Response.json({ key: "a/b c", value: "1" }));
    expect(await apiClient(access, fetchImpl).storage.get("a/b c")).toBe("1");
    expect(calls[0]?.url).toBe("https://ppm.test/api/plugin/storage/a%2Fb%20c");
    expect(calls[0]?.init?.method).toBe("GET");
  });

  it("answers null when the core says NOT_FOUND", async () => {
    const { fetchImpl } = recording(() =>
      Response.json({ code: "NOT_FOUND", message: "Not found." }, { status: 404 }),
    );
    expect(await apiClient(access, fetchImpl).storage.get("k")).toBeNull();
  });

  it("throws on a 404 that isn't the core's (e.g. the route isn't deployed)", async () => {
    const { fetchImpl } = recording(() => new Response("Not Found", { status: 404 }));
    await expect(apiClient(access, fetchImpl).storage.get("k")).rejects.toMatchObject({
      status: 404,
      code: UNKNOWN_ERROR_CODE,
    });
  });

  it("rethrows other errors from get", async () => {
    const { fetchImpl } = recording(() =>
      Response.json({ code: "FORBIDDEN", message: "No." }, { status: 403 }),
    );
    await expect(apiClient(access, fetchImpl).storage.get("k")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("puts and deletes at the encoded key, with the token", async () => {
    const put = recording(() => Response.json({ key: "a:b" }));
    await apiClient(access, put.fetchImpl).storage.put("a:b", "v");
    expect(put.calls[0]?.url).toBe("https://ppm.test/api/plugin/storage/a%3Ab");
    expect(put.calls[0]?.init?.method).toBe("PUT");
    expect(put.calls[0]?.init?.body).toBe(JSON.stringify({ value: "v" }));
    expect(put.calls[0]?.init?.headers).toMatchObject({ authorization: "Bearer tok" });
    const del = recording(() => new Response(null, { status: 204 }));
    await apiClient(access, del.fetchImpl).storage.delete("a:b");
    expect(del.calls[0]?.url).toBe("https://ppm.test/api/plugin/storage/a%3Ab");
    expect(del.calls[0]?.init?.method).toBe("DELETE");
  });

  it("surfaces STORAGE_FULL from put", async () => {
    const { fetchImpl } = recording(() =>
      Response.json({ code: "STORAGE_FULL", message: "Full." }, { status: 409 }),
    );
    await expect(apiClient(access, fetchImpl).storage.put("k", "v")).rejects.toMatchObject({
      status: 409,
      code: "STORAGE_FULL",
    });
  });

  it("lists with any mix of prefix and cursor", async () => {
    const page = { items: [{ key: "a", updatedAt: 1 }], nextCursor: null };
    const { calls, fetchImpl } = recording(() => Response.json(page));
    const { storage } = apiClient(access, fetchImpl);
    expect(await storage.list()).toEqual(page);
    await storage.list("count:", "c1");
    await storage.list("a b", null);
    await storage.list(undefined, "c2");
    expect(calls.map((c) => c.url)).toEqual([
      "https://ppm.test/api/plugin/storage",
      "https://ppm.test/api/plugin/storage?prefix=count%3A&cursor=c1",
      "https://ppm.test/api/plugin/storage?prefix=a+b",
      "https://ppm.test/api/plugin/storage?cursor=c2",
    ]);
  });
});
