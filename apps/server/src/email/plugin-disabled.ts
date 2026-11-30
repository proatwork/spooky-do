/** The email workspace admins get when an installation is turned off (feature 012 R16). */
import { PLUGIN_AUTO_DISABLE_AFTER } from "@ppm/shared";
import { t } from "../i18n";
import type { EmailMessage } from "../ports/email";
import { escapeHtml } from "./html";

export function pluginDisabledEmail(opts: {
  to: string;
  /** What one installation is called ("webhook"), or "plugin". */
  item: string;
  name: string;
  workspace: string;
  link: string;
}): EmailMessage {
  const vars = { item: opts.item, name: opts.name, workspace: opts.workspace };
  const body = t("email.pluginDisabled.body", { failures: PLUGIN_AUTO_DISABLE_AFTER });
  const button = t("email.pluginDisabled.button");
  return {
    to: opts.to,
    subject: t("email.pluginDisabled.subject", vars),
    text: `${body}\n\n${button}: ${opts.link}`,
    html: `<p>${escapeHtml(body)}</p><p><a href="${escapeHtml(opts.link)}">${escapeHtml(button)}</a></p>`,
  };
}
