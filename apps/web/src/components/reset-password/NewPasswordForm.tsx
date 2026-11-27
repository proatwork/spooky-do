/** Sets a new password from an emailed reset link (spec User Story 7, FR-022). */
import { zodResolver } from "@hookform/resolvers/zod";
import { MAX_PASSWORD_LENGTH, passwordSchema } from "@ppm/shared";
import { useNavigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ApiError, authApi } from "../../lib/api";
import { PASSWORD_RESET_NOTICE } from "../sign-in/SignInNotice";
import { Button } from "../ui/button";
import { Field } from "../ui/field";

const PASSWORD_TOO_SHORT = "PASSWORD_TOO_SHORT";
const MISMATCH = "MISMATCH";

const newPasswordSchema = z
  .object({ newPassword: passwordSchema, repeatPassword: z.string() })
  .refine((v) => v.newPassword === v.repeatPassword, {
    path: ["repeatPassword"],
    message: MISMATCH,
  });
type NewPasswordValues = z.infer<typeof newPasswordSchema>;

export function NewPasswordForm({ token }: { token: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<NewPasswordValues>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { newPassword: "", repeatPassword: "" },
  });

  async function onSubmit(values: NewPasswordValues) {
    try {
      await authApi.resetPassword(token, values.newPassword);
    } catch (error) {
      const message = error instanceof ApiError ? error.message : t("common.unexpectedError");
      const onPassword = error instanceof ApiError && error.code === PASSWORD_TOO_SHORT;
      setError(onPassword ? "newPassword" : "root", { type: "server", message });
      return;
    }
    await navigate({ to: "/sign-in", search: { notice: PASSWORD_RESET_NOTICE } });
  }

  const newPasswordError = errors.newPassword
    ? errors.newPassword.type === "server"
      ? errors.newPassword.message
      : errors.newPassword.message === PASSWORD_TOO_SHORT
        ? t("password.tooShort")
        : t("password.tooLong", { max: MAX_PASSWORD_LENGTH })
    : undefined;

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit(onSubmit)}>
      <Field
        label={t("password.newLabel")}
        type="password"
        autoComplete="new-password"
        error={newPasswordError}
        {...register("newPassword")}
      />
      <Field
        label={t("password.repeatLabel")}
        type="password"
        autoComplete="new-password"
        error={errors.repeatPassword ? t("password.mismatch") : undefined}
        {...register("repeatPassword")}
      />
      {errors.root ? (
        <p role="alert" className="text-sm text-danger">
          {errors.root.message}
        </p>
      ) : null}
      <Button type="submit" disabled={isSubmitting}>
        {t("reset.newSubmit")}
      </Button>
    </form>
  );
}
