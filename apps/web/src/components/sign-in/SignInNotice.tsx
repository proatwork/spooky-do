/**
 * The notice above the sign-in form (spec Communication): the "just set up" redirect from
 * User Story 1, and the `?error=` codes the provider callback redirects with
 * (contracts/http-api.md `GET /auth/callback/{provider}`).
 */
import { useTranslation } from "react-i18next";
import { useProviderLabel } from "../../lib/providers";

export const JUST_CLAIMED_NOTICE = "just-claimed";
/** After a reset from an emailed link (spec User Story 7). */
export const PASSWORD_RESET_NOTICE = "password-reset";

export interface SignInSearch {
  next?: string;
  notice?: string;
  error?: string;
  /** For DOMAIN_NOT_ALLOWED: the company domains, as the server lists them. */
  domains?: string;
  /** For EMAIL_NOT_VERIFIED_FOR_LINK: the provider, e.g. "Google" or "microsoft". */
  provider?: string;
}

/** "@acme.com, @acme.io": what the server sends in `domains`. Anything else isn't shown. */
const DOMAIN_LIST = /^@[a-z0-9.-]+\.[a-z0-9-]+(, @[a-z0-9.-]+\.[a-z0-9-]+){0,19}$/i;

export function useSignInNotice(search: SignInSearch): string | null {
  const { t } = useTranslation();
  // The callback names the provider for display ("Google"); match it case-insensitively.
  const providerName = useProviderLabel()(search.provider?.toLowerCase());
  switch (search.error) {
    case "ACCOUNT_DEACTIVATED":
      return t("signIn.deactivated");
    case "DOMAIN_NOT_ALLOWED":
      // The list comes from the URL, so only show it when it really is a list of domains.
      return search.domains && DOMAIN_LIST.test(search.domains)
        ? t("signIn.domainBlocked", { domains: search.domains })
        : t("signIn.domainBlockedGeneric");
    case "EMAIL_NOT_VERIFIED_FOR_LINK":
      return providerName
        ? t("signIn.notVerified", { provider: providerName })
        : t("signIn.notVerifiedGeneric");
    case "NO_ACCESS":
      return t("signIn.noAccess");
    default:
      if (search.notice === JUST_CLAIMED_NOTICE) return t("signIn.justClaimed");
      return search.notice === PASSWORD_RESET_NOTICE ? t("reset.done") : null;
  }
}

export function SignInNotice({ search }: { search: SignInSearch }) {
  const notice = useSignInNotice(search);
  if (!notice) return null;
  return (
    <p
      role="status"
      className="rounded-md border border-line bg-notice px-3 py-2 text-sm break-words text-ink"
    >
      {notice}
    </p>
  );
}
