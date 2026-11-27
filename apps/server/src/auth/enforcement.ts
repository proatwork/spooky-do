/**
 * "Require company email domains" (spec FR-021a) and company-domain auto-join (FR-020, FR-021),
 * wired into better-auth's database hooks.
 */
import { addAutoJoinMemberships } from "../repositories/members";
import { getDomainSettings } from "../repositories/settings";
import { getEmailVerification } from "../repositories/users";
import { autoJoinWorkspaces } from "../repositories/workspaces";
import { blockedByEnforcement, domainNotAllowedError, isCompanyEmail } from "./domains";
import type { ApprovalResolver } from "./gate";
import { invitationFromOAuthState } from "./social-invitation";

const CALLBACK_PATH_PREFIX = "/callback/";

type NewUser = { email: string; emailVerified?: boolean } & Record<string, unknown>;

/** First in the gate's resolver chain: while enforcement is on, outside accounts are never created. */
export function enforcementGuard(d1: D1Database): ApprovalResolver {
  return async (user: NewUser) => {
    const settings = await getDomainSettings(d1);
    if (blockedByEnforcement(settings, user.email, Boolean(user.emailVerified)))
      throw domainNotAllowedError(settings);
    return undefined;
  };
}

/** Gate resolver: a verified company-domain provider sign-in may create an account to auto-join. */
export function autoJoinResolver(d1: D1Database): ApprovalResolver {
  return async (user: NewUser) => {
    if (await invitationFromOAuthState()) return undefined;
    const settings = await getDomainSettings(d1);
    if (!isCompanyEmail(user.email, Boolean(user.emailVerified), settings.companyDomains))
      return undefined;
    const workspaces = await autoJoinWorkspaces(d1);
    if (workspaces.length === 0) return undefined;
    return { kind: "auto_join", workspaceIds: workspaces.map((w) => w.id) };
  };
}

/** `databaseHooks.user.create.after`: an auto-joined person joins every auto-join workspace. */
export async function autoJoinAfterCreate(
  d1: D1Database,
  user: { id: string; name: string; email: string; emailVerified?: boolean },
  ctx: { path?: string } | null,
): Promise<void> {
  if (!ctx?.path?.startsWith(CALLBACK_PATH_PREFIX)) return;
  if (await invitationFromOAuthState()) return;
  const settings = await getDomainSettings(d1);
  if (!isCompanyEmail(user.email, Boolean(user.emailVerified), settings.companyDomains)) return;
  await addAutoJoinMemberships(d1, user, await autoJoinWorkspaces(d1));
}

/** `databaseHooks.session.create.before`: outside accounts can't sign in while enforcement is on. */
export async function enforceOnSessionCreate(
  d1: D1Database,
  session: { userId: string },
): Promise<void> {
  const settings = await getDomainSettings(d1);
  if (!settings.requireCompanyDomains) return;
  const user = await getEmailVerification(d1, session.userId);
  if (user && blockedByEnforcement(settings, user.email, user.verified))
    throw domainNotAllowedError(settings);
}
