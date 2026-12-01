/**
 * The copyable invitation link shown when email isn't set up (spec Communication: "Invitation
 * created (no email)", FR-010).
 */
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { writeClipboard } from "../lib/clipboard";
import { formatDate } from "../lib/format";
import { Button } from "./ui/button";
import { CONTROL_CLASS, LABEL_CLASS } from "./ui/field";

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
    if (await writeClipboard(link)) {
      setCopied(true);
      return;
    }
    // No clipboard access (permissions, insecure origin): select the text for a manual copy.
    const input = document.getElementById(inputId);
    if (input instanceof HTMLInputElement) input.select();
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-ink">
        {t("invitation.noEmailDialog", { email, date: formatDate(expiresAt) })}
      </p>
      <label htmlFor={inputId} className={LABEL_CLASS}>
        {t("invite.linkLabel")}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={inputId}
          readOnly
          value={link}
          onFocus={(e) => e.target.select()}
          className={`${CONTROL_CLASS} min-w-0 flex-1 basis-48`}
        />
        <Button variant="secondary" onClick={copy}>
          {copied ? t("invite.copied") : t("invite.copy")}
        </Button>
      </div>
    </div>
  );
}
