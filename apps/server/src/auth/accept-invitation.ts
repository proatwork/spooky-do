/**
 * Accepting an invitation (spec User Story 3, FR-011, FR-012, research R6). The `accepting` guard
 * makes acceptance happen once; the steps are ordered so a failure leaves a retryable `pending`
 * invitation.
 */
import type { Principal } from "../http/context";
import { AppError } from "../http/errors";
import { clock } from "../ports/clock";
import {
  completeAcceptance,
  getInvitation,
  type InvitationRow,
  releaseAcceptGuard,
  takeAcceptGuard,
} from "../repositories/invitations";
import { isMember } from "../repositories/members";
import { findUserByEmail } from "../repositories/users";
import { withCreationApproval } from "./gate";
import type { Auth } from "./instance";

/** Loads an invitation that can still be accepted, or throws the matching error. */
export async function loadAcceptable(d1: D1Database, id: string): Promise<InvitationRow> {
  const inv = await getInvitation(d1, id, clock().now());
  if (!inv || inv.status === "accepted") throw new AppError("NOT_FOUND");
  if (inv.status === "revoked") throw new AppError("INVITATION_REVOKED");
  if (inv.status === "expired") throw new AppError("INVITATION_EXPIRED");
  if (inv.workspaceArchived) throw new AppError("WORKSPACE_ARCHIVED");
  return inv;
}

/** Runs `fn` while holding the invitation's `accepting` guard; releases it if `fn` fails. */
export async function withAcceptGuard<T>(
  d1: D1Database,
  inv: InvitationRow,
  fn: () => Promise<T>,
): Promise<T> {
  if (!(await takeAcceptGuard(d1, inv.id, clock().now()))) throw new AppError("NOT_FOUND");
  try {
    return await fn();
  } catch (error) {
    await releaseAcceptGuard(d1, inv.id);
    throw error;
  }
}

/** A signed-in person accepts: the workspace is added to their account (FR-012). */
export async function acceptAsSignedIn(
  d1: D1Database,
  inv: InvitationRow,
  principal: Principal,
): Promise<void> {
  if (await isMember(d1, inv.workspaceId, principal.userId)) throw new AppError("ALREADY_MEMBER");
  const user = { id: principal.userId, name: principal.name, email: principal.email };
  await withAcceptGuard(d1, inv, () => completeAcceptance(d1, inv, user, { verifyEmail: false }));
}

/**
 * A new person registers from the invitation with a password. The account takes the invited
 * email, which counts as verified because an admin chose it (spec FR-021a).
 */
export async function acceptAsNewAccount(
  d1: D1Database,
  auth: Auth,
  inv: InvitationRow,
  body: { name: string; password: string },
): Promise<{ userId: string }> {
  if (await findUserByEmail(d1, inv.email)) throw new AppError("ACCOUNT_EXISTS_SIGN_IN");
  return withAcceptGuard(d1, inv, async () => {
    const created = await withCreationApproval({ kind: "invitation", invitationId: inv.id }, () =>
      auth.api.createUser({
        body: { email: inv.email, name: body.name, password: body.password, role: "user" },
      }),
    );
    const user = { id: created.user.id, name: body.name, email: inv.email };
    await completeAcceptance(d1, inv, user, { verifyEmail: true });
    return { userId: user.id };
  });
}
