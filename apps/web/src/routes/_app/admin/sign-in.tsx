import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ProviderCard } from "../../../components/admin/ProviderCard";
import { useProviderTest } from "../../../components/admin/useProviderTest";
import { adminProvidersQuery } from "../../../lib/providers";

/** /admin/sign-in: Google and Microsoft sign-in settings (spec User Story 4, FR-017, FR-018). */
export const Route = createFileRoute("/_app/admin/sign-in")({
  component: AdminSignInPage,
});

function AdminSignInPage() {
  const { t } = useTranslation();
  const { data: providers, isError } = useQuery(adminProvidersQuery);
  const test = useProviderTest();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">{t("providers.title")}</h1>
        <p className="text-sm text-muted">{t("providers.intro")}</p>
      </div>
      {isError ? <p role="alert">{t("common.unexpectedError")}</p> : null}
      {test.error ? (
        <p role="alert" className="text-sm text-danger">
          {test.error}
        </p>
      ) : null}
      {providers ? (
        providers.map((settings) => (
          <ProviderCard
            key={settings.provider}
            settings={settings}
            testing={test.testing === settings.provider}
            testResult={test.results[settings.provider] ?? null}
            onTest={() => test.start(settings.provider)}
            onCredentialsSaved={() => test.forget(settings.provider)}
          />
        ))
      ) : isError ? null : (
        <p className="text-sm text-muted">{t("common.loading")}</p>
      )}
    </div>
  );
}
