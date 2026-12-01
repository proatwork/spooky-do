/** Notifications and settings (feature 006 contracts/http-api.md). Only the caller's own data. */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  EMAIL_SETTING_TYPES,
  type EmailSettings,
  emailSettingsPatchSchema,
  NOTIFICATION_KINDS,
  NOTIFICATION_REASONS,
  NOTIFICATION_SETTING_TYPES,
  type NotificationSettings,
} from "@ppm/shared";
import type { Context } from "hono";
import type { AppEnv } from "../http/context";
import { AppError } from "../http/errors";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { pushToUser } from "../live/push";
import {
  getSettings,
  inboxPage,
  readAll,
  setRead,
  unreadCount,
  updateSettings,
} from "../repositories/notifications";

const PersonSchema = z.object({
  id: z.string(),
  name: z.string(),
  image: z.string().nullable(),
  inWorkspace: z.boolean(),
});

const NotificationSchema = z
  .object({
    id: z.string(),
    kind: z.enum(NOTIFICATION_KINDS),
    readAt: z.number().nullable(),
    firstEventAt: z.number(),
    lastEventAt: z.number(),
    eventCount: z.number(),
    actorIds: z.array(z.string()),
    events: z.array(
      z.object({
        changeEventId: z.string(),
        sequence: z.number(),
        target: z.object({ eventId: z.string(), sequence: z.number() }),
        reason: z.enum(NOTIFICATION_REASONS),
        at: z.number(),
        action: z.string(),
        actorId: z.string(),
        via: z.enum(["app", "api", "mcp", "plugin"]),
        changes: z.record(z.string(), z.unknown()),
        commentDeleted: z.literal(true).optional(),
      }),
    ),
    moreEvents: z.number(),
    excerpt: z.string().nullable(),
    task: z.object({
      id: z.string(),
      ref: z.string(),
      number: z.number(),
      title: z.string(),
      archived: z.boolean(),
    }),
    project: z.object({ key: z.string(), name: z.string() }),
    workspace: z.object({ id: z.string(), name: z.string() }),
  })
  .openapi("Notification");

const NotificationPageSchema = z.object({
  items: z.array(NotificationSchema),
  nextCursor: z.string().nullable(),
  unreadCount: z.number(),
  people: z.record(z.string(), PersonSchema),
  columns: z.record(z.string(), z.object({ name: z.string() })),
  multipleWorkspaces: z.boolean(),
});

const SettingsSchema = z
  .object({
    ...(Object.fromEntries(NOTIFICATION_SETTING_TYPES.map((t) => [t, z.boolean()])) as Record<
      (typeof NOTIFICATION_SETTING_TYPES)[number],
      z.ZodBoolean
    >),
    // Feature 007 (research R11): the email choice per type, mentions and assignments included.
    email: z.object(
      Object.fromEntries(EMAIL_SETTING_TYPES.map((t) => [t, z.boolean()])) as Record<
        (typeof EMAIL_SETTING_TYPES)[number],
        z.ZodBoolean
      >,
    ),
  })
  .openapi("NotificationSettings");

const idParams = z.object({ id: z.string() });
const ReadSchema = z.object({
  notification: z.object({ id: z.string(), readAt: z.number().nullable() }),
  unreadCount: z.number(),
});

const listRoute = createRoute({
  method: "get",
  path: "/api/me/notifications",
  description:
    'List your notifications, newest first. unread "1" shows unread ones only. Paged: pass nextCursor back as cursor for more.',
  middleware: [requireSession] as const,
  request: {
    query: z.object({ cursor: z.string().optional(), unread: z.enum(["0", "1"]).optional() }),
  },
  responses: { 200: jsonContent(NotificationPageSchema), ...errorResponses(401) },
});

const countRoute = createRoute({
  method: "get",
  path: "/api/me/notifications/unread-count",
  description: "Count your unread notifications.",
  middleware: [requireSession] as const,
  responses: { 200: jsonContent(z.object({ unreadCount: z.number() })), ...errorResponses(401) },
});

const READ_DESCRIPTIONS = {
  read: "Mark one notification as read.",
  unread: "Mark one notification as unread again.",
} as const;

