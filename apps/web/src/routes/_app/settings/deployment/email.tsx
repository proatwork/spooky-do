import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DeliveryLog } from "../../../../components/admin/DeliveryLog";
import { EmailSetupForm } from "../../../../components/admin/EmailSetupForm";
import { Button } from "../../../../components/ui/button";
import { ErrorText } from "../../../../components/ui/field";
import { PageHeader } from "../../../../components/ui/page-header";
import { SettingsSection } from "../../../../components/ui/settings-section";
import { ErrorState, Skeleton } from "../../../../components/ui/states";
import { ApiError } from "../../../../lib/api";
import {
  adminEmailQuery,
  type EmailSetup,
  emailKeys,
  sendTestEmail,
  setEmailEnabled,
  useEmailProviderLabel,
} from "../../../../lib/email";
import { formatDateTime } from "../../../../lib/format";

/** /settings/deployment/email: the deployment's email setup and delivery log (feature 007 User Stories 2, 5). */
export const Route = createFileRoute("/_app/settings/deployment/email")({
  component: AdminEmailPage,
});

type Message = { text: string; error: boolean };

function Notice({ message }: { message: Message | null }) {
  if (!message) return null;
  if (message.error) return <ErrorText>{message.text}</ErrorText>;
  return (
    <p role="status" className="text-sm text-ink">
      {message.text}
    </p>
  );
}

const DELIVERY_LOG_ID = "delivery-log";

function StatusLine({ setup }: { setup: EmailSetup }) {
  const { t } = useTranslation();
  const status = !setup.configured
    ? t("adminEmail.statusNotSetUp")
    : setup.enabled
      ? t("adminEmail.statusOn")
      : t("adminEmail.statusOff");
  return (
    <div role="status" className="flex flex-col gap-1 text-sm text-ink">
      <p>
        <span className="rounded border border-line-strong px-1.5 text-xs">{status}</span>{" "}
        {!setup.configured ? t("adminEmail.notSetUp") : null}
      </p>
      {setup.configured ? (
        <p className="text-muted">
          {setup.lastRunAt !== null
            ? t("adminEmail.lastRun", { time: formatDateTime(setup.lastRunAt) })
            : t("adminEmail.neverRun")}
        </p>
      ) : null}
      {setup.recentFailures > 0 ? (
        <p className="rounded-md border border-line bg-notice px-3 py-2">
          <a href={`#${DELIVERY_LOG_ID}`} className="underline">
            {t("adminEmail.recentFailures", { count: setup.recentFailures })}
          </a>
        </p>
      ) : null}
    </div>
  );
}

function SendingSection({ setup }: { setup: EmailSetup }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const providerLabel = useEmailProviderLabel();
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState<"test" | "toggle" | null>(null);
  const store = (next: EmailSetup) => queryClient.setQueryData(emailKeys.setup, next);

  async function run(kind: "test" | "toggle", action: () => Promise<Message>) {
    setBusy(kind);
    setMessage(null);
    try {
      setMessage(await action());
    } catch (e) {
      setMessage({
        text: e instanceof ApiError ? e.message : t("common.unexpectedError"),
        error: true,
      });
    } finally {
      setBusy(null);
    }
  }

  const test = () =>
    run("test", async () => {
      const result = await sendTestEmail();
      store(result.setup);
      // The test is a delivery-log entry too.
      void queryClient.invalidateQueries({ queryKey: [...emailKeys.setup, "deliveries"] });
      return result.ok
        ? { text: t("adminEmail.testSent", { email: result.recipient }), error: false }
        : {
            text: t("adminEmail.testFailed", {
              reason: result.message ?? "",
              provider: setup.provider ? providerLabel(setup.provider) : "",
            }),
            error: true,
          };
    });

  const toggle = () =>
    run("toggle", async () => {
      const next = await setEmailEnabled(!setup.enabled);
      store(next);
      return {
        text: next.enabled ? t("adminEmail.turnedOn") : t("adminEmail.turnedOff"),
        error: false,
      };
    });

  return (
    <SettingsSection
      title={t("adminEmail.sendingTitle")}
      description={t("adminEmail.sendingDescription")}
    >
      <Notice message={message} />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={!setup.configured || busy === "toggle"}
          pending={busy === "test"}
          onClick={test}
        >
          {t("adminEmail.test")}
        </Button>
        <Button
          variant="secondary"
          disabled={!setup.configured || (!setup.enabled && setup.testNeeded) || busy === "test"}
          pending={busy === "toggle"}
          onClick={toggle}
          aria-describedby={!setup.enabled && setup.testNeeded ? "email-needs-test" : undefined}
        >
          {setup.enabled ? t("adminEmail.turnOff") : t("adminEmail.turnOn")}
        </Button>
      </div>
      {setup.configured && !setup.enabled && setup.testNeeded ? (
        <p id="email-needs-test" className="text-sm text-muted">
          {t("adminEmail.needsTest")}
        </p>
      ) : null}
    </SettingsSection>
  );
}

function AdminEmailPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: setup, isError, refetch, isFetching } = useQuery(adminEmailQuery);
  const [saved, setSaved] = useState<Message | null>(null);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t("adminEmail.title")} description={t("adminEmail.intro")} />
      {isError && !setup ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => refetch()}
          retrying={isFetching}
        />
      ) : !setup ? (
        <Skeleton rows={3} />
      ) : (
        <>
          <StatusLine setup={setup} />
          <SettingsSection
            title={t("adminEmail.setupTitle")}
            description={t("adminEmail.setupDescription")}
          >
            <EmailSetupForm
              key={`${setup.provider}:${setup.hasKey}`}
              setup={setup}
              onSaved={(next) => {
                queryClient.setQueryData(emailKeys.setup, next);
                setSaved({
                  text:
                    !next.enabled && next.testNeeded
                      ? t("adminEmail.savedNeedsTest")
                      : t("adminEmail.saved"),
                  error: false,
                });
              }}
            />
            <Notice message={saved} />
          </SettingsSection>
          <SendingSection setup={setup} />
          <DeliveryLog id={DELIVERY_LOG_ID} />
        </>
      )}
    </div>
  );
}
