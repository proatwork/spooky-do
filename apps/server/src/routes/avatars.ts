/**
 * Avatars (FR-008b, research R11): uploaded through the Worker into R2, checked by magic bytes,
 * stored under a content-hash key and served with immutable caching.
 */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { sniffImageType } from "../lib/image-type";
import { AVATAR_CACHE_CONTROL, r2AvatarStore } from "../ports/storage";
import { setImage } from "../repositories/users";

/** Spec Assumptions: avatars up to 2 MB. */
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
export const AVATAR_PATH_PREFIX = "/api/avatars/";
const KEY_PATTERN = /^[A-Za-z0-9]+-[0-9a-f]{64}$/;

async function contentKey(userId: string, bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${userId}-${hex}`;
}

function ownKey(image: string | null): string | null {
  return image?.startsWith(AVATAR_PATH_PREFIX) ? image.slice(AVATAR_PATH_PREFIX.length) : null;
}

const limit = bodyLimit({
  maxSize: MAX_AVATAR_BYTES,
  onError: () => {
    throw new AppError("AVATAR_TOO_LARGE");
  },
});

const binary = z.string().openapi({ format: "binary" });

const putRoute = createRoute({
  method: "put",
  path: "/api/me/avatar",
  middleware: [requireSession, limit] as const,
  request: {
    body: {
      content: {
        "image/png": { schema: binary },
        "image/jpeg": { schema: binary },
        "image/webp": { schema: binary },
      },
      required: true,
    },
  },
  responses: {
    200: jsonContent(z.object({ image: z.string() })),
    ...errorResponses(401, 413, 415),
  },
});

const deleteRoute = createRoute({
  method: "delete",
  path: "/api/me/avatar",
  middleware: [requireSession] as const,
  responses: {
    204: { description: "Removed; the person is shown by initials" },
    ...errorResponses(401),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/api/avatars/{key}",
  middleware: [requireSession] as const,
  request: { params: z.object({ key: z.string() }) },
  responses: {
    200: { description: "The image", content: { "image/*": { schema: binary } } },
    304: { description: "Not modified" },
    ...errorResponses(401, 404),
  },
});

export const avatarRoutes = new OpenAPIHono<AppEnv>()
  .openapi(putRoute, async (c) => {
    const bytes = await c.req.arrayBuffer();
    if (bytes.byteLength > MAX_AVATAR_BYTES) throw new AppError("AVATAR_TOO_LARGE");
    const type = sniffImageType(bytes);
    if (!type) throw new AppError("AVATAR_TYPE");
    const userId = c.var.principal.userId;
    const key = await contentKey(userId, bytes);
    const store = r2AvatarStore(c.env.AVATARS);
    await store.put(key, bytes, type);
    const image = `${AVATAR_PATH_PREFIX}${key}`;
    const previous = ownKey(await setImage(c.env.DB, userId, image));
    if (previous && previous !== key) await store.delete(previous);
    return c.json({ image }, 200);
  })
  .openapi(deleteRoute, async (c) => {
    const previous = ownKey(await setImage(c.env.DB, c.var.principal.userId, null));
    if (previous) await r2AvatarStore(c.env.AVATARS).delete(previous);
    return c.body(null, 204);
  })
  .openapi(getRoute, async (c) => {
    const { key } = c.req.valid("param");
    if (!KEY_PATTERN.test(key)) throw new AppError("NOT_FOUND");
    const object = await r2AvatarStore(c.env.AVATARS).get(key, c.req.raw.headers);
    if (!object) throw new AppError("NOT_FOUND");
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("etag", object.httpEtag);
    headers.set("cache-control", AVATAR_CACHE_CONTROL);
    headers.set("x-content-type-options", "nosniff");
    if (!object.body) return new Response(null, { status: 304, headers });
    return new Response(object.body, { status: 200, headers });
  });
