/**
 * How a tool call runs (feature 013 research R8): it becomes a request to the API route it wraps,
 * run in process with the AI client's person handed off (never a header), so permissions,
 * validation, attribution and budgets stay the API's. The answer becomes the tool's result.
 */
import type { CallToolResult } from "@modelcontextprotocol/server";
import type { ExecutionContext } from "hono";
import type { AppEnv, Principal } from "../http/context";
import { handOff } from "../http/session";
import type { McpToolSpec } from "./generate";

/** The app's own fetch, passed in so this module doesn't import the app. */
export type ApiFetch = (
  request: Request,
  env: AppEnv["Bindings"],
  ctx: ExecutionContext,
) => Response | Promise<Response>;

export interface ToolCallContext {
  origin: string;
  principal: Principal;
  /** The client's address, so per-address limits count the client, not the server. */
  clientIp: string | null;
  env: AppEnv["Bindings"];
  executionCtx: ExecutionContext;
  apiFetch: ApiFetch;
}

/** What a successful call without a body answers. */
const DONE_TEXT = "Done.";
/** Path segments that would make the URL point at another route. */
const UNSAFE_SEGMENTS = new Set(["", ".", ".."]);

function present(value: unknown): boolean {
  return value !== undefined && value !== null;
}

/** A path argument the tool can't use, so the call stops before it reaches the API. */
export class ToolArgumentError extends Error {}

/** The API request a tool call stands for. */
export function toolRequest(
  spec: McpToolSpec,
  args: Record<string, unknown>,
  origin: string,
  clientIp: string | null,
): Request {
  let path = spec.path;
  for (const [arg, param] of Object.entries(spec.pathParams)) {
    const value = present(args[arg]) ? String(args[arg]).trim() : "";
    // `..` would be normalised into another route's path (review finding).
    if (UNSAFE_SEGMENTS.has(value)) throw new ToolArgumentError(`"${arg}" needs a value.`);
    path = path.replace(`{${param}}`, encodeURIComponent(value));
  }
  const query = new URLSearchParams();
  for (const name of spec.queryParams) {
    const value = args[name];
    if (Array.isArray(value)) for (const v of value) query.append(name, String(v));
    else if (present(value)) query.set(name, String(value));
  }
  const headers = new Headers({ accept: "application/json" });
  if (clientIp) headers.set("cf-connecting-ip", clientIp);
  let body: string | undefined;
  if (spec.bodyParams) {
    const fields = Object.fromEntries(
      spec.bodyParams.filter((name) => name in args).map((name) => [name, args[name]]),
    );
    headers.set("content-type", "application/json");
    body = JSON.stringify(fields);
  }
  const qs = query.toString();
  return new Request(`${origin}${path}${qs ? `?${qs}` : ""}`, {
    method: spec.method,
    headers,
    body,
  });
}

type Answer = { json: unknown } | { text: string };

async function readAnswer(res: Response): Promise<Answer> {
  const text = await res.text();
  if (res.headers.get("content-type")?.includes("application/json")) {
    try {
      return { json: JSON.parse(text) };
    } catch {
      // Fall through: shown as text.
    }
  }
  return { text };
}

function asObject(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return { items: value };
  if (value && typeof value === "object") return value as Record<string, unknown>;
  return { value };
}

function errorResult(code: string, message: string, details?: unknown): CallToolResult {
  const extra = details ? ` ${JSON.stringify(details)}` : "";
  return {
    isError: true,
    content: [{ type: "text", text: `${message} (${code})${extra}` }],
    structuredContent: details ? { code, message, details } : { code, message },
  };
}

/** The API's answer as a tool result: JSON as text and structured content, errors marked. */
export async function toolResult(res: Response): Promise<CallToolResult> {
  const answer = await readAnswer(res);
  if (!res.ok) {
    if ("json" in answer) {
      const error = asObject(answer.json) as { code?: string; message?: string; details?: unknown };
      return errorResult(
        error.code ?? "INTERNAL_ERROR",
        error.message ?? `${res.status} ${res.statusText}`.trim(),
        error.details,
      );
    }
    return errorResult("INTERNAL_ERROR", `${res.status} ${res.statusText || "Request failed"}`);
  }
  if ("text" in answer) {
    return { content: [{ type: "text", text: answer.text.length > 0 ? answer.text : DONE_TEXT }] };
  }
  return {
    content: [{ type: "text", text: JSON.stringify(answer.json) }],
    structuredContent: asObject(answer.json),
  };
}

export async function callTool(
  spec: McpToolSpec,
  args: Record<string, unknown>,
  ctx: ToolCallContext,
): Promise<CallToolResult> {
  let request: Request;
  try {
    request = toolRequest(spec, args, ctx.origin, ctx.clientIp);
  } catch (error) {
    if (error instanceof ToolArgumentError) return errorResult("VALIDATION_FAILED", error.message);
    throw error;
  }
  handOff(request, ctx.principal);
  return toolResult(await ctx.apiFetch(request, ctx.env, ctx.executionCtx));
}
