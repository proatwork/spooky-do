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
