/**
 * The confirmation before enforcement blocks anyone (spec User Story 5 scenario 4, Communication
 * "Domain enforcement turned on"): who will be blocked, by name, before anything changes.
 */
import { useTranslation } from "react-i18next";
import { displayDomains, type EnforcementPreview } from "../../lib/domains";
import { ConfirmDialog } from "../ui/confirm-dialog";

/** Names listed in the sentence; the rest are counted. */
export const LISTED_ACCOUNTS = 20;

export function EnforcementDialog({
  preview,
  domains,
  onCancel,
  onConfirm,
}: {
  /** Null while closed. */
  preview: EnforcementPreview | null;
  domains: readonly string[];
  onCancel: () => void;
  /** Rejects with the sentence to show. */
  onConfirm: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const accounts = preview?.affectedAccounts ?? [];
  const named = accounts.slice(0, LISTED_ACCOUNTS).map((a) => `${a.name} (${a.email})`);
  const rest = accounts.length - named.length;
  const list =
    rest > 0 ? t("domains.andMore", { list: named.join(", "), count: rest }) : named.join(", ");
  const shown = displayDomains(domains);
  const message =
    accounts.length > 0
      ? t("domains.enforceConfirm", { count: accounts.length, domains: shown, list })
      : t("domains.noneAffected", { domains: shown });

  return (
    <ConfirmDialog
      open={preview !== null}
      onOpenChange={(open) => !open && onCancel()}
      title={t("domains.confirmTitle")}
      message={message}
      confirmLabel={t("domains.confirmAction")}
      danger
      onConfirm={onConfirm}
    />
  );
}
