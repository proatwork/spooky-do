/**
 * The copyable invitation link shown when email isn't set up (spec Communication: "Invitation
 * created (no email)", FR-010).
 */
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDate } from "../lib/format";
import { Button } from "./ui/button";

export function InviteLinkNotice({
  email,
  expiresAt,
  link,
}: {
  email: string;
  expiresAt: string;
  link: string;
}) {
  const { t } = useTranslation();
  const inputId = useId();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // No clipboard access (permissions, insecure origin): select the text for a manual copy.
      const input = document.getElementById(inputId);
      if (input instanceof HTMLInputElement) input.select();
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm">
        {t("invitation.noEmailDialog", { email, date: formatDate(expiresAt) })}
      </p>
      <label htmlFor={inputId} className="text-sm font-medium">
        {t("invite.linkLabel")}
      </label>
      <div className="flex gap-2">
        <input
          id={inputId}
          readOnly
          value={link}
          onFocus={(e) => e.target.select()}
          className="min-w-0 flex-1 rounded-md border border-line px-3 py-2 text-sm"
        />
        <Button variant="secondary" onClick={copy}>
          {copied ? t("invite.copied") : t("invite.copy")}
        </Button>
      </div>
    </div>
  );
}
