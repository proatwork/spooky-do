/**
 * Accepting an invitation with Google or Microsoft (spec FR-019a, research R6). Our route starts
 * the provider sign-in with the invitation ID in AsyncLocalStorage; a `hooks.before` on
 * `/sign-in/social` copies it into better-auth's signed, single-use OAuth state, which the client
 * can't forge. On the callback, the gate reads it back to approve account creation, and a
 * `hooks.after` adds the membership for whoever signed in.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { APIError, addOAuthServerContext, getOAuthState } from "better-auth/api";
import { errorMessage } from "../i18n";
import { clock } from "../ports/clock";
import {
  completeAcceptance,
  getInvitation,
  releaseAcceptGuard,
  takeAcceptGuard,
} from "../repositories/invitations";
import { isMember } from "../repositories/members";
import { loadAcceptable, withAcceptGuard } from "./accept-invitation";
import type { ApprovalResolver } from "./gate";

const SOCIAL_SIGN_IN_PATH = "/sign-in/social";
const CALLBACK_PATH_PREFIX = "/callback/";
const pending = new AsyncLocalStorage<string>();

export function withSocialInvitation<T>(invitationId: string, fn: () => Promise<T>): Promise<T> {
  return pending.run(invitationId, fn);
}

export async function invitationFromOAuthState(): Promise<string | undefined> {
  const state = (await getOAuthState()) as { serverContext?: Record<string, unknown> } | null;
  const id = state?.serverContext?.invitationId;
  return typeof id === "string" ? id : undefined;
}

export async function socialInvitationBefore(ctx: {
  path?: string;
  body?: { idToken?: unknown };
}): Promise<void> {
  if (ctx.path !== SOCIAL_SIGN_IN_PATH) return;
  // ID-token sign-in isn't a flow this app offers, and it would bypass the callback's auto-join step.
  if (ctx.body?.idToken !== undefined) {
    throw new APIError("BAD_REQUEST", {
      code: "VALIDATION_FAILED",
      message: errorMessage("VALIDATION_FAILED"),
    });
  }
  const invitationId = pending.getStore();
  if (invitationId) await addOAuthServerContext({ invitationId });
}

/** Gate resolver: a provider sign-in carrying a still-acceptable invitation may create an account. */
/**
 * Invitations whose `accepting` guard was taken by the gate for a new account in this isolate,
 * keyed by invitation ID → the new account's email. The after-hook finishes them.
 */
const heldForNewAccount = new Map<string, string>();

/**
 * Gate resolver: a provider sign-in carrying a still-acceptable invitation may create an account.
 * It takes the `accepting` guard *before* the account exists, so when a forwarded link is used by
 * two new people at once, the second is refused instead of getting an account with no workspace.
 */
export function invitationResolver(d1: D1Database): ApprovalResolver {
  return async (user) => {
    const invitationId = await invitationFromOAuthState();
    if (!invitationId) return undefined;
    try {
      await loadAcceptable(d1, invitationId);
    } catch {
      return undefined;
    }
    if (!(await takeAcceptGuard(d1, invitationId, clock().now()))) return undefined;
    heldForNewAccount.set(invitationId, user.email.toLowerCase());
    return { kind: "invitation", invitationId };
  };
}

interface AfterContext {
  path?: string;
  context: { newSession?: { user: { id: string; name: string; email: string } } | null };
}

/** After a provider callback signed someone in, add the invited workspace to their account. */
export async function socialInvitationAfter(d1: D1Database, ctx: AfterContext): Promise<void> {
  if (!ctx.path?.startsWith(CALLBACK_PATH_PREFIX)) return;
  const user = ctx.context.newSession?.user;
  if (!user) return;
  const invitationId = await invitationFromOAuthState();
  if (!invitationId) return;
  const heldEmail = heldForNewAccount.get(invitationId);
  if (heldEmail !== undefined && heldEmail === user.email.toLowerCase()) {
    // The gate already holds the guard for this new account: finish without taking it again.
    heldForNewAccount.delete(invitationId);
    try {
      const inv = await getInvitation(d1, invitationId, clock().now());
      if (!inv) return;
      await completeAcceptance(
        d1,
        inv,
        { id: user.id, name: user.name, email: user.email },
        { verifyEmail: false },
      );
    } catch (error) {
      await releaseAcceptGuard(d1, invitationId);
      console.error("social invitation acceptance failed", String(error));
    }
    return;
  }
  try {
    const inv = await loadAcceptable(d1, invitationId);
    if (await isMember(d1, inv.workspaceId, user.id)) return;
    await withAcceptGuard(d1, inv, () =>
      completeAcceptance(
        d1,
        inv,
        { id: user.id, name: user.name, email: user.email },
        { verifyEmail: false },
      ),
    );
  } catch (error) {
    console.error("social invitation acceptance failed", String(error));
  }
}
