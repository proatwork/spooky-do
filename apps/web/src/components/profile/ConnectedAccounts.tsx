/**
 * "Connected accounts" on the profile (spec User Story 4 scenario 3a, FR-019): the ways this
 * person signs in, and Connect buttons for the other enabled providers. Connecting leaves for the
 * provider and comes back to the profile.
 */
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  type AccountProvider,
  accountsQuery,
  linkProvider,
  setupProvidersQuery,
  useProviderLabel,
} from "../../lib/providers";
import { ProviderButtons } from "../sign-in/ProviderButtons";

export function ConnectedAccounts() {
  const { t } = useTranslation();
  const providerLabel = useProviderLabel();
  const accounts = useQuery(accountsQuery);
  const enabled = useQuery(setupProvidersQuery);

  if (accounts.isError) return <p role="alert">{t("common.unexpectedError")}</p>;
  if (!accounts.data) return <p className="text-muted">{t("common.loading")}</p>;
  const linked = new Set(accounts.data.map((a) => a.provider));
  const connectable = (enabled.data ?? []).filter((p) => !linked.has(p));
  const label = (provider: AccountProvider) =>
    provider === "credential" ? t("profile.accountPassword") : providerLabel(provider);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">{t("profile.accountsIntro")}</p>
      <ul className="divide-y divide-line">
        {accounts.data.map(({ provider }) => (
          <li key={provider} className="flex items-center justify-between py-2 text-sm">
            <span className="font-medium">{label(provider)}</span>
            <span className="text-muted">{t("profile.connected")}</span>
          </li>
        ))}
      </ul>
      <ProviderButtons
        providers={connectable}
        onSelect={linkProvider}
        buttonLabel={(provider) => t("profile.connect", { provider })}
      />
    </div>
  );
}
