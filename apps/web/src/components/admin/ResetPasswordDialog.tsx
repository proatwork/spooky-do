/**
 * An admin sets a temporary password (spec User Story 7 scenario 3, FR-022). The server ends every
 * session of that person and makes them choose a new password at their next sign-in.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { MAX_PASSWORD_LENGTH, passwordSchema } from "@ppm/shared";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import type { AdminUser } from "../../lib/admin-users";
import { ApiError, api, unwrap } from "../../lib/api";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Field } from "../ui/field";

const PASSWORD_TOO_SHORT = "PASSWORD_TOO_SHORT";

const resetSchema = z.object({ temporaryPassword: passwordSchema });
type ResetValues = z.infer<typeof resetSchema>;

function ResetForm({
  user,
  onDone,
  onCancel,
}: {
  user: AdminUser;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
    defaultValues: { temporaryPassword: "" },
  });

  async function onSubmit(values: ResetValues) {
    try {
      await unwrap(
        api.api.admin.users[":id"].password.$post({
          param: { id: user.id },
          json: { temporaryPassword: values.temporaryPassword },
        }),
      );
    } catch (error) {
      setError("temporaryPassword", {
        type: "server",
        message: error instanceof ApiError ? error.message : t("common.unexpectedError"),
      });
      return;
    }
    await onDone();
  }

  const fieldError = errors.temporaryPassword
    ? errors.temporaryPassword.type === "server"
      ? errors.temporaryPassword.message
      : errors.temporaryPassword.message === PASSWORD_TOO_SHORT
        ? t("password.tooShort")
        : t("password.tooLong", { max: MAX_PASSWORD_LENGTH })
    : undefined;

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit(onSubmit)}>
      <p className="text-sm">{t("adminUsers.resetIntro", { name: user.name })}</p>
      <Field
        label={t("adminUsers.temporaryLabel")}
        type="text"
        autoComplete="off"
        error={fieldError}
        {...register("temporaryPassword")}
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={isSubmitting} onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="danger" disabled={isSubmitting}>
          {t("adminUsers.resetSubmit")}
        </Button>
      </div>
    </form>
  );
}

export function ResetPasswordDialog({
  user,
  onClose,
  onReset,
}: {
  user: AdminUser | null;
  onClose: () => void;
  /** Called after the password was set, e.g. to refresh the list. */
  onReset: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [doneFor, setDoneFor] = useState<string | null>(null);
  const close = () => {
    setDoneFor(null);
    onClose();
  };
  return (
    <Dialog
      open={user !== null}
      onOpenChange={(open) => !open && close()}
      title={user ? t("adminUsers.resetTitle", { name: user.name }) : ""}
    >
      {user && doneFor === user.id ? (
        <>
          <p role="status" className="text-sm">
            {t("adminUsers.resetDone", { name: user.name })}
          </p>
          <div className="mt-4 flex justify-end">
            <Button variant="ghost" onClick={close}>
              {t("common.close")}
            </Button>
          </div>
        </>
      ) : user ? (
        <ResetForm
          key={user.id}
          user={user}
          onCancel={close}
          onDone={async () => {
            setDoneFor(user.id);
            await onReset();
          }}
        />
      ) : null}
    </Dialog>
  );
}
