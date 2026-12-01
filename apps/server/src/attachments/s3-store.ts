/**
 * A connected S3-compatible bucket (feature 008 research R1): AWS S3, R2's S3 API, Backblaze B2,
 * Wasabi, MinIO. Requests are signed with `aws4fetch` (SigV4) and use path-style addresses
 * (`{endpoint}/{bucket}/{key}`), which every provider accepts. `fetch` is injected, so tests run
 * the adapter against a fake S3 and the signing against AWS's published example (R1b).
 */
import { AwsClient } from "aws4fetch";
import type { AttachmentStore } from "../ports/storage";

export interface S3Config {
  /** `https://…`, with no bucket in it. */
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** How a bucket call failed: its keys were refused, or it couldn't be reached or answered badly. */
export type StorageFailure = "auth" | "unavailable";

export class StorageError extends Error {
  // A plain field, not a parameter property, so `pnpm test:s3` can run this file in Node.
  readonly failure: StorageFailure;

  constructor(failure: StorageFailure, message: string) {
    super(message);
    this.name = "StorageError";
    this.failure = failure;
  }
}

/** A connected bucket also takes uploads straight from the browser (research R3). */
export interface DirectUploadStore extends AttachmentStore {
  /** A PUT address for one file, signed with its type, that expires after `expiresIn` seconds. */
  presignPut(
    key: string,
    contentType: string,
    expiresIn: number,
  ): Promise<{ url: string; headers: Record<string, string> }>;
  /** Whether the bucket accepts uploads from `origin` (its CORS rules), by a preflight. */
  probeCors(origin: string): Promise<boolean>;
}

/** How long a bucket call that moves no file may take. */
export const S3_CALL_TIMEOUT_MS = 15_000;
/** The key the CORS preflight asks about; nothing is ever stored there. */
const CORS_PROBE_KEY = "ppm-cors-probe";

type Fetch = (request: Request) => Promise<Response>;

/**
 * At most `length` bytes of `body` after skipping `offset`: for a bucket that ignores `Range` and
 * sends the whole file, which must never be read whole into the Worker.
 */
function slice(body: ReadableStream<Uint8Array>, offset: number, length: number) {
  const reader = body.getReader();
  let skip = offset;
  let left = length;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (left <= 0) {
        controller.close();
        await reader.cancel();
        return;
      }
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      let chunk = value;
      if (skip > 0) {
        const dropped = Math.min(skip, chunk.length);
        chunk = chunk.subarray(dropped);
        skip -= dropped;
      }
      if (chunk.length === 0) return;
      const taken = chunk.subarray(0, left);
      left -= taken.length;
      controller.enqueue(taken);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

/** `a/b c` → `a/b%20c`: each segment encoded, slashes kept. */
const encodeKey = (key: string) => key.split("/").map(encodeURIComponent).join("/");

export function s3AttachmentStore(
  config: S3Config,
  fetchFn: Fetch = (r) => fetch(r),
  /** A fixed signing time (`YYYYMMDDTHHMMSSZ`), for tests. */
  datetime?: string,
): DirectUploadStore {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region,
    service: "s3",
    retries: 0,
  });
  const base = config.endpoint.replace(/\/+$/, "");
  const objectUrl = (key: string) =>
    `${base}/${encodeURIComponent(config.bucket)}/${encodeKey(key)}`;
  const aws = datetime ? { datetime } : {};

  async function call(init: RequestInit & { url: string; timeout?: boolean }): Promise<Response> {
    const { url, timeout = true, ...rest } = init;
    let response: Response;
    try {
      const signed = await client.sign(url, { ...rest, aws });
      // Never followed: a bucket address that redirects elsewhere is a failure, not a hop.
      response = await fetchFn(
        new Request(signed, {
          redirect: "manual",
          ...(timeout ? { signal: AbortSignal.timeout(S3_CALL_TIMEOUT_MS) } : {}),
        }),
      );
    } catch (error) {
      throw new StorageError("unavailable", `The bucket couldn't be reached: ${String(error)}`);
    }
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      throw new StorageError("auth", `The bucket refused the keys (${response.status}).`);
    }
    return response;
  }

  function unexpected(response: Response, what: string): StorageError {
    void response.body?.cancel();
    return new StorageError("unavailable", `The bucket answered ${response.status} to ${what}.`);
  }

  return {
    async put(key, body, size) {
      const sized =
        body instanceof Uint8Array ? body : body.pipeThrough(new FixedLengthStream(size));
      const response = await call({
        url: objectUrl(key),
        method: "PUT",
        headers: { "content-type": "application/octet-stream", "content-length": String(size) },
        body: sized,
        timeout: false,
      });
      if (!response.ok) throw unexpected(response, "a write");
      await response.body?.cancel();
    },
    async head(key) {
      const response = await call({ url: objectUrl(key), method: "HEAD" });
      if (response.status === 404) return null;
      if (!response.ok) throw unexpected(response, "a check");
      const size = Number(response.headers.get("content-length"));
      if (!Number.isSafeInteger(size)) {
        throw new StorageError("unavailable", "The bucket didn't say how big the file is.");
      }
      return { size };
    },
    async read(key, range) {
      const headers: Record<string, string> = range
        ? { range: `bytes=${range.offset}-${range.offset + range.length - 1}` }
        : {};
      const response = await call({ url: objectUrl(key), method: "GET", headers, timeout: false });
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      // A range past an empty file's end: nothing to read.
      if (response.status === 416) {
        await response.body?.cancel();
        return new Response(new Uint8Array(0)).body;
      }
      if (!response.ok) throw unexpected(response, "a read");
      // A whole answer to a ranged read: only the asked-for bytes go on.
      if (range && response.status !== 206 && response.body) {
        return slice(response.body, range.offset, range.length);
      }
      return response.body;
    },
    async delete(key) {
      const response = await call({ url: objectUrl(key), method: "DELETE" });
      // Deleting what isn't there is done already.
      if (!response.ok && response.status !== 404) throw unexpected(response, "a delete");
      await response.body?.cancel();
    },
    async presignPut(key, contentType, expiresIn) {
      const url = new URL(objectUrl(key));
      url.searchParams.set("X-Amz-Expires", String(expiresIn));
      const headers = { "content-type": contentType };
      // The type is a signed header (research R3), so the browser can't send another one.
      const signed = await client.sign(url.toString(), {
        method: "PUT",
        headers,
        aws: { ...aws, signQuery: true, allHeaders: true },
      });
      return { url: signed.url, headers };
    },
    async probeCors(origin) {
      // A preflight is never signed: browsers don't sign theirs either.
      let response: Response;
      try {
        response = await fetchFn(
          new Request(objectUrl(CORS_PROBE_KEY), {
            method: "OPTIONS",
            headers: {
              origin,
              "access-control-request-method": "PUT",
              "access-control-request-headers": "content-type",
            },
            signal: AbortSignal.timeout(S3_CALL_TIMEOUT_MS),
            redirect: "manual",
          }),
        );
      } catch (error) {
        throw new StorageError("unavailable", `The bucket couldn't be reached: ${String(error)}`);
      }
      await response.body?.cancel();
      const allowed = response.headers.get("access-control-allow-origin");
      return response.ok && (allowed === origin || allowed === "*");
    },
  };
}
