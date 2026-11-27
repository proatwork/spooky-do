/** Company domains and enforcement (spec User Story 5, contracts/http-api.md, FR-020, FR-021a). */
import { companyDomainSchema, MAX_COMPANY_DOMAINS } from "@ppm/shared";
import { queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";

export type DomainSettings = InferResponseType<typeof api.api.admin.settings.domains.$get, 200>;
export type EnforcementPreview = InferResponseType<
  typeof api.api.admin.settings.domains.preview.$post,
  200
>;

export const domainSettingsQuery = queryOptions({
  queryKey: ["admin", "domains"],
  queryFn: () => unwrap<DomainSettings>(api.api.admin.settings.domains.$get()),
});

export function previewEnforcement(settings: DomainSettings) {
  return unwrap<EnforcementPreview>(
    api.api.admin.settings.domains.preview.$post({ json: settings }),
  );
}

export function saveDomainSettings(settings: DomainSettings) {
  return unwrap(api.api.admin.settings.domains.$put({ json: { ...settings, confirm: true } }));
}

/** "acme.com" → "@acme.com", the way people write company domains. */
export function displayDomain(domain: string): string {
  return `@${domain}`;
}

export function displayDomains(domains: readonly string[]): string {
  return domains.map(displayDomain).join(", ");
}

export type ParsedDomains =
  | { ok: true; domains: string[] }
  | { ok: false; problem: "invalid"; value: string }
  | { ok: false; problem: "tooMany" };

/** One domain per line (or comma-separated), "@" optional; duplicates collapse. */
export function parseDomainList(text: string): ParsedDomains {
  const values = text
    .split(/[\n,]/)
    .map((v) => v.trim())
    .filter(Boolean);
  const domains: string[] = [];
  for (const value of values) {
    const parsed = companyDomainSchema.safeParse(value);
    if (!parsed.success) return { ok: false, problem: "invalid", value };
    if (!domains.includes(parsed.data)) domains.push(parsed.data);
  }
  if (domains.length > MAX_COMPANY_DOMAINS) return { ok: false, problem: "tooMany" };
  return { ok: true, domains };
}

/**
 * Whether saving needs the preview first: turning enforcement on, or changing the domains while
 * it's on. Either one blocks outside accounts and ends their sessions at once.
 */
export function needsPreview(before: DomainSettings, next: DomainSettings): boolean {
  if (!next.requireCompanyDomains) return false;
  if (!before.requireCompanyDomains) return true;
  return before.companyDomains.join("\n") !== next.companyDomains.join("\n");
}
