/** Name and position (FR-008b, contracts/http-api.md `PATCH /me`). The email is fixed. */
import { zodResolver } from "@hookform/resolvers/zod";
import { MAX_NAME_LENGTH, MAX_POSITION_LENGTH, nameSchema, positionSchema } from "@ppm/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ApiError, api, unwrap } from "../../lib/api";
import { type Me, meQuery } from "../../lib/me";
import { sessionQuery } from "../../lib/session";
import { Button } from "../ui/button";
import { ErrorText, Field, LABEL_CLASS } from "../ui/field";

const profileSchema = z.object({ name: nameSchema, position: positionSchema });
type ProfileInput = z.input<typeof profileSchema>;
type ProfileValues = z.output<typeof profileSchema>;

export function ProfileForm({ user }: { user: Me["user"] }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ProfileInput, unknown, ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: user.name, position: user.position ?? "" },
  });

  async function onSubmit(values: ProfileValues) {
    setSaved(false);
    try {
      await unwrap(api.api.me.$patch({ json: values }));
    } catch (error) {
      setError("root", {
        message: error instanceof ApiError ? error.message : t("common.unexpectedError"),
      });
      return;
    }
    setSaved(true);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: meQuery.queryKey }),
      queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey }),
    ]);
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit(onSubmit)}>
      <Field
        label={t("profile.nameLabel")}
        autoComplete="name"
        error={errors.name ? t("profile.nameInvalid", { max: MAX_NAME_LENGTH }) : undefined}
        {...register("name")}
      />
      <Field
        label={t("profile.positionLabel")}
        autoComplete="organization-title"
        error={
          errors.position ? t("profile.positionInvalid", { max: MAX_POSITION_LENGTH }) : undefined
        }
        {...register("position")}
      />
      <div className="flex flex-col gap-1.5">
        <span className={LABEL_CLASS}>{t("profile.emailLabel")}</span>
        <span className="text-sm break-all text-ink">{user.email}</span>
      </div>
      {errors.root?.message ? <ErrorText>{errors.root.message}</ErrorText> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" pending={isSubmitting}>
          {t("common.save")}
        </Button>
        {saved ? (
          <p role="status" className="text-sm text-muted">
            {t("common.saved")}
          </p>
        ) : null}
      </div>
    </form>
  );
}
