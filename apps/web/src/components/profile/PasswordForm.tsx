/**
 * Changes the password (contracts/http-api.md `POST /me/password`, FR-008a). The current
 * password is asked for unless the change is forced (`mustChangePassword`).
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { MAX_PASSWORD_LENGTH, passwordSchema } from "@ppm/shared";
import { type FieldErrors, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ApiError, api, unwrap } from "../../lib/api";
import { Button } from "../ui/button";
import { ErrorText, Field } from "../ui/field";

const PASSWORD_TOO_SHORT = "PASSWORD_TOO_SHORT";
const MISMATCH = "MISMATCH";

function passwordFormSchema(requireCurrent: boolean) {
  return z
    .object({
      currentPassword: requireCurrent ? z.string().min(1) : z.string(),
      newPassword: passwordSchema,
      repeatPassword: z.string(),
    })
    .refine((v) => v.newPassword === v.repeatPassword, {
      path: ["repeatPassword"],
      message: MISMATCH,
    });
}
const WITH_CURRENT = passwordFormSchema(true);
const WITHOUT_CURRENT = passwordFormSchema(false);
type PasswordValues = z.infer<typeof WITH_CURRENT>;
type PasswordField = keyof PasswordValues;

/** Server error codes that belong next to one field. */
const FIELD_FOR_CODE: Partial<Record<string, PasswordField>> = {
  INVALID_CREDENTIALS: "currentPassword",
  [PASSWORD_TOO_SHORT]: "newPassword",
};

function useFieldError(errors: FieldErrors<PasswordValues>) {
  const { t } = useTranslation();
  const clientMessage: Record<PasswordField, (message: string | undefined) => string> = {
    currentPassword: () => t("password.currentRequired"),
    newPassword: (message) =>
      message === PASSWORD_TOO_SHORT
        ? t("password.tooShort")
        : t("password.tooLong", { max: MAX_PASSWORD_LENGTH }),
    repeatPassword: () => t("password.mismatch"),
  };
  return (field: PasswordField): string | undefined => {
    const error = errors[field];
    if (!error) return undefined;
    return error.type === "server" ? error.message : clientMessage[field](error.message);
  };
}

export function PasswordForm({
  requireCurrent,
  onChanged,
  submitVariant = "primary",
}: {
  requireCurrent: boolean;
  onChanged: () => Promise<void> | void;
  /** Secondary where the page has other sections, such as the profile (FR-009). */
  submitVariant?: "primary" | "secondary";
}) {
  const { t } = useTranslation();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PasswordValues>({
    resolver: zodResolver(requireCurrent ? WITH_CURRENT : WITHOUT_CURRENT),
    defaultValues: { currentPassword: "", newPassword: "", repeatPassword: "" },
  });
  const fieldError = useFieldError(errors);

  async function onSubmit(values: PasswordValues) {
    const json = requireCurrent
      ? { currentPassword: values.currentPassword, newPassword: values.newPassword }
      : { newPassword: values.newPassword };
    try {
      await unwrap(api.api.me.password.$post({ json }));
    } catch (error) {
      if (!(error instanceof ApiError)) {
        setError("root", { message: t("common.unexpectedError") });
        return;
      }
      setError(FIELD_FOR_CODE[error.code] ?? "root", { type: "server", message: error.message });
      return;
    }
    reset();
    await onChanged();
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit(onSubmit)}>
      {requireCurrent ? (
        <Field
          label={t("password.currentLabel")}
          type="password"
          autoComplete="current-password"
          error={fieldError("currentPassword")}
          {...register("currentPassword")}
        />
      ) : null}
      <Field
        label={t("password.newLabel")}
        type="password"
        autoComplete="new-password"
        error={fieldError("newPassword")}
        {...register("newPassword")}
      />
      <Field
        label={t("password.repeatLabel")}
        type="password"
        autoComplete="new-password"
        error={fieldError("repeatPassword")}
        {...register("repeatPassword")}
      />
      {errors.root?.message ? <ErrorText>{errors.root.message}</ErrorText> : null}
      <Button type="submit" variant={submitVariant} className="self-start" pending={isSubmitting}>
        {t("password.submit")}
      </Button>
    </form>
  );
}
