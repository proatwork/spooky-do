/**
 * When a provider email counts as verified (research R4, spec FR-019 and FR-021a):
 * - Google: when Google reports `email_verified`.
 * - Microsoft: only when the sign-in comes from the configured company tenant (`tid` claim).
 *   Microsoft emails are tenant-mutable, so any other tenant or a personal account counts as
 *   unverified.
 * - Password accounts: when created by the setup claim or an invitation (data-model.md
 *   `user.email_verified`).
 * better-auth stores the result as data-model.md `user.email_verified`, which linking, auto-join and
 * domain enforcement all read.
 */
export function isMicrosoftProfileVerified(
  profile: Record<string, unknown>,
  companyTenantId: string | null,
): boolean {
  if (!companyTenantId) return false;
  return (
    typeof profile.tid === "string" && profile.tid.toLowerCase() === companyTenantId.toLowerCase()
  );
}

export function isGoogleProfileVerified(profile: Record<string, unknown>): boolean {
  return profile.email_verified === true || profile.email_verified === "true";
}
