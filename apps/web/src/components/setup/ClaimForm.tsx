/**
 * The claim form (spec User Story 1 scenarios 2–4, FR-008b): setup code, name, email, password
 * and an optional square avatar. The avatar is cropped before claiming, so a bad image never
 * leaves a half-finished claim behind, and uploaded afterwards with `PUT /me/avatar`.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import {
  emailSchema,
  MAX_NAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  nameSchema,
  passwordSchema,
} from "@ppm/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type FieldErrors, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ApiError, api, unwrap } from "../../lib/api";
import { uploadAvatar } from "../../lib/avatar";
import { sessionQuery, setupStatusQuery } from "../../lib/session";
import { AvatarField, useAvatarSelection } from "../AvatarField";
import { Button } from "../ui/button";
import { Field } from "../ui/field";

/** Where a second claimer lands (spec Communication: "Deployment claimed by someone else"). */
export const JUST_CLAIMED_HREF = "/sign-in?notice=just-claimed";
const PASSWORD_TOO_SHORT = "PASSWORD_TOO_SHORT";
/** Mirrors the server's claim body limit (apps/server/src/routes/setup.ts). */
const MAX_SETUP_CODE_LENGTH = 512;
const ONBOARDING_PATH = "/onboarding";

const claimSchema = z.object({
  code: z.string().trim().min(1).max(MAX_SETUP_CODE_LENGTH),
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
});
type ClaimInput = z.input<typeof claimSchema>;
type ClaimValues = z.output<typeof claimSchema>;
type ClaimField = keyof ClaimInput;

/** Server error codes that belong next to one field. */
const FIELD_FOR_CODE: Partial<Record<string, ClaimField>> = {
  SETUP_CODE_INVALID: "code",
  [PASSWORD_TOO_SHORT]: "password",
};

function useFieldError(errors: FieldErrors<ClaimInput>) {
  const { t } = useTranslation();
  const clientMessage: Record<ClaimField, (message: string | undefined) => string> = {
    code: () => t("setup.codeRequired"),
    name: () => t("setup.nameInvalid", { max: MAX_NAME_LENGTH }),
    email: () => t("setup.emailInvalid"),
    password: (message) =>
      message === PASSWORD_TOO_SHORT
        ? t("password.tooShort")
        : t("setup.passwordTooLong", { max: MAX_PASSWORD_LENGTH }),
  };
  return (field: ClaimField): string | undefined => {
    const error = errors[field];
    if (!error) return undefined;
    return error.type === "server" ? error.message : clientMessage[field](error.message);
  };
}

export function ClaimForm() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const avatar = useAvatarSelection();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ClaimInput, unknown, ClaimValues>({ resolver: zodResolver(claimSchema) });
  const fieldError = useFieldError(errors);

  // The route guard reads these with ensureQueryData, which keeps stale data: fetch them anew
  // before navigating, or the guard sends us back to /setup or to sign-in.
  const refreshStatus = () => queryClient.fetchQuery({ ...setupStatusQuery, staleTime: 0 });
  const refreshSession = () => queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 });

  async function onClaimError(error: unknown) {
    if (!(error instanceof ApiError)) {
      setError("root", { message: t("setup.unexpectedError") });
      return;
    }
    if (error.code === "ALREADY_CLAIMED") {
      await refreshStatus();
      await navigate({ href: JUST_CLAIMED_HREF });
      return;
    }
    // NO_SETUP_CODE: the secret was removed meanwhile, so show the no-code screen.
    if (error.code === "NO_SETUP_CODE") {
      await refreshStatus();
      return;
    }
    const field = FIELD_FOR_CODE[error.code];
    setError(field ?? "root", { type: "server", message: error.message });
  }

  async function onSubmit(values: ClaimValues) {
    const avatarBlob = await avatar.prepare();
    if (avatarBlob === "invalid") return;
    try {
      await unwrap(api.api.setup.claim.$post({ json: values }));
    } catch (error) {
      await onClaimError(error);
      return;
    }
    // The account exists now. A failed avatar upload can be retried from the profile later.
    if (avatarBlob) await uploadAvatar(avatarBlob).catch(() => undefined);
    try {
      await Promise.all([refreshSession(), refreshStatus()]);
    } catch {
      // The claim is done, so don't offer the form again: a full load starts from fresh state.
      window.location.assign(ONBOARDING_PATH);
      return;
    }
    await navigate({ to: ONBOARDING_PATH });
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit(onSubmit)}>
      <Field
        label={t("setup.codeLabel")}
        autoComplete="off"
        error={fieldError("code")}
        {...register("code")}
      />
      <Field
        label={t("setup.nameLabel")}
        autoComplete="name"
        error={fieldError("name")}
        {...register("name")}
      />
      <Field
        label={t("setup.emailLabel")}
        type="email"
        autoComplete="email"
        error={fieldError("email")}
        {...register("email")}
      />
      <Field
        label={t("setup.passwordLabel")}
        type="password"
        autoComplete="new-password"
        error={fieldError("password")}
        {...register("password")}
      />
      <AvatarField label={t("setup.avatarLabel")} {...avatar.fieldProps} />
      {errors.root ? (
        <p role="alert" className="text-sm text-danger">
          {errors.root.message}
        </p>
      ) : null}
      <Button type="submit" disabled={isSubmitting}>
        {t("setup.submit")}
      </Button>
    </form>
  );
}