const readRoute = (action: "read" | "unread") =>
  createRoute({
    method: "post",
    path: `/api/me/notifications/{id}/${action}`,
    description: READ_DESCRIPTIONS[action],
    middleware: [requireSession] as const,
    request: { params: idParams },
    responses: { 200: jsonContent(ReadSchema), ...errorResponses(401, 404) },
  });

const readAllRoute = createRoute({
  method: "post",
  path: "/api/me/notifications/read-all",
  description: "Mark all your notifications as read.",
  middleware: [requireSession] as const,
  responses: { 200: jsonContent(z.object({ unreadCount: z.literal(0) })), ...errorResponses(401) },
});

const getSettingsRoute = createRoute({
  method: "get",
  path: "/api/me/notification-settings",
  middleware: [requireSession] as const,
  responses: { 200: jsonContent(SettingsSchema), ...errorResponses(401) },
});

const putSettingsRoute = createRoute({
  method: "put",
  path: "/api/me/notification-settings",
  middleware: [requireSession] as const,
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.record(z.string(), z.union([z.boolean(), emailSettingsPatchSchema])),
        },
      },
      required: true,
    },
  },
  responses: { 200: jsonContent(SettingsSchema), ...errorResponses(401, 422) },
});

/** Mentions and assignments always notify (spec FR-022). */
const ALWAYS_ON = new Set(["mention", "assigned", "unassigned", "assignments", "mentions"]);

function settingsPatch(body: Record<string, boolean | Partial<EmailSettings>>): {
  app: Partial<NotificationSettings>;
  email: Partial<EmailSettings>;
} {
  const patch: Partial<NotificationSettings> = {};
  let email: Partial<EmailSettings> = {};
  for (const [key, on] of Object.entries(body)) {
    if (key === "email" && typeof on === "object") {
      email = on;
      continue;
    }
    if (typeof on !== "boolean") {
      throw new AppError("VALIDATION_FAILED", { reason: "unknownType", type: key });
    }
    if (ALWAYS_ON.has(key)) throw new AppError("VALIDATION_FAILED", { reason: "alwaysOn" });
    if (!(NOTIFICATION_SETTING_TYPES as readonly string[]).includes(key)) {
      throw new AppError("VALIDATION_FAILED", { reason: "unknownType", type: key });
    }
    patch[key as keyof NotificationSettings] = on;
  }
  return { app: patch, email };
}

/**
 * Tells the person's open screens their count changed (contracts/live-channel.md). Sent to every
 * socket, the acting one included: two tabs of one browser share a session, so excluding it would
 * skip the other tab, and the count is absolute, so receiving it twice changes nothing.
 */
function pushCount(c: Context<AppEnv>, count: number) {
  c.executionCtx.waitUntil(
    pushToUser(c.env, c.var.principal.userId, {
      type: "NOTIFICATIONS_CHANGED",
      unreadCount: count,
    }),
  );
}

export const notificationRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const q = c.req.valid("query");
    const page = await inboxPage(c.env.DB, c.var.principal.userId, {
      ...(q.cursor ? { cursor: q.cursor } : {}),
      unreadOnly: q.unread === "1",
    });
    return c.json(page, 200);
  })
  .openapi(countRoute, async (c) => {
    return c.json({ unreadCount: await unreadCount(c.env.DB, c.var.principal.userId) }, 200);
  })
  .openapi(readRoute("read"), async (c) => {
    const result = await setRead(c.env.DB, c.var.principal.userId, c.req.valid("param").id, true);
    pushCount(c, result.unreadCount);
    return c.json(result, 200);
  })
  .openapi(readRoute("unread"), async (c) => {
    const result = await setRead(c.env.DB, c.var.principal.userId, c.req.valid("param").id, false);
    pushCount(c, result.unreadCount);
    return c.json(result, 200);
  })
  .openapi(readAllRoute, async (c) => {
    await readAll(c.env.DB, c.var.principal.userId);
    pushCount(c, 0);
    return c.json({ unreadCount: 0 as const }, 200);
  })
  .openapi(getSettingsRoute, async (c) => {
    return c.json(await getSettings(c.env.DB, c.var.principal.userId), 200);
  })
  .openapi(putSettingsRoute, async (c) => {
    const patch = settingsPatch(c.req.valid("json"));
    return c.json(
      await updateSettings(c.env.DB, c.var.principal.userId, patch.app, patch.email),
      200,
    );
  });
