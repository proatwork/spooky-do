/** Onboarding step 1: create the first workspace (FR-003a). NAME_TAKEN shows inline. */
import { zodResolver } from "@hookform/resolvers/zod";
import { MAX_WORKSPACE_NAME_LENGTH, workspaceNameSchema } from "@ppm/shared";
import { useQueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ApiError, api, unwrap } from "../../lib/api";
import { meQuery } from "../../lib/me";
import { Button } from "../ui/button";
import { Field } from "../ui/field";

const workspaceSchema = z.object({ name: workspaceNameSchema });
type WorkspaceInput = z.input<typeof workspaceSchema>;
type WorkspaceValues = z.output<typeof workspaceSchema>;
type CreatedWorkspace = InferResponseType<typeof api.api.workspaces.$post, 201>;

/** `onNext` gets the created workspace's id, or nothing when the step was skipped. */
export function WorkspaceStep({ onNext }: { onNext: (workspaceId?: string) => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<WorkspaceInput, unknown, WorkspaceValues>({
    resolver: zodResolver(workspaceSchema),
  });

  async function onSubmit(values: WorkspaceValues) {
    let workspaceId: string;
    try {
      const created = await unwrap<CreatedWorkspace>(api.api.workspaces.$post({ json: values }));
      workspaceId = created.workspace.id;
    } catch (error) {
      setError("name", {
        type: "server",
        message: error instanceof ApiError ? error.message : t("onboarding.unexpectedError"),
      });
      return;
    }
    // The header's switcher and "/" read the workspaces from GET /me.
    void queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
    onNext(workspaceId);
  }

  const nameError = errors.name
    ? errors.name.type === "server"
      ? errors.name.message
      : t("onboarding.workspaceNameInvalid", { max: MAX_WORKSPACE_NAME_LENGTH })
    : undefined;

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit(onSubmit)}>
      <h1 className="text-xl font-semibold text-ink">{t("onboarding.workspaceStep")}</h1>
      <Field
        label={t("onboarding.workspaceNameLabel")}
        autoComplete="off"
        error={nameError}
        {...register("name")}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" pending={isSubmitting}>
          {t("onboarding.create")}
        </Button>
        <Button variant="ghost" disabled={isSubmitting} onClick={() => onNext()}>
          {t("common.skip")}
        </Button>
      </div>
    </form>
  );
}
