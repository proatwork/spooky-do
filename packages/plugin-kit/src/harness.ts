/**
 * The fake event harness (feature 011 research R12; constitution V): plugin tests send their
 * Worker any catalog event, a scheduled run and settings, against a fake API that records calls,
 * keeps plugin storage in memory and serves stubbed routes. It uses only web APIs, so it runs in
 * the Workers runtime.
 *
 * The plugin reaches the fake through `env[API_FETCH]` (see `createPlugin`): the harness calls
 * the plugin's real `fetch` export with that env, so the Worker under test is the one that ships.
 */
import {
  type CatalogEventName,
  EVENT_CATALOG,
  PLUGIN_STORAGE_MAX_BYTES,
  PLUGIN_STORAGE_MAX_KEY_LENGTH,
  PLUGIN_STORAGE_MAX_KEYS,
  PLUGIN_STORAGE_MAX_VALUE_LENGTH,
  type PluginEvent,
  pluginEventSchema,
} from "@ppm/shared";
import { API_PREFIX, type FetchLike, STORAGE_PATH } from "./api";
import { API_FETCH, type PluginEnv } from "./plugin";
import {
  type EventsRequest,
  type Installation,
  PLUGIN_PATHS,
  type PluginSettings,
  type ScheduledRequest,
} from "./protocol";

/** Where the harness pretends the plugin Worker and the deployment live. */
export const FAKE_PLUGIN_ORIGIN = "https://plugin.test";
export const FAKE_BASE_URL = "https://ppm.test";
export const FAKE_TOKEN = "ppm_pl.fake-token";
export const FAKE_INSTALLATION: Installation = {
  id: "inst1",
  workspaceId: "w1",
  robotUserId: "robot1",
};
/** Fixed time for sample events and runs, so tests are deterministic: 2026-01-15T06:00:00Z. */
export const FAKE_TIME = Date.UTC(2026, 0, 15, 6, 0);
/** Keys per page of the fake `GET /plugin/storage`. */
export const FAKE_STORAGE_PAGE_SIZE = 100;
const SAMPLE_CHANGE_ID = "chg1";
const SAMPLE_ACTOR = { userId: "u1", via: "app" } as const;

const HTTP_NO_CONTENT = 204;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHENTICATED = 401;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

type Overrides = Partial<Omit<PluginEvent, "name" | "version" | "data">> & {
  data?: Record<string, unknown>;
};

/**
 * A valid event built from the catalog's example. `data` overrides merge over the example and
 * are checked against the event's payload schema, so a wrong override fails loudly.
 */
export function sampleEvent(name: CatalogEventName, overrides: Overrides = {}): PluginEvent {
  const entry = EVENT_CATALOG.find((e) => e.name === name);
  if (!entry) throw new Error(`No catalog event named ${name}`);
  const { data: dataOverrides, ...rest } = overrides;
  const data = entry.data.parse({ ...entry.example, ...dataOverrides }) as Record<string, unknown>;
  const isTask = !name.startsWith("project.") && typeof data.taskId === "string";
  const subjectId = isTask ? data.taskId : (data.projectId ?? "p1");
  return pluginEventSchema.parse({
    id: `${SAMPLE_CHANGE_ID}:${name}`,
    name,
    version: entry.version,
    occurredAt: FAKE_TIME,
    sequence: 1,
    workspaceId: FAKE_INSTALLATION.workspaceId,
    projectId: "p1",
    subject: { type: isTask ? "task" : "project", id: subjectId, ref: isTask ? "ONB-12" : "ONB" },
    actor: SAMPLE_ACTOR,
    data,
    ...rest,
  });
}

/** One request the plugin made. `path` is the API path without `/api` (as passed to the client),
 * or the full URL for calls outside the API (outbound hosts). */
export interface FakeCall {
  method: string;
  path: string;
  body: unknown;
  headers: Record<string, string>;
}

/** A stub's answer: a value (sent as JSON 200, or 204 when undefined), a Response, or a function
 * of the call returning either. */
export type FakeAnswer = unknown | ((call: FakeCall) => unknown | Promise<unknown>);

export interface FakeApi {
  baseUrl: string;
  token: string;
  /** Every request, in order. */
  calls: FakeCall[];
  /** Plugin storage, by key. Seed it or read it directly. */
  storage: Map<string, string>;
  /**
   * Answers `method path` with `answer`. `path` is an API path as the plugin passes it to the
   * client (e.g. `/workspaces/w1/tasks/t1`), matched with its query string first, then without;
   * or a full URL for outbound hosts. Stubs win over the built-in storage routes.
   */
  respond(method: string, path: string, answer: (call: FakeCall) => unknown): void;
  respond(method: string, path: string, answer: unknown): void;
  fetch: FetchLike;
}

