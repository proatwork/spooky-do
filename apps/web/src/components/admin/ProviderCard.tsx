/**
 * One sign-in provider's settings (spec User Story 4, FR-017, FR-018): write-only credentials
 * ("Secret saved", never shown again), the Microsoft tenant note (research R4), "Test" in a
 * popup, "Enable" only after a passing test, and "Disable" with the provider-only count.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import {
  adminProvidersQuery,
  type CredentialsInput,
  disableProvider,
  enableProvider,
  type ProviderSettings,
  providerOnlyUserCount,
  redirectUri,
  saveCredentials,
  useProviderLabel,
} from "../../lib/providers";
import { Button } from "../ui/button";
import { Dialog, DialogActions } from "../ui/dialog";
import { ErrorText, Field } from "../ui/field";
import { SettingsSection } from "../ui/settings-section";

/** Mirrors the server's tenant ID check (a GUID). */
const TENANT_ID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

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

function errorText(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback;
}

function CredentialsForm({
  settings,
  onSaved,
}: {
  settings: ProviderSettings;
  onSaved: (message: Message) => void;
}) {
  const { t } = useTranslation();
  const label = useProviderLabel()(settings.provider);
  const isMicrosoft = settings.provider === "microsoft";
  const [clientId, setClientId] = useState(settings.clientId ?? "");
  const [clientSecret, setClientSecret] = useState("");
  const [tenantId, setTenantId] = useState(settings.microsoftTenantId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const secret = clientSecret.trim();
    const tenant = tenantId.trim();
    if (!clientId.trim() || (!secret && !settings.hasSecret)) {
      setError(t("providers.credentialsInvalid"));
      return;
    }
    if (isMicrosoft && tenant && !TENANT_ID.test(tenant)) {
      setError(t("providers.tenantInvalid"));
      return;
    }
    const body: CredentialsInput = {
      clientId: clientId.trim(),
      // Only a newly typed secret is sent; an empty field keeps the saved one.
      ...(secret ? { clientSecret: secret } : {}),
      ...(isMicrosoft ? { microsoftTenantId: tenant || null } : {}),
    };
    setBusy(true);
    setError(null);
    try {
      const { pending } = await saveCredentials(settings.provider, body);
      setClientSecret("");
      onSaved({ text: pending ? t("providers.savedPending") : t("providers.saved"), error: false });
    } catch (e) {
      setError(errorText(e, t("common.unexpectedError")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="flex flex-col gap-3" noValidate onSubmit={submit}>
      <p className="text-sm break-all text-muted">
        {t("providers.redirectUri", {
          provider: label,
          uri: redirectUri(window.location.origin, settings.provider),
        })}
      </p>
      <Field
        label={t("providers.clientIdLabel")}
        autoComplete="off"
        value={clientId}
        onChange={(e) => setClientId(e.target.value)}
      />
      <Field
        label={t("providers.clientSecretLabel")}
        type="password"
        autoComplete="new-password"
        value={clientSecret}
        onChange={(e) => setClientSecret(e.target.value)}
      />
      {settings.hasSecret ? (
        <p className="text-sm text-muted">{t("providers.secretSaved")}</p>
      ) : null}
      {isMicrosoft ? (
        <>
          <Field
            label={t("providers.tenantLabel")}
            autoComplete="off"
            value={tenantId}
            onChange={(e) => setTenantId(e.target.value)}
          />
          <p className="text-sm text-muted">{t("providers.tenantNote")}</p>
        </>
      ) : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button type="submit" variant="secondary" className="self-start" pending={busy}>
        {t("providers.save")}
      </Button>
    </form>
  );
}

function DisableDialog({
  settings,
  count,
  onClose,
  onDisabled,
}: {
  settings: ProviderSettings;
  /** People who sign in only with this provider; null while closed. */
  count: number | null;
  onClose: () => void;
  onDisabled: (message: Message) => void;
}) {
  const { t } = useTranslation();
  const provider = useProviderLabel()(settings.provider);
  /** Which of the two choices is waiting for the server. */
  const [busy, setBusy] = useState<"only" | "endSessions" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function disable(endSessions: boolean) {
    setBusy(endSessions ? "endSessions" : "only");
    setError(null);
    try {
      await disableProvider(settings.provider, endSessions);
      onDisabled({ text: t("providers.disabledNow", { provider }), error: false });
      onClose();
    } catch (e) {
      setError(errorText(e, t("common.unexpectedError")));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog
      open={count !== null}
      onOpenChange={(open) => !open && onClose()}
      title={t("providers.disableTitle", { provider })}
    >
      <p className="text-sm text-ink">
        {count
          ? t("providers.disableConfirm", { count, provider })
          : t("providers.disableNoOne", { provider })}
      </p>
      {error ? (
        <div className="mt-3">
          <ErrorText>{error}</ErrorText>
        </div>
      ) : null}
      <DialogActions>
        <Button variant="secondary" disabled={busy !== null} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button
          variant={count ? "secondary" : "danger"}
          disabled={busy === "endSessions"}
          pending={busy === "only"}
          onClick={() => disable(false)}
        >
          {t("providers.disableOnly")}
        </Button>
        {count ? (
          <Button
            variant="danger"
            disabled={busy === "only"}
            pending={busy === "endSessions"}
            onClick={() => disable(true)}
          >
            {t("providers.disableEndSessions")}
          </Button>
        ) : null}
      </DialogActions>
    </Dialog>
  );
}

export function ProviderCard({
  settings,
  testing,
  testResult,
  onTest,
  onCredentialsSaved,
}: {
  settings: ProviderSettings;
  /** A test popup for this provider is open. */
  testing: boolean;
  /** The result the popup posted back, newest first over `settings.lastTest`. */
  testResult: { ok: boolean; message: string } | null;
  onTest: () => void;
  /** New credentials make any earlier test result stale. */
  onCredentialsSaved: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const provider = useProviderLabel()(settings.provider);
  const [message, setMessage] = useState<Message | null>(null);
  const [disableCount, setDisableCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: adminProvidersQuery.queryKey });
  const lastTest = testResult ?? settings.lastTest;
  const canEnable = !settings.enabled && settings.lastTest?.ok === true;

  async function run(action: () => Promise<Message | null>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await action());
    } catch (e) {
      setMessage({ text: errorText(e, t("common.unexpectedError")), error: true });
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  return (
    <SettingsSection
      title={provider}
      description={
        <span className="rounded border border-line-strong px-1.5 text-xs text-ink">
          {settings.enabled ? t("providers.statusOn") : t("providers.statusOff")}
        </span>
      }
    >
      <CredentialsForm
        key={`${settings.clientId}:${settings.hasSecret}`}
        settings={settings}
        onSaved={(saved) => {
          setMessage(saved);
          onCredentialsSaved();
          void refresh();
        }}
      />
      {settings.pending ? (
        <p className="rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink">
          {t("providers.pending")}
        </p>
      ) : null}
      {testing ? (
        <p role="status" className="text-sm text-ink">
          {t("providers.testing")}
        </p>
      ) : lastTest ? (
        <Notice message={{ text: lastTest.message, error: !lastTest.ok }} />
      ) : null}
      <Notice message={message} />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={busy || testing || !settings.hasSecret}
          onClick={onTest}
        >
          {t("providers.test")}
        </Button>
        {settings.enabled ? (
          <Button
            variant="secondary"
            pending={busy}
            onClick={() =>
              run(async () => {
                setDisableCount(await providerOnlyUserCount(settings.provider));
                return null;
              })
            }
          >
            {t("providers.disable")}
          </Button>
        ) : (
          <Button
            variant="secondary"
            disabled={!canEnable}
            pending={busy}
            onClick={() =>
              run(async () => {
                await enableProvider(settings.provider);
                return { text: t("providers.enabledNow", { provider }), error: false };
              })
            }
          >
            {t("providers.enable")}
          </Button>
        )}
      </div>
      {!settings.enabled && !canEnable ? (
        <p className="text-sm text-muted">{t("providers.needsTest")}</p>
      ) : null}
      <DisableDialog
        settings={settings}
        count={disableCount}
        onClose={() => setDisableCount(null)}
        onDisabled={(done) => {
          setMessage(done);
          void refresh();
        }}
      />
    </SettingsSection>
  );
}
