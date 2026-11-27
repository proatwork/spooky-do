import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { RequestResetForm } from "../../components/reset-password/RequestResetForm";
import { AuthLayout, AuthTitle } from "../../components/shell/AuthLayout";

export interface ResetSearch {
  /** better-auth's redirect from a valid emailed link. */
  token?: string;
  /** better-auth's redirect from an expired or used link: `INVALID_TOKEN`. */
  error?: string;
}

/** Keeps only the known string parameters, so a hand-edited URL can't break the page. */
export function parseResetSearch(search: Record<string, unknown>): ResetSearch {
  const out: ResetSearch = {};
  if (typeof search.token === "string" && search.token) out.token = search.token;
  if (typeof search.error === "string" && search.error) out.error = search.error;
  return out;
}

/** /reset-password: request a reset link, or land here from one (spec User Story 7). */
export const Route = createFileRoute("/reset-password/")({
  validateSearch: parseResetSearch,
  beforeLoad: ({ search }) => {
    // The emailed link arrives as ?token=…; the form lives at /reset-password/{token}.
    if (search.token) {
      throw redirect({
        to: "/reset-password/$token",
        params: { token: search.token },
        replace: true,
      });
    }
  },
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { t } = useTranslation();
  const search = Route.useSearch();
  return (
    <AuthLayout>
      <AuthTitle>{t("reset.title")}</AuthTitle>
      {search.error ? (
        <p
          role="alert"
          className="rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink"
        >
          {t("reset.invalidLink")}
        </p>
      ) : null}
      <RequestResetForm />
      <Link to="/sign-in" className="text-sm text-accent underline">
        {t("reset.backToSignIn")}
      </Link>
    </AuthLayout>
  );
}