/** The core's error body (apps/server/src/http/errors.ts). */
export function apiError(status: number, code: string, message = code): Response {
  return Response.json({ code, message }, { status });
}

const noContent = () => new Response(null, { status: HTTP_NO_CONTENT });

/** Bytes the quota counts: UTF-8 values only, like the core (repositories/plugin-storage.ts). */
const encoder = new TextEncoder();
const byteLength = (value: string) => encoder.encode(value).length;

function storageBytes(storage: Map<string, string>): number {
  let total = 0;
  for (const value of storage.values()) total += byteLength(value);
  return total;
}

/** A stub path as the request URL will spell it (percent-encoded, normalized). */
function normalizePath(path: string): string {
  if (!path.startsWith("/")) return new URL(path).href;
  const url = new URL(path, FAKE_BASE_URL);
  return url.pathname + url.search;
}

export interface FakeApiOptions {
  baseUrl?: string;
  token?: string;
}

/** A fake of the public API, as one installation's token sees it. */
export function fakeApi(options: FakeApiOptions = {}): FakeApi {
  const baseUrl = options.baseUrl ?? FAKE_BASE_URL;
  const token = options.token ?? FAKE_TOKEN;
  const apiRoot = baseUrl.replace(/\/+$/, "") + API_PREFIX;
  const calls: FakeCall[] = [];
  const storage = new Map<string, string>();
  const updatedAt = new Map<string, number>();
  const stubs = new Map<string, FakeAnswer>();
  const stubKey = (method: string, path: string) => `${method.toUpperCase()} ${path}`;

  async function toResponse(answer: FakeAnswer, call: FakeCall): Promise<Response> {
    const value =
      typeof answer === "function"
        ? await (answer as (call: FakeCall) => unknown | Promise<unknown>)(call)
        : answer;
    if (value instanceof Response) return value.clone();
    return value === undefined ? noContent() : Response.json(value);
  }

  function serveStorage(call: FakeCall, url: URL, apiPath: string): Response | null {
    const pathname = url.pathname.slice(API_PREFIX.length);
    if (pathname === STORAGE_PATH && call.method === "GET") {
      const prefix = url.searchParams.get("prefix") ?? "";
      const cursor = url.searchParams.get("cursor");
      const keys = [...storage.keys()]
        .filter((k) => k.startsWith(prefix) && (cursor === null || k > cursor))
        .sort();
      const page = keys.slice(0, FAKE_STORAGE_PAGE_SIZE);
      const more = keys.length > page.length;
      return Response.json({
        items: page.map((key) => ({ key, updatedAt: updatedAt.get(key) ?? FAKE_TIME })),
        nextCursor: more ? (page.at(-1) ?? null) : null,
      });
    }
    if (!pathname.startsWith(`${STORAGE_PATH}/`)) return null;
    let key: string;
    try {
      key = decodeURIComponent(pathname.slice(STORAGE_PATH.length + 1));
    } catch {
      return apiError(HTTP_BAD_REQUEST, "VALIDATION_FAILED", `Bad storage key in ${apiPath}`);
    }
    if (key.length === 0 || key.length > PLUGIN_STORAGE_MAX_KEY_LENGTH) {
      return apiError(HTTP_BAD_REQUEST, "VALIDATION_FAILED", `Bad storage key in ${apiPath}`);
    }
    switch (call.method) {
      case "GET": {
        const value = storage.get(key);
        return value === undefined
          ? apiError(HTTP_NOT_FOUND, "NOT_FOUND")
          : Response.json({ key, value });
      }
      case "PUT": {
        const value = (call.body as { value?: unknown } | null)?.value;
        if (typeof value !== "string" || value.length > PLUGIN_STORAGE_MAX_VALUE_LENGTH) {
          return apiError(HTTP_BAD_REQUEST, "VALIDATION_FAILED", "Bad storage value.");
        }
        const isNew = !storage.has(key);
        const bytes =
          storageBytes(storage) - byteLength(storage.get(key) ?? "") + byteLength(value);
        if (
          (isNew && storage.size >= PLUGIN_STORAGE_MAX_KEYS) ||
          bytes > PLUGIN_STORAGE_MAX_BYTES
        ) {
          return apiError(HTTP_CONFLICT, "STORAGE_FULL");
        }
        storage.set(key, value);
        updatedAt.set(key, Date.now());
        return Response.json({ key });
      }
      case "DELETE":
        storage.delete(key);
        updatedAt.delete(key);
        return noContent();
      default:
        return null;
    }
  }

  const fetchImpl: FetchLike = async (input, init) => {
    const request = new Request(input, init);
    const text = await request.text();
    let body: unknown = text || undefined;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      // Keep the raw text.
    }
    const url = new URL(request.url);
    const isApi = request.url.startsWith(`${apiRoot}/`);
    const path = isApi ? request.url.slice(apiRoot.length) : request.url;
    const call: FakeCall = {
      method: request.method,
      path,
      body,
      headers: Object.fromEntries(request.headers),
    };
    calls.push(call);

    if (isApi && request.headers.get("authorization") !== `Bearer ${token}`) {
      return apiError(HTTP_UNAUTHENTICATED, "UNAUTHENTICATED");
    }
    const withoutQuery = path.split("?")[0] ?? path;
    const exact = stubKey(call.method, path);
    const key = stubs.has(exact) ? exact : stubKey(call.method, withoutQuery);
    if (stubs.has(key)) return toResponse(stubs.get(key), call);
    if (isApi) {
      const served = serveStorage(call, url, path);
      if (served) return served;
    }
    return apiError(HTTP_NOT_FOUND, "NOT_FOUND", `No stub for ${call.method} ${path}`);
  };

  return {
    baseUrl,
    token,
    calls,
    storage,
    respond(method: string, path: string, answer: FakeAnswer) {
      stubs.set(stubKey(method, normalizePath(path)), answer);
    },
    fetch: fetchImpl,
  };
}

