import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AuthLayout, AuthTitle } from "../../components/shell/AuthLayout";
import { Button } from "../../components/ui/button";
import { ErrorText } from "../../components/ui/field";
import { ErrorState, Skeleton } from "../../components/ui/states";
import { ApiError } from "../../lib/api";
import { rawSearch } from "../../lib/guards";
import { answerConsent, consentInfoQuery } from "../../lib/oauth";

/**
 * /oauth/consent: an AI client asks to use the app as this person (feature 013 User Story 1,
 * FR-001). The OAuth provider sends people here with a signed query, which goes back to it
 * unchanged with the answer. Outside the app shell; the root guard sends signed-out people to
 * sign in first and back here after.
 */
export const Route = createFileRoute("/oauth/consent")({
  component: ConsentPage,
});

function rawQuery(searchStr: string): string {
  return searchStr.startsWith("?") ? searchStr.slice(1) : searchStr;
}

function ConsentPage() {
  const { t } = useTranslation();
  // Byte for byte: the provider checks its signature over this exact query (research R11).
  const query = useRouterState({
    select: (s) => rawQuery(rawSearch(s.location.pathname, s.location.searchStr)),
  });
  const clientId = new URLSearchParams(query).get("client_id") ?? "";
  const info = useQuery({ ...consentInfoQuery(clientId), enabled: clientId !== "" });
  const [pending, setPending] = useState<"allow" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(accept: boolean) {
    // The pressed button stays focusable while it waits (aria-disabled), so a failure leaves
    // focus where it was; a second press, on either button, is ignored.
    if (pending) return;
    setPending(accept ? "allow" : "cancel");
    setError(null);
    try {
      await answerConsent(accept, query);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("common.unexpectedError"));
      setPending(null);
    }
  }

  if (!clientId || (info.error instanceof ApiError && info.error.code === "NOT_FOUND")) {
    return (
      <AuthLayout>
        <AuthTitle>{t("oauthConsent.unknownTitle")}</AuthTitle>
        <p className="text-sm text-ink">{t("oauthConsent.unknown")}</p>
      </AuthLayout>
    );
  }

  if (info.error instanceof ApiError && info.error.code === "NO_WORKSPACE") {
    return (
      <AuthLayout>
        <AuthTitle>{t("oauthConsent.noWorkspaceTitle")}</AuthTitle>
        <p className="text-sm text-ink">{info.error.message}</p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      {info.isError || !info.data ? <AuthTitle>{t("oauthConsent.loadingTitle")}</AuthTitle> : null}
      {info.isError ? (
        <ErrorState
          message={
            info.error instanceof ApiError ? info.error.message : t("common.unexpectedError")
          }
          onRetry={() => info.refetch()}
          retrying={info.isFetching}
        />
      ) : !info.data ? (
        <Skeleton rows={3} />
      ) : (
        <>
          <AuthTitle>{t("oauthConsent.title", { client: info.data.name })}</AuthTitle>
          <p className="text-sm text-ink">
            {t("oauthConsent.returnsTo", { host: info.data.redirectHost })}
          </p>
          <p className="text-sm text-muted">{t("oauthConsent.scope")}</p>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <div className="flex gap-3">
            <Button
              onClick={() => answer(true)}
              pending={pending === "allow"}
              aria-disabled={pending !== null || undefined}
            >
              {t("oauthConsent.allow")}
            </Button>
            <Button
              variant="secondary"
              onClick={() => answer(false)}
              pending={pending === "cancel"}
              aria-disabled={pending !== null || undefined}
            >
              {t("oauthConsent.cancel")}
            </Button>
          </div>
        </>
      )}
    </AuthLayout>
  );
}
