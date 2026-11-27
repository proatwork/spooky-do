/** The setup screen (spec User Story 1): the only page of an unclaimed deployment. */
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { setupStatusQuery } from "../../lib/session";
import { AuthLayout, AuthTitle } from "../shell/AuthLayout";
import { ErrorState, Skeleton } from "../ui/states";
import { ClaimForm } from "./ClaimForm";
import { NoCodeNotice } from "./NoCodeNotice";

export function SetupScreen() {
  const { t } = useTranslation();
  const { data, isError } = useQuery(setupStatusQuery);

  // "claimed" renders nothing: ClaimForm refetches the status right before it navigates away
  // (to /onboarding or /sign-in), so redirecting here would race it. Fresh loads of /setup on a
  // claimed deployment are redirected by the route guard.
  if (data?.state === "claimed") return null;

  return (
    <AuthLayout wide>
      <AuthTitle intro={data?.state === "unclaimed" ? t("setup.intro") : undefined}>
        {t("setup.title")}
      </AuthTitle>
      {isError ? <ErrorState message={t("setup.unexpectedError")} /> : null}
      {!data && !isError ? <Skeleton rows={3} /> : null}
      {data?.state === "no_code" ? <NoCodeNotice /> : null}
      {data?.state === "unclaimed" ? <ClaimForm /> : null}
    </AuthLayout>
  );
}
