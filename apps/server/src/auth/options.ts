/**
 * The schema-shaping part of the better-auth configuration, shared by the runtime instance
 * (`instance.ts`) and the Node-safe CLI config (`auth.cli.config.ts`) that generates the
 * migration SQL (research R16). It must not import `cloudflare:workers` or repositories.
 */

import { oauthProvider } from "@better-auth/oauth-provider";
import { DEFAULT_ACCENT, DEFAULT_DIGEST_FREQUENCY, DEFAULT_THEME } from "@ppm/shared";
import type { BetterAuthOptions } from "better-auth";
import { admin, jwt, organization } from "better-auth/plugins";
import {
  DEPLOYMENT_ADMIN_ROLE,
  deploymentAc,
  deploymentRoles,
  workspaceAc,
  workspaceRoles,
} from "../permissions/roles";

/** Spec Assumptions: invitations expire after 7 days. */
export const INVITATION_EXPIRES_IN_SECONDS = 7 * 24 * 60 * 60;
/** Spec Assumptions: sessions last 30 days, renewed while in use (data-model.md `session.expires_at`). */
export const SESSION_EXPIRES_IN_SECONDS = 30 * 24 * 60 * 60;
/** Renew a session once it is older than this (data-model.md `session.expires_at`). */
export const SESSION_UPDATE_AGE_SECONDS = 24 * 60 * 60;
/** Spec FR-008a. */
export const MIN_PASSWORD_LENGTH = 12;
/** Bound by bcrypt-style DoS concerns; no complexity rules (FR-008a). */
export const MAX_PASSWORD_LENGTH = 256;
/** Spec Assumptions: password reset links expire after 1 hour. */
export const RESET_PASSWORD_EXPIRES_IN_SECONDS = 60 * 60;

export const userAdditionalFields = {
  position: { type: "string", required: false, input: false },
  mustChangePassword: { type: "boolean", required: false, defaultValue: false, input: false },
  lastWorkspaceId: { type: "string", required: false, input: false },
  // Feature 002 (data-model.md `user.theme`, `user.accent`). `input: false`, so better-auth's own
  // update-user can't change them; only the owner's `PATCH /me` can (spec FR-023).
  theme: { type: "string", required: false, defaultValue: DEFAULT_THEME, input: false },
  accent: { type: "string", required: false, defaultValue: DEFAULT_ACCENT, input: false },
  // Feature 007 (data-model.md `user.digestFrequency`, `user.timeZone`): read with the session,
  // changed only through `PUT /me/digest` and unsubscribe links.
  digestFrequency: {
    type: "string",
    required: false,
    defaultValue: DEFAULT_DIGEST_FREQUENCY,
    input: false,
  },
  timeZone: { type: "string", required: false, input: false },
  // Feature 011 research R3: a plugin's own member. Set only by installing a plugin.
  robot: { type: "number", required: false, defaultValue: 0, input: false },
} as const;

export function organizationPlugin() {
  return organization({
    ac: workspaceAc,
    roles: workspaceRoles,
    creatorRole: "admin",
    allowUserToCreateOrganization: false,
    disableOrganizationDeletion: true,
    invitationExpiresIn: INVITATION_EXPIRES_IN_SECONDS,
    cancelPendingInvitationsOnReInvite: true,
    schema: {
      organization: {
        additionalFields: {
          archivedAt: { type: "number", required: false, input: false },
          archivedBy: { type: "string", required: false, input: false },
          autoJoinEnabled: { type: "boolean", required: false, defaultValue: false, input: false },
          autoJoinRole: { type: "string", required: false, defaultValue: "member", input: false },
        },
      },
    },
  });
}

export function adminPlugin() {
  return admin({
    ac: deploymentAc,
    roles: deploymentRoles,
    defaultRole: "user",
    adminRoles: [DEPLOYMENT_ADMIN_ROLE],
  });
}

/** better-auth's routes; with an origin it is the issuer of AI clients' tokens (feature 013 R6). */
export const AUTH_BASE_PATH = "/api/auth";
/** Feature 013 research R1: the one scope an AI client asks for, plus refresh tokens. */
export const MCP_SCOPE = "ppm";
export const MCP_SCOPES = [MCP_SCOPE, "offline_access"] as const;
/** Research R1: access tokens last an hour. */
export const MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS = 60 * 60;
/** Spec Clarifications: a client unused for 30 days signs in again (refresh rotates on use). */
export const MCP_REFRESH_TOKEN_EXPIRES_IN_SECONDS = 30 * 24 * 60 * 60;
/** The web app's pages the provider sends people to (research R1, R10). */
export const OAUTH_LOGIN_PAGE = "/sign-in";
export const OAUTH_CONSENT_PAGE = "/oauth/consent";

/**
 * Signs the access tokens AI clients get; its `/token` endpoint stays off the whitelist. The
 * issuer is `{origin}/api/auth` for the origin a client reached (feature 013 research R6, R11):
 * the OAuth provider takes it from here, so better-auth's base URL can stay unset and keep
 * trusting only each request's own origin.
 */
export function jwtPlugin(issuer?: string) {
  return jwt({ disableSettingJwtHeader: true, ...(issuer ? { jwt: { issuer } } : {}) });
}

/**
 * Feature 013 research R1: the OAuth 2.1 authorization server MCP clients sign in through.
 * Clients register themselves (no session), always with PKCE, and get only authorization codes
 * and refresh tokens. Any enabled resource may be requested: the only one is the MCP address
 * (research R6), registered per origin.
 */
export function oauthProviderPlugin() {
  return oauthProvider({
    scopes: [...MCP_SCOPES],
    loginPage: OAUTH_LOGIN_PAGE,
    consentPage: OAUTH_CONSENT_PAGE,
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    clientRegistrationDefaultScopes: [...MCP_SCOPES],
    clientRegistrationAllowedScopes: [...MCP_SCOPES],
    clientRegistrationRequirePKCE: true,
    // Native clients that don't say so (Claude Code's loopback callback on any port, Cursor's
    // custom scheme) register as native; web clients keep the https-only rules.
    clientRegistrationDefaultApplicationType: "infer",
    grantTypes: ["authorization_code", "refresh_token"],
    accessTokenExpiresIn: MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS,
    refreshTokenExpiresIn: MCP_REFRESH_TOKEN_EXPIRES_IN_SECONDS,
    enforcePerClientResources: false,
  });
}

/** Options that determine the database schema. */
export const schemaOptions = {
  user: { additionalFields: userAdditionalFields },
  // The coarse per-IP flood guard is the Workers Rate Limiting binding (http/rate-limit.ts):
  // better-auth's database-backed limiter cost 2 D1 queries on every /api/auth request.
  rateLimit: { enabled: false },
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: MIN_PASSWORD_LENGTH,
    maxPasswordLength: MAX_PASSWORD_LENGTH,
  },
} satisfies Partial<BetterAuthOptions>;
