/**
 * The account-creation gate (spec FR-005, research R6). better-auth's
 * `databaseHooks.user.create.before` refuses every user creation that doesn't carry an approval
 * from one of our own code paths: the setup claim, an invitation, or a verified company-domain
 * auto-join. Approvals live in AsyncLocalStorage for the duration of one request's work.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { APIError } from "better-auth/api";
import { errorMessage } from "../i18n";

export type CreationApproval =
  | { kind: "claim" }
  | { kind: "invitation"; invitationId: string }
  | { kind: "auto_join"; workspaceIds: string[] };

const approvals = new AsyncLocalStorage<CreationApproval>();

/** Runs `fn` with an account-creation approval. Only our routes call this. */
export function withCreationApproval<T>(
  approval: CreationApproval,
  fn: () => Promise<T>,
): Promise<T> {
  return approvals.run(approval, fn);
}

export function currentApproval(): CreationApproval | undefined {
  return approvals.getStore();
}

/**
 * Resolvers that derive an approval from the request itself, e.g. the invitation carried in
 * better-auth's signed OAuth state (User Story 4) or company-domain auto-join (User Story 5).
 * The auth instance passes them in, so each has its own D1 binding and tests can't leak them.
 */
export type ApprovalResolver = (
  user: { email: string; emailVerified?: boolean } & Record<string, unknown>,
  ctx: unknown,
) => Promise<CreationApproval | undefined>;

export function noAccessError(): APIError {
  return new APIError("FORBIDDEN", { code: "NO_ACCESS", message: errorMessage("NO_ACCESS") });
}

/** `databaseHooks.user.create.before`. */
export async function gateUserCreate(
  user: { email: string; emailVerified?: boolean } & Record<string, unknown>,
  ctx: unknown,
  resolvers: readonly ApprovalResolver[] = [],
): Promise<void> {
  if (currentApproval()) return;
  for (const resolve of resolvers) {
    if (await resolve(user, ctx)) return;
  }
  throw noAccessError();
}
