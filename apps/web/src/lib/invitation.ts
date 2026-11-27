/** The public invitation lookup and acceptance (contracts/http-api.md "Invitations"). */
import { queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";

export type PublicInvitation = InferResponseType<
  (typeof api.api.invitations)[":id"]["public"]["$get"],
  200
>;

export const publicInvitationQuery = (id: string) =>
  queryOptions({
    queryKey: ["invitation", id],
    queryFn: () =>
      unwrap<PublicInvitation>(api.api.invitations[":id"].public.$get({ param: { id } })),
  });

/** Sends `{ name, password }` for a new account, or nothing when signed in. */
export function acceptInvitation(
  id: string,
  account?: { name: string; password: string },
): Promise<{ workspaceId: string }> {
  return unwrap(api.api.invitations[":id"].accept.$post({ param: { id }, json: account ?? {} }));
}

/** Where an existing account signs in, then comes back to accept (User Story 3 scenario 4). */
export function invitationPath(id: string): string {
  return `/invitation/${encodeURIComponent(id)}`;
}

/** Codes after which the page reloads the invitation to show why it can't be accepted. */
export const CLOSED_INVITATION_CODES = new Set(["INVITATION_EXPIRED", "INVITATION_REVOKED"]);
export const ACCOUNT_EXISTS_CODE = "ACCOUNT_EXISTS_SIGN_IN";
