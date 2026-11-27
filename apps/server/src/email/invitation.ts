/** The invitation email (spec Communication table), sent through the EmailSender port. */
import { t } from "../i18n";
import type { EmailMessage } from "../ports/email";

export function invitationEmail(opts: {
  to: string;
  inviter: string;
  workspace: string;
  role: string;
  expiresAt: string;
  link: string;
}): EmailMessage {
  const date = new Date(opts.expiresAt).toLocaleDateString("en", { dateStyle: "long" });
  const vars = { inviter: opts.inviter, workspace: opts.workspace, role: opts.role, date };
  const body = t("email.invitation.body", vars);
  const button = t("email.invitation.button");
  return {
    to: opts.to,
    subject: t("email.invitation.subject", vars),
    text: `${body}\n\n${button}: ${opts.link}`,
    html: `<p>${escapeHtml(body)}</p><p><a href="${escapeHtml(opts.link)}">${escapeHtml(button)}</a></p>`,
  };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}
