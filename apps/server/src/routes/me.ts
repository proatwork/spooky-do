/** The signed-in person (spec FR-008b, contracts/http-api.md "Me and avatars"). Extended by US2 and US4. */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  ACCOUNT_SETTINGS_PATH,
  type Appearance,
  accentSchema,
  DIGEST_FREQUENCIES,
  digestSettingsPatchSchema,
  nameSchema,
  passwordSchema,
  positionSchema,
  themeSchema,
  workspaceRoleSchema,
} from "@ppm/shared";
import { passwordHasher } from "../auth/password";
import { type AppEnv, ensureAuth } from "../http/context";
import { AppError } from "../http/errors";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession } from "../http/session";
import { closeUserSessions, pushToUser } from "../live/push";
import { clock } from "../ports/clock";
import { getDigestSettings, updateDigestSettings } from "../repositories/digest-settings";
import { getWorkspaceAndMembership } from "../repositories/members";
import {
  listAccountProviders,
  replacePassword,
  setLastWorkspaceQuery,
  updateProfile,
} from "../repositories/profile";
import { enabledProviders } from "../repositories/providers";
import { listWorkspacesForUser } from "../repositories/workspaces";

/** Feature 002: Light, Dark or Auto, and one of the 8 accents (spec FR-016). */
const AppearanceSchema = z
  .object({ theme: themeSchema, accent: accentSchema })
  .openapi("Appearance");

export const MeSchema = z
  .object({
    user: z.object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
      image: z.string().nullable(),
      position: z.string().nullable(),
      isDeploymentAdmin: z.boolean(),
      mustChangePassword: z.boolean(),
      appearance: AppearanceSchema,
      /** Feature 007: null until the browser reports one (FR-010). */
      timeZone: z.string().nullable(),
    }),
    workspaces: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        role: workspaceRoleSchema,
        archived: z.boolean(),
      }),
    ),
  })
  .openapi("Me");

const getMeRoute = createRoute({
  method: "get",
  path: "/api/me",
  middleware: [requireSession] as const,
  responses: { 200: jsonContent(MeSchema), ...errorResponses(401) },
});

const ProfileUser = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
  position: z.string().nullable(),
  appearance: AppearanceSchema,
});

const patchMeRoute = createRoute({
  method: "patch",
  path: "/api/me",
  middleware: [requireSession] as const,
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            name: nameSchema.optional(),
            position: positionSchema.nullable().optional(),
            theme: themeSchema.optional(),
            accent: accentSchema.optional(),
          }),
        },
      },
      required: true,
    },
  },
  responses: { 200: jsonContent(z.object({ user: ProfileUser })), ...errorResponses(401, 422) },
});

const passwordRoute = createRoute({
  method: "post",
  path: "/api/me/password",
  middleware: [requireSession] as const,
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            currentPassword: z.string().max(256).optional(),
            newPassword: passwordSchema,
          }),
        },
      },
      required: true,
    },
  },
  responses: { 204: { description: "Changed; other sessions ended" }, ...errorResponses(401, 422) },
});

const lastWorkspaceRoute = createRoute({
  method: "post",
  path: "/api/me/last-workspace",
  middleware: [requireSession] as const,
  request: {
    body: {
      content: { "application/json": { schema: z.object({ workspaceId: z.string() }) } },
      required: true,
    },
  },
  responses: { 204: { description: "Saved" }, ...errorResponses(401, 404) },
});

const accountsRoute = createRoute({
  method: "get",
  path: "/api/me/accounts",
  middleware: [requireSession] as const,
  responses: {
    200: jsonContent(
      z.array(z.object({ provider: z.enum(["credential", "google", "microsoft"]) })),
    ),
    ...errorResponses(401),
  },
});

const linkRoute = createRoute({
  method: "post",
  path: "/api/me/accounts/{provider}/link",
  middleware: [requireSession] as const,
  request: { params: z.object({ provider: z.enum(["google", "microsoft"]) }) },
  responses: {
    200: jsonContent(z.object({ redirectUrl: z.string() })),
    ...errorResponses(401, 404),
  },
});

/** Where the account page lives (feature 016); linking returns there. */
const PROFILE_PATH = ACCOUNT_SETTINGS_PATH;

/** Feature 007 contracts/http-api.md "DigestSettings". */
const DigestSettingsSchema = z
  .object({
    frequency: z.enum(DIGEST_FREQUENCIES),
    timeZone: z.string().nullable(),
    nextDigestAt: z.number().nullable(),
    emailAvailable: z.boolean(),
  })
  .openapi("DigestSettings");

const getDigestRoute = createRoute({
  method: "get",
  path: "/api/me/digest",
  middleware: [requireSession] as const,
  responses: { 200: jsonContent(DigestSettingsSchema), ...errorResponses(401) },
});

