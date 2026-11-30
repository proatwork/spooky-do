/**
 * `createPlugin` (feature 011 research R10, R12): turns two handlers into the plugin Worker's
 * `fetch`. It routes the core's two calls, validates their bodies, and gives the handlers an API
 * client for the call's token.
 *
 * Fetch injection: the handlers' API client (and `ctx.fetch`, for outbound hosts) use the
 * runtime's fetch, unless `env[API_FETCH]` holds another one. Only the harness sets that key;
 * a deployed plugin's env has bindings only, so it never does. This keeps the plugin that ships
 * (the module's default export) the one under test.
 */
import type { PluginEvent } from "@ppm/shared";
import type { z } from "zod";
import {
  type ApiClient,
  apiClient,
  type FetchLike,
  runtimeFetch,
  SHORT_TEXT_MAX_LENGTH,
} from "./api";
import {
  type EventsRequest,
  eventsRequestSchema,
  type Installation,
  PLUGIN_PATHS,
  type PluginSettings,
  type ScheduledRequest,
  scheduledRequestSchema,
} from "./protocol";

/** The env key the harness puts its fake fetch under. Never set it in production. */
export const API_FETCH: unique symbol = Symbol.for("@ppm/plugin-kit/api-fetch");

export interface PluginEnv {
  [API_FETCH]?: FetchLike;
}

interface CallContext {
  installation: Installation;
  /** Decrypted settings for this call. Don't store them. */
  settings: PluginSettings;
  /** The API, with this call's token. */
  api: ApiClient;
  /** Fetch for the manifest's outbound hosts (the harness's fake in tests). */
  fetch: FetchLike;
}

export interface EventContext extends CallContext {
  event: PluginEvent;
  delivery: EventsRequest["delivery"];
}

export interface ScheduledContext extends CallContext {
  run: ScheduledRequest["run"];
}

/**
 * What a handler may return: a short note for the delivery log, for example what an outside
 * system answered (at most 200 characters, no secrets).
 */
export interface HandlerResult {
  note: string;
}

export interface PluginHandlers {
  /**
   * Handles one event. Throwing (or timing out) makes the core retry the delivery. Returning
   * `{ note }` puts the note in the delivery log.
   */
  // biome-ignore lint/suspicious/noConfusingVoidType: handlers that return nothing must still fit.
  onEvent(ctx: EventContext): void | HandlerResult | Promise<void | HandlerResult>;
  /** Handles one scheduled run. Without it, `POST /scheduled` answers 404. */
  onScheduled?(ctx: ScheduledContext): void | Promise<void>;
}

/** The Worker's default export. */
export interface PluginWorker {
  fetch(request: Request, env?: unknown, ctx?: unknown): Promise<Response>;
}

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_INTERNAL_ERROR = 500;

function answer(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status });
}

function failure(status: number, message: string): Response {
  return answer(status, { ok: false, error: message.slice(0, SHORT_TEXT_MAX_LENGTH) });
}

function fetchFrom(env: unknown): FetchLike {
  if (typeof env === "object" && env !== null && API_FETCH in env) {
    const injected = (env as PluginEnv)[API_FETCH];
    if (typeof injected === "function") return injected;
  }
  return runtimeFetch;
}

/** The parsed body, or a 400 answer. */
async function parseBody<S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<z.output<S> | Response> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return failure(HTTP_BAD_REQUEST, "The body isn't JSON.");
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    return failure(HTTP_BAD_REQUEST, `Invalid body. ${where}${issue?.message ?? ""}`.trim());
  }
  return result.data;
}

async function run(
  // biome-ignore lint/suspicious/noConfusingVoidType: the handlers' own return type.
  handler: () => void | HandlerResult | Promise<void | HandlerResult>,
): Promise<Response> {
  try {
    const result = (await handler()) as HandlerResult | undefined;
    const note = result?.note ? { note: result.note.slice(0, SHORT_TEXT_MAX_LENGTH) } : {};
    return answer(HTTP_OK, { ok: true, ...note });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return failure(HTTP_INTERNAL_ERROR, message || "The plugin failed.");
  }
}

export function createPlugin(handlers: PluginHandlers): PluginWorker {
  return {
    async fetch(request, env) {
      const { pathname } = new URL(request.url);
      if (request.method !== "POST") return failure(HTTP_NOT_FOUND, "Not found.");
      const fetchImpl = fetchFrom(env);

      if (pathname === PLUGIN_PATHS.events) {
        const body = await parseBody(request, eventsRequestSchema);
        if (body instanceof Response) return body;
        return run(() =>
          handlers.onEvent({
            event: body.event,
            delivery: body.delivery,
            installation: body.installation,
            settings: body.settings,
            api: apiClient(body.api, fetchImpl),
            fetch: fetchImpl,
          }),
        );
      }

      const { onScheduled } = handlers;
      if (pathname === PLUGIN_PATHS.scheduled && onScheduled) {
        const body = await parseBody(request, scheduledRequestSchema);
        if (body instanceof Response) return body;
        return run(() =>
          onScheduled({
            run: body.run,
            installation: body.installation,
            settings: body.settings,
            api: apiClient(body.api, fetchImpl),
            fetch: fetchImpl,
          }),
        );
      }

      return failure(HTTP_NOT_FOUND, "Not found.");
    },
  };
}
