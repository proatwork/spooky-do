/**
 * Registration from an invitation (spec User Story 3 scenario 3, FR-008b): name, password and an
 * optional avatar. The email is fixed: it's the invited one.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { MAX_NAME_LENGTH, MAX_PASSWORD_LENGTH, nameSchema, passwordSchema } from "@ppm/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ApiError } from "../../lib/api";
import { uploadAvatar } from "../../lib/avatar";
import {
  ACCOUNT_EXISTS_CODE,
  acceptInvitation,
  CLOSED_INVITATION_CODES,
  invitationPath,
  publicInvitationQuery,
} from "../../lib/invitation";
import { AvatarField, useAvatarSelection } from "../AvatarField";
import { Button } from "../ui/button";
import { Field } from "../ui/field";
import { useJoinWorkspace } from "./useJoinWorkspace";

const PASSWORD_TOO_SHORT = "PASSWORD_TOO_SHORT";

const registerSchema = z.object({ name: nameSchema, password: passwordSchema });
type RegisterInput = z.input<typeof registerSchema>;
type RegisterValues = z.output<typeof registerSchema>;

export function RegisterForm({ invitationId, email }: { invitationId: string; email: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const join = useJoinWorkspace();
  const avatar = useAvatarSelection();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput, unknown, RegisterValues>({ resolver: zodResolver(registerSchema) });

  async function onAcceptError(error: unknown) {
    if (!(error instanceof ApiError)) {
      setError("root", { message: t("common.unexpectedError") });
      return;
    }
    if (error.code === ACCOUNT_EXISTS_CODE) {
      await navigate({ to: "/sign-in", search: { next: invitationPath(invitationId) } });
      return;
    }
    if (CLOSED_INVITATION_CODES.has(error.code)) {
      await queryClient.invalidateQueries({
        queryKey: publicInvitationQuery(invitationId).queryKey,
      });
      return;
    }
    const field = error.code === PASSWORD_TOO_SHORT ? "password" : "root";
    setError(field, { type: "server", message: error.message });
  }

  async function onSubmit(values: RegisterValues) {
    const avatarBlob = await avatar.prepare();
    if (avatarBlob === "invalid") return;
    let workspaceId: string;
    try {
      workspaceId = (await acceptInvitation(invitationId, values)).workspaceId;
    } catch (error) {
      await onAcceptError(error);
      return;
    }
    // The account exists now. A failed avatar upload can be retried from the profile later.
    if (avatarBlob) await uploadAvatar(avatarBlob).catch(() => undefined);
    await join(workspaceId);
  }

  const nameError = errors.name
    ? errors.name.type === "server"
      ? errors.name.message
      : t("invitation.nameInvalid", { max: MAX_NAME_LENGTH })
    : undefined;
  const passwordError = errors.password
    ? errors.password.type === "server"
      ? errors.password.message
      : errors.password.message === PASSWORD_TOO_SHORT
        ? t("password.tooShort")
        : t("password.tooLong", { max: MAX_PASSWORD_LENGTH })
    : undefined;

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit(onSubmit)}>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium">{t("invitation.emailLabel")}</span>
        <span className="text-sm" data-testid="invited-email">
          {email}
        </span>
      </div>
      <Field
        label={t("invitation.nameLabel")}
        autoComplete="name"
        error={nameError}
        {...register("name")}
      />
      <Field
        label={t("invitation.passwordLabel")}
        type="password"
        autoComplete="new-password"
        error={passwordError}
        {...register("password")}
      />
      <AvatarField label={t("invitation.avatarLabel")} {...avatar.fieldProps} />
      {errors.root ? (
        <p role="alert" className="text-sm text-danger">
          {errors.root.message}
        </p>
      ) : null}
      <Button type="submit" disabled={isSubmitting}>
        {t("invitation.submit")}
      </Button>
    </form>
  );
}
