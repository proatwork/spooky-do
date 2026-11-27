/**
 * Company domains (spec FR-020–FR-021a). An email is "on a company domain" only when it is
 * verified (verified-email.ts) and its domain (after the last `@`) is one of the deployment's
 * company domains. An unverified email never counts, because anyone can set a provider email to a
 * company address.
 */
import { emailDomain } from "@ppm/shared";
import { APIError } from "better-auth/api";
import { errorMessage } from "../i18n";
import type { DomainSettings } from "../repositories/settings";

export function isCompanyEmail(
  email: string,
  verified: boolean,
  domains: readonly string[],
): boolean {
  return verified && domains.includes(emailDomain(email));
}

/** "Require company email domains" refuses this account (FR-021a). */
export function blockedByEnforcement(
  settings: DomainSettings,
  email: string,
  verified: boolean,
): boolean {
  return (
    settings.requireCompanyDomains && !isCompanyEmail(email, verified, settings.companyDomains)
  );
}

export function domainList(settings: DomainSettings): string {
  return settings.companyDomains.map((d) => `@${d}`).join(", ");
}

export function domainNotAllowedError(settings: DomainSettings): APIError {
  const details = { domains: domainList(settings) };
  return new APIError("UNPROCESSABLE_ENTITY", {
    code: "DOMAIN_NOT_ALLOWED",
    message: errorMessage("DOMAIN_NOT_ALLOWED", details),
    details,
  });
}
