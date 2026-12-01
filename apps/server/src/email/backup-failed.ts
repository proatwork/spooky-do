/** The email deployment admins get when a backup fails (feature 015 FR-007). */
import { t } from "../i18n";
import type { EmailMessage } from "../ports/email";
import { escapeHtml } from "./html";

export function backupFailedEmail(opts: {
  to: string;
  appName: string;
  /** When the backup started, already formatted (UTC). */
  time: string;
  reason: string;
  link: string;
}): EmailMessage {
  const body = t("email.backupFailed.body", { time: opts.time, reason: opts.reason });
  const button = t("email.backupFailed.button");
  return {
    to: opts.to,
    subject: t("email.backupFailed.subject", { appName: opts.appName }),
    text: `${body}\n\n${button}: ${opts.link}`,
    html: `<p>${escapeHtml(body)}</p><p><a href="${escapeHtml(opts.link)}">${escapeHtml(button)}</a></p>`,
  };
}
