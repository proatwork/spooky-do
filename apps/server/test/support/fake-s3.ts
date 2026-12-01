/**
 * An in-process S3 for feature 008's tests (research R1b): path-style objects in a map, CORS
 * preflights, and switches for refused keys, outages and size games. It checks that requests are
 * signed, not that the signatures are right; the AWS example test covers that.
 */
export interface FakeS3Options {
  /** Answer every signed call with 403. */
  refuse?: boolean;
  /** Answer every call with 500. */
  broken?: boolean;
  /** Throw as if the network failed. */
  unreachable?: boolean;
  /** The origin the bucket's CORS rules allow; null allows none. */
  allowedOrigin?: string | null;
}

export interface SeenRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
}

export class FakeS3 {
  readonly objects = new Map<string, Uint8Array>();
  readonly seen: SeenRequest[] = [];

  constructor(
    readonly endpoint = "https://s3.example.com",
    readonly bucket = "files",
    public options: FakeS3Options = {},
  ) {}

  /** The stored object of a key, by the key the app uses. */
  object(key: string): Uint8Array | undefined {
    return this.objects.get(key);
  }

  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request && !init ? input : new Request(input, init);
    const url = new URL(request.url);
    this.seen.push({
      method: request.method,
      url: request.url,
      headers: Object.fromEntries(request.headers),
    });
    if (this.options.unreachable) throw new TypeError("Network connection lost.");
    if (this.options.broken) return new Response("oops", { status: 500 });
    const prefix = `/${this.bucket}/`;
    if (url.origin !== new URL(this.endpoint).origin || !url.pathname.startsWith(prefix)) {
      return new Response("NoSuchBucket", { status: 404 });
    }
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    if (request.method === "OPTIONS") {
      const origin = request.headers.get("origin");
      const allowed = this.options.allowedOrigin;
      if (allowed && origin === allowed) {
        return new Response(null, {
          status: 200,
          headers: {
            "access-control-allow-origin": origin,
            "access-control-allow-methods": "PUT",
            "access-control-allow-headers": "content-type",
          },
        });
      }
      return new Response("CORSResponse: not allowed", { status: 403 });
    }
    const signed =
      request.headers.get("authorization")?.startsWith("AWS4-HMAC-SHA256") ||
      url.searchParams.has("X-Amz-Signature");
    if (!signed) return new Response("AccessDenied", { status: 403 });
    if (this.options.refuse) return new Response("InvalidAccessKeyId", { status: 403 });
    switch (request.method) {
      case "PUT": {
        this.objects.set(key, new Uint8Array(await request.arrayBuffer()));
        return new Response(null, { status: 200 });
      }
      case "HEAD": {
        const object = this.objects.get(key);
        return object
          ? new Response(null, {
              status: 200,
              headers: { "content-length": String(object.length) },
            })
          : new Response(null, { status: 404 });
      }
      case "GET": {
        const object = this.objects.get(key);
        if (!object) return new Response("NoSuchKey", { status: 404 });
        const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.get("range") ?? "");
        if (range) {
          const start = Number(range[1]);
          const end = Math.min(Number(range[2]), object.length - 1);
          if (start >= object.length) return new Response(null, { status: 416 });
          return new Response(object.slice(start, end + 1), { status: 206 });
        }
        return new Response(object, { status: 200 });
      }
      case "DELETE": {
        this.objects.delete(key);
        return new Response(null, { status: 204 });
      }
      default:
        return new Response("MethodNotAllowed", { status: 405 });
    }
  };
}
