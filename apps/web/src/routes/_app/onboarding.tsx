import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { OnboardingSteps } from "../../components/onboarding/OnboardingSteps";
import { AuthLayout } from "../../components/shell/AuthLayout";
import { ErrorState, Skeleton } from "../../components/ui/states";
import { ApiError } from "../../lib/api";
import { firstOpenStep, onboardingQuery } from "../../lib/onboarding";

const FORBIDDEN = 403;

/** /onboarding: the first admin's guided start (FR-003a). */
export const Route = createFileRoute("/_app/onboarding")({
  component: OnboardingPage,
});

function OnboardingPage() {
  const { t } = useTranslation();
  const { data, error } = useQuery(onboardingQuery);

  // Only deployment admins get onboarding; anyone else goes straight in.
  if (error instanceof ApiError && error.status === FORBIDDEN) return <Navigate to="/" />;
  return (
    <AuthLayout wide>
      {error ? (
        <ErrorState message={t("onboarding.unexpectedError")} />
      ) : !data ? (
        <Skeleton rows={3} />
      ) : (
        <OnboardingSteps initialStep={firstOpenStep(data.steps)} />
      )}
    </AuthLayout>
  );
}
