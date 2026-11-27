/**
 * "Continue with Google / Microsoft" buttons for the enabled providers (spec User Story 4
 * scenario 2). `onSelect` leaves the page for the provider; errors stay here.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { type ProviderId, useProviderLabel } from "../../lib/providers";
import { Button } from "../ui/button";
import { ErrorText } from "../ui/field";

export function ProviderButtons({
  providers,
  onSelect,
  buttonLabel,
}: {
  providers: readonly ProviderId[];
  onSelect: (provider: ProviderId) => Promise<void>;
  /** The button text for a provider name; "Continue with {provider}" by default. */
  buttonLabel?: (providerName: string) => string;
}) {
  const { t } = useTranslation();
  const label = useProviderLabel();
  const text = buttonLabel ?? ((provider: string) => t("signIn.continueWith", { provider }));
  // The provider whose redirect is starting; the others wait until it fails.
  const [busyProvider, setBusyProvider] = useState<ProviderId | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (providers.length === 0) return null;

  async function select(provider: ProviderId) {
    setBusyProvider(provider);
    setError(null);
    try {
      await onSelect(provider);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("common.unexpectedError"));
      setBusyProvider(null);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {providers.map((provider) => (
        <Button
          key={provider}
          variant="secondary"
          pending={busyProvider === provider}
          disabled={busyProvider !== null && busyProvider !== provider}
          onClick={() => select(provider)}
        >
          {text(label(provider))}
        </Button>
      ))}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </div>
  );
}

/** The "or" between provider buttons and a form. */
export function OrDivider() {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 text-sm text-muted">
      <span className="h-px flex-1 bg-line" />
      {t("signIn.or")}
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}