/** Anything with a Worker `fetch`, e.g. a plugin's default export. */
export interface PluginLike {
  fetch(request: Request, env?: unknown, ctx?: unknown): Response | Promise<Response>;
}

/** POSTs any body to the plugin, with the fake API injected. For testing invalid bodies. */
export function postToPlugin(
  plugin: PluginLike,
  path: string,
  body: unknown,
  api?: FakeApi,
): Promise<Response> {
  const request = new Request(FAKE_PLUGIN_ORIGIN + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const env: PluginEnv = api ? { [API_FETCH]: api.fetch } : {};
  return Promise.resolve(plugin.fetch(request, env));
}

export interface DeliverOptions {
  api: FakeApi;
  settings?: PluginSettings;
  attempt?: number;
  deliveryId?: string;
  /** Sends it as an admin's test event (`delivery.test`). */
  test?: boolean;
  installation?: Installation;
}

/** Delivers one event, as the core's `POST /events` does. Returns the plugin's answer. */
export function deliver(
  plugin: PluginLike,
  event: PluginEvent,
  options: DeliverOptions,
): Promise<Response> {
  const body: EventsRequest = {
    delivery: {
      id: options.deliveryId ?? "dlv1",
      attempt: options.attempt ?? 1,
      ...(options.test ? { test: true } : {}),
    },
    installation: options.installation ?? { ...FAKE_INSTALLATION, workspaceId: event.workspaceId },
    event,
    settings: options.settings ?? {},
    api: { baseUrl: options.api.baseUrl, token: options.api.token },
  };
  return postToPlugin(plugin, PLUGIN_PATHS.events, body, options.api);
}

export interface RunScheduledOptions {
  api: FakeApi;
  cron: string;
  /** The matching minute, epoch ms. Defaults to `FAKE_TIME`. */
  scheduledTime?: number;
  settings?: PluginSettings;
  runId?: string;
  installation?: Installation;
}

/** Runs one scheduled task, as the core's `POST /scheduled` does. Returns the plugin's answer. */
export function runScheduled(plugin: PluginLike, options: RunScheduledOptions): Promise<Response> {
  const body: ScheduledRequest = {
    run: {
      id: options.runId ?? "run1",
      cron: options.cron,
      scheduledTime: options.scheduledTime ?? FAKE_TIME,
    },
    installation: options.installation ?? FAKE_INSTALLATION,
    settings: options.settings ?? {},
    api: { baseUrl: options.api.baseUrl, token: options.api.token },
  };
  return postToPlugin(plugin, PLUGIN_PATHS.scheduled, body, options.api);
}
