/** Invitations (spec User Story 3, FR-010–FR-012, contracts/http-api.md "Invitations"). */
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { emailSchema, nameSchema, passwordSchema, workspaceRoleSchema } from "@ppm/shared";
import type { Context } from "hono";
import { acceptAsNewAccount, acceptAsSignedIn, loadAcceptable } from "../auth/accept-invitation";
import { blockedByEnforcement, domainList } from "../auth/domains";
import { withSocialInvitation } from "../auth/social-invitation";
import { invitationEmail } from "../email/invitation";
import { type AppEnv, ensureAuth } from "../http/context";
import { AppError } from "../http/errors";
import { errorResponses, jsonContent } from "../http/schemas";
import { requireSession, resolvePrincipal } from "../http/session";
import { resolveScope, workspaceAccess } from "../permissions/workspace-access";
import { clock } from "../ports/clock";
import { emailSender } from "../ports/email";
import {
  createInvitation,
  getInvitation,
  type InvitationRow,
  listPending,
  type NewInvitation,
  revokeInvitation,
} from "../repositories/invitations";
import { isMemberByEmail } from "../repositories/members";
import { enabledProviders } from "../repositories/providers";
import type { WorkspaceScope } from "../repositories/scope";
import { getDomainSettings } from "../repositories/settings";
import { findUserByEmail, getEmailVerification } from "../repositories/users";
import { getWorkspace } from "../repositories/workspaces";

export const INVITATION_PATH = "/invitation/";

const InvitationSchema = z
  .object({ id: z.string(), email: z.string(), role: workspaceRoleSchema, expiresAt: z.string() })
  .openapi("Invitation");
const IdParam = z.object({ id: z.string() });
const CreatedSchema = z.object({ invitation: InvitationSchema, link: z.string().optional() });

function linkFor(c: Context<AppEnv>, id: string): string {
  return `${new URL(c.req.url).origin}${INVITATION_PATH}${id}`;
}

/** Emails the invitation when email is configured; otherwise returns the link for the admin to copy. */
async function deliver(
  c: Context<AppEnv>,
  scope: WorkspaceScope,
  workspaceName: string,
  inv: NewInvitation,
) {
  const link = linkFor(c, inv.id);
  const sender = emailSender();
  const invitation = { id: inv.id, email: inv.email, role: inv.role, expiresAt: inv.expiresAt };
  if (!sender.isConfigured()) return { invitation, link };
  await sender.send(
    invitationEmail({
      to: inv.email,
      inviter: scope.actor.name,
      workspace: workspaceName,
      role: inv.role,
      expiresAt: inv.expiresAt,
      link,
    }),
  );
  return { invitation };
}

async function loadForAdmin(
  c: Context<AppEnv>,
  id: string,
): Promise<{ inv: InvitationRow; scope: WorkspaceScope }> {
  const inv = await getInvitation(c.env.DB, id, clock().now());
  if (!inv) throw new AppError("NOT_FOUND");
  const scope = await resolveScope(c, inv.workspaceId, "admin", { write: true });
  return { inv, scope };
}

const listRoute = createRoute({
  method: "get",
  path: "/api/workspaces/{id}/invitations",
  middleware: [requireSession, workspaceAccess("admin")] as const,
  request: { params: IdParam },
  responses: { 200: jsonContent(z.array(InvitationSchema)), ...errorResponses(401, 403, 404) },
});

const createInvitationRoute = createRoute({
  method: "post",
  path: "/api/workspaces/{id}/invitations",
  middleware: [requireSession, workspaceAccess("admin", { write: true })] as const,
  request: {
    params: IdParam,
    body: {
      content: {
        "application/json": { schema: z.object({ email: emailSchema, role: workspaceRoleSchema }) },
      },
      required: true,
    },
  },
  responses: {
    201: jsonContent(CreatedSchema, "Created"),
    ...errorResponses(401, 403, 404, 409, 422),
  },
});

const resendRoute = createRoute({
  method: "post",
  path: "/api/invitations/{id}/resend",
  middleware: [requireSession] as const,
  request: { params: IdParam },
  responses: { 200: jsonContent(CreatedSchema), ...errorResponses(401, 403, 404, 409) },
});

const revokeRoute = createRoute({
  method: "delete",
  path: "/api/invitations/{id}",
  middleware: [requireSession] as const,
  request: { params: IdParam },
  responses: { 204: { description: "Revoked" }, ...errorResponses(401, 403, 404) },
});

const PublicSchema = z
  .object({
    status: z.enum(["pending", "accepting", "accepted", "revoked", "expired"]),
    workspaceName: z.string(),
    inviterName: z.string(),
    email: z.string(),
    role: workspaceRoleSchema,
    expiresAt: z.string(),
    hasAccount: z.boolean(),
    providers: z.array(z.enum(["google", "microsoft"])),
  })
  .openapi("PublicInvitation");

const publicRoute = createRoute({
  method: "get",
  path: "/api/invitations/{id}/public",
  request: { params: IdParam },
  responses: { 200: jsonContent(PublicSchema), ...errorResponses(404) },
});

const acceptRoute = createRoute({
  method: "post",
  path: "/api/invitations/{id}/accept",
  request: {
    params: IdParam,
    body: {
      content: {
        "application/json": {
          schema: z.object({ name: nameSchema.optional(), password: passwordSchema.optional() }),
        },
      },
      required: true,
    },
  },
  responses: {
    201: jsonContent(z.object({ workspaceId: z.string() }), "Accepted"),
    ...errorResponses(404, 409, 410, 422),
  },
});

