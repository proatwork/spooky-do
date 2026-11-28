import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AuthLayout, AuthTitle } from "../../components/shell/AuthLayout";
import { Button } from "../../components/ui/button";
import { ErrorText } from "../../components/ui/field";
import { Skeleton } from "../../components/ui/states";
import { ApiError } from "../../lib/api";
import { confirmUnsubscribe, unsubscribeCheckQuery } from "../../lib/email";

/**
 * /unsubscribe/$token: the link at the bottom of every digest (feature 007 User Story 4,
 * contracts/ui-contract.md). Nothing changes until the button is pressed: mail scanners open
 * links on their own (spec Clarifications). Outside the app shell, no sign-in.
 */
export const Route = createFileRoute("/unsubscribe/$token")({
  component: UnsubscribePage,
});

type State = "ready" | "busy" | "done" | "invalid";

function UnsubscribePage() {
  const { t } = useTranslation();
  const { token } = Route.useParams();
  const check = useQuery(unsubscribeCheckQuery(token));
  const [state, setState] = useState<State>("ready");
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setState("busy");
    setError(null);
    try {
      await confirmUnsubscribe(token);
      setState("done");
    } catch (e) {
      if (e instanceof ApiError && e.code === "NOT_FOUND") setState("invalid");
      else {
        setState("ready");
        setError(e instanceof ApiError ? e.message : t("common.unexpectedError"));
      }
    }
  }

  const invalid = state === "invalid" || check.isError || check.data?.valid === false;

  return (
    <AuthLayout>
      {state === "done" ? (
        <>
          <AuthTitle>{t("unsubscribe.doneTitle")}</AuthTitle>
          <p role="status" className="text-sm text-ink">
            {t("unsubscribe.done")}
          </p>
          <Link to="/profile" className="self-start text-sm text-accent underline">
            {t("unsubscribe.toProfile")}
          </Link>
        </>
      ) : invalid ? (
        <>
          <AuthTitle>{t("unsubscribe.invalidTitle")}</AuthTitle>
          <p className="text-sm text-ink">{t("unsubscribe.invalid")}</p>
          <Link to="/sign-in" className="self-start text-sm text-accent underline">
            {t("unsubscribe.signIn")}
          </Link>
        </>
      ) : !check.data ? (
        <Skeleton rows={2} />
      ) : (
        <>
          <AuthTitle>{t("unsubscribe.question", { appName: check.data.appName })}</AuthTitle>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button className="self-start" pending={state === "busy"} onClick={confirm}>
            {t("unsubscribe.button")}
          </Button>
        </>
      )}
    </AuthLayout>
  );
}
