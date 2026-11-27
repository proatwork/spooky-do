/**
 * Asks for a reset link (spec User Story 7, FR-022). When email is configured the answer is the
 * same whether or not the account exists; without email the page says to ask an administrator.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { emailSchema } from "@ppm/shared";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ApiError, authApi } from "../../lib/api";
import { Button } from "../ui/button";
import { ErrorText, Field } from "../ui/field";

/** Where the emailed link lands; better-auth appends `?token=` or `?error=`. */
export const RESET_REDIRECT_PATH = "/reset-password";
export const EMAIL_NOT_CONFIGURED = "EMAIL_NOT_CONFIGURED";

const requestSchema = z.object({ email: emailSchema });
type RequestInput = z.input<typeof requestSchema>;
type RequestValues = z.output<typeof requestSchema>;

type Outcome = { kind: "sent"; email: string } | { kind: "noEmail" } | null;

export function RequestResetForm() {
  const { t } = useTranslation();
  const [outcome, setOutcome] = useState<Outcome>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RequestInput, unknown, RequestValues>({ resolver: zodResolver(requestSchema) });

  async function onSubmit(values: RequestValues) {
    try {
      await authApi.requestPasswordReset(values.email, RESET_REDIRECT_PATH);
      setOutcome({ kind: "sent", email: values.email });
    } catch (error) {
      if (error instanceof ApiError && error.code === EMAIL_NOT_CONFIGURED) {
        setOutcome({ kind: "noEmail" });
        return;
      }
      setError("root", {
        message: error instanceof ApiError ? error.message : t("common.unexpectedError"),
      });
    }
  }

  if (outcome?.kind === "noEmail") {
    return (
      <p
        role="status"
        className="rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink"
      >
        {t("reset.noEmail")}
      </p>
    );
  }
  if (outcome?.kind === "sent") {
    return (
      <p
        role="status"
        className="rounded-md border border-line bg-notice px-3 py-2 text-sm break-words text-ink"
      >
        {t("reset.sent", { email: outcome.email })}
      </p>
    );
  }
  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit(onSubmit)}>
      <p className="text-sm text-muted">{t("reset.intro")}</p>
      <Field
        label={t("reset.emailLabel")}
        type="email"
        autoComplete="email"
        error={errors.email ? t("reset.emailInvalid") : undefined}
        {...register("email")}
      />
      {errors.root ? <ErrorText>{errors.root.message}</ErrorText> : null}
      <Button type="submit" pending={isSubmitting}>
        {t("reset.submit")}
      </Button>
    </form>
  );
}
