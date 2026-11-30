/**
 * The schema-shaping part of the better-auth configuration, shared by the runtime instance
 * (`instance.ts`) and the Node-safe CLI config (`auth.cli.config.ts`) that generates the
 * migration SQL (research R16). It must not import `cloudflare:workers` or repositories.
 */

import { DEFAULT_ACCENT, DEFAULT_DIGEST_FREQUENCY, DEFAULT_THEME } from "@ppm/shared";
import type { BetterAuthOptions } from "better-auth";
import { admin, organization } from "better-auth/plugins";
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
