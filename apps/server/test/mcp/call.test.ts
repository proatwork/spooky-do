/**
 * Feature 013 research R8: how a tool call becomes an API request, and how the answer becomes a
 * tool result (review findings: unsafe path arguments, error details, non-JSON answers).
 */
import { describe, expect, it } from "vitest";
import { ToolArgumentError, toolRequest, toolResult } from "../../src/mcp/call";
import type { McpToolSpec } from "../../src/mcp/generate";

const spec: McpToolSpec = {
  name: "remove_reaction",
  description: "Remove a reaction.",
  method: "DELETE",
  path: "/api/workspaces/{id}/comments/{commentId}/reactions/{emoji}",
  pathParams: { workspaceId: "id", commentId: "commentId", emoji: "emoji" },
  queryParams: ["cursor"],
  bodyParams: null,
  inputSchema: {},
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
};

describe("toolRequest", () => {
  it("encodes path arguments and adds query values", () => {
    const r = toolRequest(
      spec,
      { workspaceId: "w 1", commentId: "c/2", emoji: "👍", cursor: "next" },
      "https://ppm.test",
      "10.0.0.1",
    );
    expect(r.url).toBe(
      "https://ppm.test/api/workspaces/w%201/comments/c%2F2/reactions/%F0%9F%91%8D?cursor=next",
    );
    expect(r.headers.get("cf-connecting-ip")).toBe("10.0.0.1");
  });

  it("refuses path arguments that would point at another route", () => {
    for (const emoji of ["..", ".", "", "  "]) {
      expect(() =>
        toolRequest(spec, { workspaceId: "w", commentId: "c", emoji }, "https://ppm.test", null),
      ).toThrow(ToolArgumentError);
    }
    expect(() =>
      toolRequest(spec, { workspaceId: "w", commentId: "c" }, "https://ppm.test", null),
    ).toThrow(ToolArgumentError);
  });

  it("sends only the declared body fields", async () => {
    const withBody: McpToolSpec = {
      ...spec,
      method: "PATCH",
      path: "/api/workspaces/{id}/tasks/{ref}",
      pathParams: { workspaceId: "id", ref: "ref" },
      queryParams: [],
      bodyParams: ["title"],
    };
    const r = toolRequest(
      withBody,
      { workspaceId: "w", ref: "ONB-1", title: "New", extra: "x" },
      "https://ppm.test",
      null,
    );
    expect(await r.json()).toEqual({ title: "New" });
  });
});

describe("toolResult", () => {
  it("keeps the error's details, so the model can fix its call", async () => {
    const res = Response.json(
      {
        code: "VALIDATION_FAILED",
        message: "Some details aren't valid.",
        details: { dueDate: "x" },
      },
      { status: 422 },
    );
    const result = await toolResult(res);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual({
      code: "VALIDATION_FAILED",
      message: "Some details aren't valid.",
      details: { dueDate: "x" },
    });
    expect((result.content[0] as { text: string }).text).toContain('"dueDate"');
  });

  it("explains an error without a JSON body", async () => {
    const result = await toolResult(new Response("boom", { status: 502 }));
    expect(result.isError).toBe(true);
    expect((result.content[0] as { text: string }).text).toContain("502");
  });

  it("answers Done. for an empty success and wraps arrays and scalars", async () => {
    expect((await toolResult(new Response(null, { status: 204 }))).content).toEqual([
      { type: "text", text: "Done." },
    ]);
    expect((await toolResult(Response.json([1, 2]))).structuredContent).toEqual({ items: [1, 2] });
    expect((await toolResult(Response.json(3))).structuredContent).toEqual({ value: 3 });
    expect((await toolResult(new Response("plain"))).content).toEqual([
      { type: "text", text: "plain" },
    ]);
  });
});