const acceptSocialRoute = createRoute({
  method: "post",
  path: "/api/invitations/{id}/accept/social",
  request: {
    params: IdParam,
    body: {
      content: {
        "application/json": { schema: z.object({ provider: z.enum(["google", "microsoft"]) }) },
      },
      required: true,
    },
  },
  responses: {
    200: jsonContent(z.object({ redirectUrl: z.string() })),
    ...errorResponses(404, 409, 410),
  },
});

export const invitationRoutes = new OpenAPIHono<AppEnv>()
  .openapi(listRoute, async (c) => {
    const rows = await listPending(c.env.DB, c.var.scope, clock().now());
    return c.json(
      rows.map((r) => ({ id: r.id, email: r.email, role: r.role, expiresAt: r.expiresAt })),
      200,
    );
  })
  .openapi(createInvitationRoute, async (c) => {
    const { email, role } = c.req.valid("json");
    const scope = c.var.scope;
    if (await isMemberByEmail(c.env.DB, scope, email)) throw new AppError("ALREADY_MEMBER");
    // The invited email is admin-chosen, so it counts as verified (spec FR-021a).
    await assertAllowedAccount(c.env.DB, email, true);
    const found = await getWorkspaceName(c, scope.workspaceId);
    const inv = await createInvitation(c.env.DB, scope, email, role, clock().now());
    return c.json(await deliver(c, scope, found, inv), 201);
  })
  .openapi(resendRoute, async (c) => {
    const { inv, scope } = await loadForAdmin(c, c.req.valid("param").id);
    if (inv.status !== "pending" && inv.status !== "expired") throw new AppError("NOT_FOUND");
    // Same rules as a new invitation: not to members, not to outside emails under enforcement.
    if (await isMemberByEmail(c.env.DB, scope, inv.email)) throw new AppError("ALREADY_MEMBER");
    await assertAllowedAccount(c.env.DB, inv.email, true);
    const next = await createInvitation(
      c.env.DB,
      scope,
      inv.email,
      inv.role,
      clock().now(),
      "invitation.resent",
    );
    return c.json(await deliver(c, scope, inv.workspaceName, next), 200);
  })
  .openapi(revokeRoute, async (c) => {
    const { inv, scope } = await loadForAdmin(c, c.req.valid("param").id);
    if (inv.status === "pending") await revokeInvitation(c.env.DB, scope, inv);
    return c.body(null, 204);
  })
  .openapi(publicRoute, async (c) => {
    const inv = await getInvitation(c.env.DB, c.req.valid("param").id, clock().now());
    if (!inv) throw new AppError("NOT_FOUND");
    const [account, providers] = await Promise.all([
      findUserByEmail(c.env.DB, inv.email),
      enabledProviders(c.env.DB),
    ]);
    return c.json(
      {
        status: inv.status,
        workspaceName: inv.workspaceName,
        inviterName: inv.inviterName,
        email: inv.email,
        role: inv.role,
        expiresAt: inv.expiresAt,
        hasAccount: account !== null,
        providers,
      },
      200,
    );
  })
  .openapi(acceptSocialRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { provider } = c.req.valid("json");
    const inv = await loadAcceptable(c.env.DB, id);
    if (!(await enabledProviders(c.env.DB)).includes(provider)) throw new AppError("NOT_FOUND");
    const auth = await ensureAuth(c);
    // The invitation ID rides inside better-auth's signed OAuth state (research R6).
    const res = await withSocialInvitation(inv.id, () =>
      auth.api.signInSocial({
        body: {
          provider,
          callbackURL: `/workspace/${inv.workspaceId}`,
          errorCallbackURL: `${INVITATION_PATH}${inv.id}`,
          requestSignUp: true,
          disableRedirect: true,
        },
        headers: c.req.raw.headers,
        asResponse: true,
      }),
    );
    const body = (await res.json()) as { url?: string };
    if (!body.url) throw new AppError("INTERNAL_ERROR");
    const out = c.json({ redirectUrl: body.url }, 200);
    for (const cookie of res.headers.getSetCookie()) out.headers.append("set-cookie", cookie);
    return out;
  })
  .openapi(acceptRoute, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const inv = await loadAcceptable(c.env.DB, id);
    const principal = await resolvePrincipal(c);
    if (principal) {
      const me = await getEmailVerification(c.env.DB, principal.userId);
      await assertAllowedAccount(c.env.DB, principal.email, me?.verified ?? false);
      await acceptAsSignedIn(c.env.DB, inv, principal);
      return c.json({ workspaceId: inv.workspaceId }, 201);
    }
    if (!body.name || !body.password)
      throw new AppError("VALIDATION_FAILED", {
        issues: [{ path: "name,password", message: "required" }],
      });
    await assertAllowedAccount(c.env.DB, inv.email, true);
    const auth = await ensureAuth(c);
    await acceptAsNewAccount(c.env.DB, auth, inv, { name: body.name, password: body.password });
    const signIn = await auth.api.signInEmail({
      body: { email: inv.email, password: body.password },
      headers: c.req.raw.headers,
      asResponse: true,
    });
    const res = c.json({ workspaceId: inv.workspaceId }, 201);
    for (const cookie of signIn.headers.getSetCookie()) res.headers.append("set-cookie", cookie);
    return res;
  });

/** FR-021a: while enforcement is on, outside emails can't be invited or accept. */
async function assertAllowedAccount(
  d1: D1Database,
  email: string,
  verified: boolean,
): Promise<void> {
  const settings = await getDomainSettings(d1);
  if (blockedByEnforcement(settings, email, verified)) {
    const details = { domains: domainList(settings) };
    throw new AppError("DOMAIN_NOT_ALLOWED", details, details);
  }
}

async function getWorkspaceName(c: Context<AppEnv>, workspaceId: string): Promise<string> {
  const w = await getWorkspace(c.env.DB, workspaceId);
  if (!w) throw new AppError("NOT_FOUND");
  return w.name;
}
