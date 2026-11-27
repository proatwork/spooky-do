/** The setup screen (spec User Story 1): the only page of an unclaimed deployment. */
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { setupStatusQuery } from "../../lib/session";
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
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="text-xl font-semibold">{t("setup.title")}</h1>
      {isError ? <p role="alert">{t("setup.unexpectedError")}</p> : null}
      {!data && !isError ? <p className="text-muted">{t("common.loading")}</p> : null}
      {data?.state === "no_code" ? <NoCodeNotice /> : null}
      {data?.state === "unclaimed" ? (
        <>
          <p>{t("setup.intro")}</p>
          <ClaimForm />
        </>
      ) : null}
    </main>
  );
}