const putDigestRoute = createRoute({
  method: "put",
  path: "/api/me/digest",
  middleware: [requireSession] as const,
  request: {
    body: {
      content: { "application/json": { schema: digestSettingsPatchSchema } },
      required: true,
    },
  },
  responses: { 200: jsonContent(DigestSettingsSchema), ...errorResponses(401, 422) },
});

export const meRoutes = new OpenAPIHono<AppEnv>()
  .openapi(getMeRoute, async (c) => {
    const p = c.var.principal;
    const workspaces = await listWorkspacesForUser(c.env.DB, p.userId, p.isDeploymentAdmin, {
      includeArchived: true,
    });
    return c.json(
      {
        user: {
          id: p.userId,
          name: p.name,
          email: p.email,
          image: p.image,
          position: p.position,
          isDeploymentAdmin: p.isDeploymentAdmin,
          mustChangePassword: p.mustChangePassword,
          appearance: p.appearance,
          timeZone: p.digest.timeZone,
        },
        workspaces,
      },
      200,
    );
  })
  .openapi(patchMeRoute, async (c) => {
    const body = c.req.valid("json");
    const changes: { name?: string; position?: string | null } & Partial<Appearance> = {};
    if (body.name !== undefined) changes.name = body.name;
    if (body.position !== undefined) changes.position = body.position === "" ? null : body.position;
    if (body.theme !== undefined) changes.theme = body.theme;
    if (body.accent !== undefined) changes.accent = body.accent;
    // Only ever the caller's own row (feature 002 FR-023).
    const { theme, accent, ...user } = await updateProfile(
      c.env.DB,
      c.var.principal.userId,
      changes,
    );
    return c.json({ user: { ...user, appearance: { theme, accent } } }, 200);
  })
  .openapi(passwordRoute, async (c) => {
    const { currentPassword, newPassword } = c.req.valid("json");
    const p = c.var.principal;
    if (!p.mustChangePassword) {
      // A normal change proves the current password (better-auth checks it).
      if (!currentPassword) throw new AppError("INVALID_CREDENTIALS");
      const auth = await ensureAuth(c);
      const ok = await auth.api
        .verifyPassword({ body: { password: currentPassword }, headers: c.req.raw.headers })
        .then(() => true)
        .catch(() => false);
      if (!ok) throw new AppError("INVALID_CREDENTIALS");
    }
    const ended = await replacePassword(
      c.env.DB,
      p.userId,
      await passwordHasher.hash(newPassword),
      p.sessionId,
    );
    // live-channel.md: other devices learn at once that their session ended.
    if (ended.length > 0) {
      await pushToUser(
        c.env,
        p.userId,
        { type: "SESSIONS_ENDED", sessionIds: ended },
        { excludeSessionId: p.sessionId },
      );
      await closeUserSessions(c.env, p.userId, ended);
    }
    return c.body(null, 204);
  })
  .openapi(accountsRoute, async (c) => {
    const accounts = await listAccountProviders(c.env.DB, c.var.principal.userId);
    return c.json(
      accounts.map((provider) => ({ provider })),
      200,
    );
  })
  .openapi(linkRoute, async (c) => {
    const { provider } = c.req.valid("param");
    if (!(await enabledProviders(c.env.DB)).includes(provider)) throw new AppError("NOT_FOUND");
    const auth = await ensureAuth(c);
    const res = await auth.api.linkSocialAccount({
      body: {
        provider,
        callbackURL: PROFILE_PATH,
        errorCallbackURL: PROFILE_PATH,
        disableRedirect: true,
      },
      headers: c.req.raw.headers,
      asResponse: true,
    });
    const body = (await res.json()) as { url?: string };
    if (!body.url) throw new AppError("INTERNAL_ERROR");
    const out = c.json({ redirectUrl: body.url }, 200);
    for (const cookie of res.headers.getSetCookie()) out.headers.append("set-cookie", cookie);
    return out;
  })
  .openapi(getDigestRoute, async (c) => {
    const p = c.var.principal;
    return c.json(await getDigestSettings(c.env.DB, p.userId, p.digest, clock().now()), 200);
  })
  .openapi(putDigestRoute, async (c) => {
    const p = c.var.principal;
    const patch = c.req.valid("json");
    return c.json(
      await updateDigestSettings(c.env.DB, p.userId, p.digest, patch, clock().now()),
      200,
    );
  })
  .openapi(lastWorkspaceRoute, async (c) => {
    const { workspaceId } = c.req.valid("json");
    const p = c.var.principal;
    const found = await getWorkspaceAndMembership(c.env.DB, workspaceId, p.userId);
    if (!found || (!found.role && !p.isDeploymentAdmin)) throw new AppError("NOT_FOUND");
    await setLastWorkspaceQuery(c.env.DB, p.userId, workspaceId).execute();
    return c.body(null, 204);
  });
