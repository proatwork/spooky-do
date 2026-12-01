import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect, useRouterState } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AuthLayout, AuthTitle } from "../components/shell/AuthLayout";
import { OrDivider, ProviderButtons } from "../components/sign-in/ProviderButtons";
import { DEFAULT_AFTER_SIGN_IN, SignInForm } from "../components/sign-in/SignInForm";
import { SignInNotice, type SignInSearch } from "../components/sign-in/SignInNotice";
import { rawSearch, safeNext } from "../lib/guards";
import { signedOAuthQuery } from "../lib/oauth";
import { setupProvidersQuery, signInWithProvider } from "../lib/providers";

const SEARCH_KEYS = ["next", "notice", "error", "domains", "provider"] as const;

/** Keeps only the known string parameters, so a hand-edited URL can't break the page. */
export function parseSignInSearch(search: Record<string, unknown>): SignInSearch {
  const out: SignInSearch = {};
  for (const key of SEARCH_KEYS) {
    const value = search[key];
    if (typeof value === "string" && value) out[key] = value;
  }
  return out;
}

/**
 * /sign-in: email and password (spec User Story 2), plus the enabled providers (User Story 4).
 * There is no sign-up link (FR-005).
 */
export const Route = createFileRoute("/sign-in")({
  validateSearch: parseSignInSearch,
  beforeLoad: ({ context, search, location }) => {
    // Already signed in: go where sign-in would have gone. Not with the OAuth provider's signed
    // query (feature 013): it sends a signed-in person here only to sign in again
    // (`prompt=login`), so the form shows and the sign-in resumes the client's flow.
    const oauth = signedOAuthQuery(rawSearch(location.pathname, location.searchStr));
    if (context.session && !oauth) {
      throw redirect({ href: safeNext(search.next) ?? DEFAULT_AFTER_SIGN_IN });
    }
  },
  component: SignInPage,
});

function SignInPage() {
  const { t } = useTranslation();
  const search = Route.useSearch();
  // Feature 013: the provider's signed query, read raw (validateSearch keeps known keys only).
  const oauthQuery = useRouterState({
    select: (s) => signedOAuthQuery(rawSearch(s.location.pathname, s.location.searchStr)),
  });
  // Without the list the page still works: email and password need nothing from it.
  const { data: providers = [] } = useQuery(setupProvidersQuery);
  return (
    <AuthLayout>
      <AuthTitle>{t("signIn.title")}</AuthTitle>
      <SignInNotice search={search} />
      {providers.length > 0 ? (
        <>
          <ProviderButtons
            providers={providers}
            onSelect={(provider) => signInWithProvider(provider, safeNext(search.next), oauthQuery)}
          />
          <OrDivider />
        </>
      ) : null}
      <SignInForm next={search.next} oauthQuery={oauthQuery} />
      <Link to="/reset-password" className="self-start text-sm text-accent underline">
        {t("signIn.forgotPassword")}
      </Link>
    </AuthLayout>
  );
}
