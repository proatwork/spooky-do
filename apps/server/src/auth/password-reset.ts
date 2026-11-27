/**
 * Password reset (spec User Story 7, FR-022, research R14). Self-service by email only when an
 * email service is configured (a later feature); otherwise the reset endpoints answer
 * EMAIL_NOT_CONFIGURED and admins set a temporary password instead.
 */
import { APIError } from "better-auth/api";
import { errorMessage, t } from "../i18n";
import { emailSender } from "../ports/email";

const RESET_PATHS = new Set(["/request-password-reset", "/reset-password"]);

export async function sendResetPassword({
  user,
  url,
}: {
  user: { email: string };
  url: string;
}): Promise<void> {
  const vars = { email: user.email };
  await emailSender().send({
    to: user.email,
    subject: t("email.passwordReset.subject"),
    text: `${t("email.passwordReset.body", vars)}\n\n${t("email.passwordReset.button")}: ${url}`,
  });
}

export function passwordResetBefore(ctx: { path?: string }): void {
  if (!ctx.path || !RESET_PATHS.has(ctx.path)) return;
  if (!emailSender().isConfigured()) {
    throw new APIError("CONFLICT", {
      code: "EMAIL_NOT_CONFIGURED",
      message: errorMessage("EMAIL_NOT_CONFIGURED"),
    });
  }
}
