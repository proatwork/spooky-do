/** Storage port for avatars (constitution I). Business logic never touches the R2 binding directly. */
export interface StoredObject {
  body: ReadableStream | null;
  httpEtag: string;
  writeHttpMetadata(headers: Headers): void;
}

export interface AvatarStore {
  put(key: string, body: ArrayBuffer, contentType: string): Promise<void>;
  /** Conditional get: `null` body with the object means "not modified". */
  get(key: string, conditionalHeaders: Headers): Promise<StoredObject | null>;
  delete(key: string): Promise<void>;
}

/** Content-hashed keys never change content, so caches may keep them forever (research R11). */
export const AVATAR_CACHE_CONTROL = "private, max-age=31536000, immutable";

export function r2AvatarStore(bucket: R2Bucket): AvatarStore {
  return {
    async put(key, body, contentType) {
      await bucket.put(key, body, {
        httpMetadata: { contentType, cacheControl: AVATAR_CACHE_CONTROL },
      });
    },
    async get(key, conditionalHeaders) {
      const object = await bucket.get(key, { onlyIf: conditionalHeaders });
      if (!object) return null;
      return {
        body: "body" in object ? (object as R2ObjectBody).body : null,
        httpEtag: object.httpEtag,
        writeHttpMetadata: (h) => object.writeHttpMetadata(h),
      };
    },
    async delete(key) {
      await bucket.delete(key);
    },
  };
}

/** Storage port for database backups (feature 015 research R4). */
export interface BackupStore {
  /** Writes one piece with its length known up front. */
  put(key: string, body: Uint8Array): Promise<void>;
  /** The piece's bytes as a stream, or null when it is gone. */
  get(key: string): Promise<ReadableStream | null>;
  delete(keys: readonly string[]): Promise<void>;
  /** Every key under `prefix`. */
  list(prefix: string): Promise<string[]>;
}

/** R2 deletes at most this many keys per call. */
const R2_DELETE_MAX_KEYS = 1000;

export function r2BackupStore(bucket: R2Bucket): BackupStore {
  return {
    async put(key, body) {
      await bucket.put(key, body, { httpMetadata: { contentType: "application/gzip" } });
    },
    async get(key) {
      const object = await bucket.get(key);
      return object?.body ?? null;
    },
    async delete(keys) {
      for (let i = 0; i < keys.length; i += R2_DELETE_MAX_KEYS) {
        await bucket.delete(keys.slice(i, i + R2_DELETE_MAX_KEYS));
      }
    },
    async list(prefix) {
      const keys: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await bucket.list({ prefix, ...(cursor ? { cursor } : {}) });
        keys.push(...page.objects.map((o) => o.key));
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return keys;
    },
  };
}

/** Storage port for attachments (feature 008 research R1): built-in R2 or a connected bucket. */
export interface AttachmentStore {
  /** Writes a file whose length is known up front. */
  put(key: string, body: ReadableStream | Uint8Array, size: number): Promise<void>;
  /** The stored size, or null when the object isn't there. */
  head(key: string): Promise<{ size: number } | null>;
  /** The content, or the bytes in `range`, as a stream; null when the object isn't there. */
  read(key: string, range?: { offset: number; length: number }): Promise<ReadableStream | null>;
  delete(key: string): Promise<void>;
}

export function r2AttachmentStore(bucket: R2Bucket): AttachmentStore {
  return {
    async put(key, body, size) {
      const sized =
        body instanceof Uint8Array ? body : body.pipeThrough(new FixedLengthStream(size));
      await bucket.put(key, sized, {
        httpMetadata: { contentType: "application/octet-stream" },
      });
    },
    async head(key) {
      const object = await bucket.head(key);
      return object ? { size: object.size } : null;
    },
    async read(key, range) {
      const object = await bucket.get(key, range ? { range } : {});
      return object && "body" in object ? (object as R2ObjectBody).body : null;
    },
    async delete(key) {
      await bucket.delete(key);
    },
  };
}
