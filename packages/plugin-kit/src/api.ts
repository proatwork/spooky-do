/**
 * A typed client for the public API, as a plugin calls it (feature 011 research R10, R12): every
 * call goes to `{baseUrl}/api{path}` with the installation's bearer token. Plugin storage
 * (research R9) has its own helpers.
 */
import type { ApiAccess } from "./protocol";

/** Any `fetch`: the runtime's, or the harness's fake. */
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** The runtime's fetch, called unbound so workerd doesn't throw "Illegal invocation". */
export const runtimeFetch: FetchLike = (input, init) => fetch(input, init);

export const API_PREFIX = "/api";
export const STORAGE_PATH = "/plugin/storage";
const HTTP_NO_CONTENT = 204;
/** The core's code for a missing storage key (anything else, e.g. a platform 404, throws). */
const NOT_FOUND_CODE = "NOT_FOUND";
/** The code when an error answer isn't the core's `{ code, message }` (e.g. a platform 502). */
export const UNKNOWN_ERROR_CODE = "HTTP_ERROR";
/** How much of an unexpected answer an error message quotes. */
export const SHORT_TEXT_MAX_LENGTH = 200;

/** A non-2xx answer from the API. `code` is the core's error code, e.g. `NOT_FOUND`. */
export class ApiCallError extends Error {
  override readonly name = "ApiCallError";
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export interface StorageItem {
  key: string;
  updatedAt: number;
}

export interface StoragePage {
  items: StorageItem[];
  nextCursor: string | null;
}

export interface PluginStorage {
  /** The value, or null when the key isn't set. */
  get(key: string): Promise<string | null>;
  /** Sets the value. Throws `STORAGE_FULL` past the quota. */
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** One page of keys, optionally under a prefix. Pass `nextCursor` back for the next page. */
  list(prefix?: string, cursor?: string | null): Promise<StoragePage>;
}

export interface ApiClient {
  /** The deployment's origin: links into the app start here. */
  readonly baseUrl: string;
  get<T = unknown>(path: string): Promise<T>;
  post<T = unknown>(path: string, body?: unknown): Promise<T>;
  patch<T = unknown>(path: string, body?: unknown): Promise<T>;
  put<T = unknown>(path: string, body?: unknown): Promise<T>;
  delete<T = unknown>(path: string, body?: unknown): Promise<T>;
  storage: PluginStorage;
}

/** The core answers errors as `{ code, message, details? }` (apps/server/src/http/errors.ts). */
async function toError(response: Response): Promise<ApiCallError> {
  const text = await response.text();
  try {
    const body = JSON.parse(text) as Record<string, unknown>;
    if (typeof body.code === "string") {
      const message = typeof body.message === "string" ? body.message : body.code;
      return new ApiCallError(response.status, body.code, message, body.details);
    }
  } catch {
    // Not JSON: fall through to the status.
  }
  return new ApiCallError(
    response.status,
    UNKNOWN_ERROR_CODE,
    `The API answered ${response.status}${text ? `: ${text.slice(0, SHORT_TEXT_MAX_LENGTH)}` : ""}`,
  );
}

/** A client for one call's `api` access. `fetchImpl` defaults to the runtime's fetch. */
export function apiClient(api: ApiAccess, fetchImpl: FetchLike = runtimeFetch): ApiClient {
  const root = api.baseUrl.replace(/\/+$/, "") + API_PREFIX;

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!path.startsWith("/")) throw new Error(`API paths start with "/": ${path}`);
    const headers: Record<string, string> = { authorization: `Bearer ${api.token}` };
    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const response = await fetchImpl(root + path, init);
    if (!response.ok) throw await toError(response);
    if (response.status === HTTP_NO_CONTENT) return undefined as T;
    const text = await response.text();
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ApiCallError(
        response.status,
        UNKNOWN_ERROR_CODE,
        `The API answered ${response.status} with a body that isn't JSON.`,
      );
    }
  }

  const keyPath = (key: string) => `${STORAGE_PATH}/${encodeURIComponent(key)}`;

  const storage: PluginStorage = {
    async get(key) {
      try {
        return (await call<{ key: string; value: string }>("GET", keyPath(key))).value;
      } catch (error) {
        if (error instanceof ApiCallError && error.code === NOT_FOUND_CODE) return null;
        throw error;
      }
    },
    async put(key, value) {
      await call("PUT", keyPath(key), { value });
    },
    async delete(key) {
      await call("DELETE", keyPath(key));
    },
    list(prefix, cursor) {
      const query = new URLSearchParams();
      if (prefix) query.set("prefix", prefix);
      if (cursor) query.set("cursor", cursor);
      const qs = query.toString();
      return call<StoragePage>("GET", qs ? `${STORAGE_PATH}?${qs}` : STORAGE_PATH);
    },
  };

  return {
    baseUrl: api.baseUrl.replace(/\/+$/, ""),
    get: (path) => call("GET", path),
    post: (path, body) => call("POST", path, body),
    patch: (path, body) => call("PATCH", path, body),
    put: (path, body) => call("PUT", path, body),
    delete: (path, body) => call("DELETE", path, body),
    storage,
  };
}
