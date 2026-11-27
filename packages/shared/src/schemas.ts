/**
 * Domain rules shared by the API and the web app. data-model.md is the canonical source for
 * every constraint referenced here.
 */
import { z } from "zod";

/** FR-008a: at least 12 characters, no complexity rules. */
export const MIN_PASSWORD_LENGTH = 12;
/** An upper bound so a huge body can't be hashed. Not a complexity rule. */
export const MAX_PASSWORD_LENGTH = 256;
/** data-model.md `user.name`. */
export const MAX_NAME_LENGTH = 100;
/** data-model.md `user.position`. */
export const MAX_POSITION_LENGTH = 100;
/** data-model.md `organization.name`. */
export const MAX_WORKSPACE_NAME_LENGTH = 80;
/** data-model.md `deployment_settings.company_domains`. */
export const MAX_COMPANY_DOMAINS = 20;

/**
 * Email normalization (research R18): trimmed and lowercased; dots and `+tags` are kept.
 * The domain is the part after the last `@`.
 */
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

export function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1).toLowerCase();
}

export const passwordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, { error: "PASSWORD_TOO_SHORT" })
  .max(MAX_PASSWORD_LENGTH);

export const nameSchema = z.string().trim().min(1).max(MAX_NAME_LENGTH);

export const positionSchema = z.string().trim().max(MAX_POSITION_LENGTH);

export const workspaceNameSchema = z.string().trim().min(1).max(MAX_WORKSPACE_NAME_LENGTH);

export const WORKSPACE_ROLES = ["admin", "member", "viewer"] as const;
export const workspaceRoleSchema = z.enum(WORKSPACE_ROLES);
export type WorkspaceRole = z.infer<typeof workspaceRoleSchema>;

/** data-model.md `organization.auto_join_role`: auto-join never grants admin. */
export const autoJoinRoleSchema = z.enum(["member", "viewer"]);

/**
 * A company domain (research R18): a leading `@` is dropped, `new URL()` normalizes it
 * (including internationalized names to punycode), then zod's domain regex checks the labels.
 * Known limitation: punycode top-level domains such as `xn--p1ai` are rejected.
 */
export const companyDomainSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const raw = value.replace(/^@/, "");
    // Only a bare host name: no scheme, path, port, query, userinfo or whitespace.
    if (/[\s/:?#@\\]/.test(raw)) {
      ctx.addIssue({ code: "custom", message: "INVALID_DOMAIN" });
      return z.NEVER;
    }
    try {
      return new URL(`http://${raw}`).hostname;
    } catch {
      ctx.addIssue({ code: "custom", message: "INVALID_DOMAIN" });
      return z.NEVER;
    }
  })
  .pipe(z.string().regex(z.regexes.domain, { error: "INVALID_DOMAIN" }));

export const companyDomainsSchema = z
  .array(companyDomainSchema)
  .max(MAX_COMPANY_DOMAINS)
  .transform((domains) => [...new Set(domains)]);
