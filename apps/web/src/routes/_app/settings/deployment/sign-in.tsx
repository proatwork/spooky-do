import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ProviderCard } from "../../../../components/admin/ProviderCard";
import { useProviderTest } from "../../../../components/admin/useProviderTest";
import { ErrorText } from "../../../../components/ui/field";
import { PageHeader } from "../../../../components/ui/page-header";
import { ErrorState, Skeleton } from "../../../../components/ui/states";
import { adminProvidersQuery } from "../../../../lib/providers";

/** /settings/deployment/sign-in: Google and Microsoft sign-in settings (spec User Story 4, FR-017, FR-018). */
export const Route = createFileRoute("/_app/settings/deployment/sign-in")({
  component: AdminSignInPage,
});

function AdminSignInPage() {
  const { t } = useTranslation();
  const { data: providers, isError, refetch, isFetching } = useQuery(adminProvidersQuery);
  const test = useProviderTest();

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t("providers.title")} description={t("providers.intro")} />
      {test.error ? <ErrorText>{test.error}</ErrorText> : null}
      {isError && !providers ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => refetch()}
          retrying={isFetching}
        />
      ) : !providers ? (
        <Skeleton rows={2} />
      ) : (
        <div className="flex flex-col">
          {providers.map((settings) => (
            <ProviderCard
              key={settings.provider}
              settings={settings}
              testing={test.testing === settings.provider}
              testResult={test.results[settings.provider] ?? null}
              onTest={() => test.start(settings.provider)}
              onCredentialsSaved={() => test.forget(settings.provider)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
