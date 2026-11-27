import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { OrDivider, ProviderButtons } from "../components/sign-in/ProviderButtons";
import { DEFAULT_AFTER_SIGN_IN, SignInForm } from "../components/sign-in/SignInForm";
import { SignInNotice, type SignInSearch } from "../components/sign-in/SignInNotice";
import { safeNext } from "../lib/guards";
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
  beforeLoad: ({ context, search }) => {
    // Already signed in: go where sign-in would have gone.
    if (context.session) {
      throw redirect({ href: safeNext(search.next) ?? DEFAULT_AFTER_SIGN_IN });
    }
  },
  component: SignInPage,
});

function SignInPage() {
  const { t } = useTranslation();
  const search = Route.useSearch();
  // Without the list the page still works: email and password need nothing from it.
  const { data: providers = [] } = useQuery(setupProvidersQuery);
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 p-6">
      <h1 className="text-xl font-semibold">{t("signIn.title")}</h1>
      <SignInNotice search={search} />
      {providers.length > 0 ? (
        <>
          <ProviderButtons
            providers={providers}
            onSelect={(provider) => signInWithProvider(provider, safeNext(search.next))}
          />
          <OrDivider />
        </>
      ) : null}
      <SignInForm next={search.next} />
      <Link to="/reset-password" className="self-start text-sm text-accent underline">
        {t("signIn.forgotPassword")}
      </Link>
    </main>
  );
}
