/**
 * Create a project (feature 003 FR-001, FR-002): a name, a key that never changes, and an optional
 * description. The key is suggested from the name until the person edits it.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import {
  MAX_PROJECT_NAME_LENGTH,
  projectDescriptionSchema,
  projectKeySchema,
  projectNameSchema,
} from "@ppm/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ApiError } from "../../lib/api";
import { createProject, projectKeys } from "../../lib/projects";
import { Button } from "../ui/button";
import { Dialog, DialogActions } from "../ui/dialog";
import { ErrorText, Field } from "../ui/field";

const schema = z.object({
  name: projectNameSchema,
  key: projectKeySchema,
  description: projectDescriptionSchema,
});
type Input = z.input<typeof schema>;
type Values = z.output<typeof schema>;

const MAX_SUGGESTED_KEY = 4;

/** "Customer Onboarding" → "CO"; "Onboarding" → "ONBO". Always a valid key, or "". */
export function suggestKey(name: string): string {
  const words = name.toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  const initials = words.map((w) => w[0]).join("");
  const raw = (initials.length >= 2 ? initials : (words[0] ?? "")).slice(0, MAX_SUGGESTED_KEY);
  const key = raw.replace(/^[0-9]+/, "");
  return key.length >= 2 ? key : "";
}

export function CreateProjectDialog({
  workspaceId,
  open,
  onOpenChange,
}: {
  workspaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [keyEdited, setKeyEdited] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Input, unknown, Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", key: "", description: "" },
  });
  const key = watch("key");

  async function submit(values: Values) {
    try {
      const created = await createProject(workspaceId, {
        name: values.name,
        key: values.key,
        ...(values.description ? { description: values.description } : {}),
      });
      await queryClient.invalidateQueries({ queryKey: projectKeys.all(workspaceId) });
      onOpenChange(false);
      reset();
      setKeyEdited(false);
      await navigate({
        to: "/workspace/$id/p/$key",
        params: { id: workspaceId, key: created.project.key },
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === "PROJECT_KEY_TAKEN") {
        setError("key", { type: "server", message: error.message });
      } else {
        setError("root", {
          message: error instanceof ApiError ? error.message : t("common.unexpectedError"),
        });
      }
    }
  }

  const name = register("name", {
    onChange: (e) => {
      if (!keyEdited) setValue("key", suggestKey(e.target.value));
    },
  });
  const keyField = register("key", {
    onChange: (e) => {
      setKeyEdited(true);
      setValue("key", e.target.value.toUpperCase());
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("projects.createTitle")}>
      <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit(submit)}>
        <Field
          label={t("projects.nameLabel")}
          autoComplete="off"
          maxLength={MAX_PROJECT_NAME_LENGTH}
          error={
            errors.name ? t("projects.nameInvalid", { max: MAX_PROJECT_NAME_LENGTH }) : undefined
          }
          {...name}
        />
        <Field
          label={t("projects.keyLabel")}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="font-mono uppercase"
          hint={`${t("projects.keyHint", { key: key || "KEY" })} ${t("projects.keyFixed")}`}
          error={
            errors.key
              ? errors.key.type === "server"
                ? errors.key.message
                : t("projects.keyInvalid")
              : undefined
          }
          {...keyField}
        />
        <Field
          label={t("projects.descriptionLabel")}
          autoComplete="off"
          {...register("description")}
        />
        {errors.root?.message ? <ErrorText>{errors.root.message}</ErrorText> : null}
        <DialogActions>
          <Button variant="secondary" disabled={isSubmitting} onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" pending={isSubmitting}>
            {t("projects.create")}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
