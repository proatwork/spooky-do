/**
 * After an admin password reset, a person must set a new password before doing anything else
 * (spec User Story 7, data-model.md `user.must_change_password`). Only these stay open; better-auth's
 * `get-session` and `sign-out` aren't behind `requireSession`, so they stay open too.
 */
import { AppError } from "./errors";

const ALLOWED: ReadonlyArray<readonly [method: string, path: string]> = [
  ["POST", "/api/me/password"],
  ["GET", "/api/me"],
];

export function assertPasswordChangeNotRequired(
  mustChangePassword: boolean,
  method: string,
  path: string,
): void {
  if (!mustChangePassword) return;
  if (ALLOWED.some(([m, p]) => m === method && p === path)) return;
  throw new AppError("MUST_CHANGE_PASSWORD");
}
