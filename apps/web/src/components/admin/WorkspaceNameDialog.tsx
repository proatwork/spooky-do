/** Create a workspace, or rename one (FR-009). `NAME_TAKEN` shows next to the name. */
import { zodResolver } from "@hookform/resolvers/zod";
import { MAX_WORKSPACE_NAME_LENGTH, workspaceNameSchema } from "@ppm/shared";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ApiError } from "../../lib/api";
import { Button, type ButtonVariant } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Field } from "../ui/field";

const nameFormSchema = z.object({ name: workspaceNameSchema });
type NameInput = z.input<typeof nameFormSchema>;
type NameValues = z.output<typeof nameFormSchema>;

/** The name form on its own, e.g. inline on a workspace's settings page. */
export function NameForm({
  initialName,
  submitLabel,
  onSubmit,
  onCancel,
  submitVariant = "primary",
}: {
  initialName: string;
  submitLabel: string;
  /** Secondary where the page has other sections, such as a workspace's settings (FR-009). */
  submitVariant?: Extract<ButtonVariant, "primary" | "secondary">;
  /** Throws an ApiError to show next to the name. */
  onSubmit: (name: string) => Promise<void>;
  /** Shows a Cancel button when given. */
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<NameInput, unknown, NameValues>({
    resolver: zodResolver(nameFormSchema),
    defaultValues: { name: initialName },
  });

  async function submit(values: NameValues) {
    try {
      await onSubmit(values.name);
    } catch (error) {
      setError("name", {
        type: "server",
        message: error instanceof ApiError ? error.message : t("common.unexpectedError"),
      });
    }
  }

  const nameError = errors.name
    ? errors.name.type === "server"
      ? errors.name.message
      : t("adminWorkspaces.nameInvalid", { max: MAX_WORKSPACE_NAME_LENGTH })
    : undefined;

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit(submit)}>
      <Field
        label={t("adminWorkspaces.nameLabel")}
        autoComplete="off"
        error={nameError}
        {...register("name")}
      />
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel ? (
          <Button variant="secondary" disabled={isSubmitting} onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        ) : null}
        <Button type="submit" variant={submitVariant} pending={isSubmitting}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

export function WorkspaceNameDialog({
  open,
  onOpenChange,
  title,
  submitLabel,
  initialName = "",
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  submitLabel: string;
  initialName?: string;
  /** Throws an ApiError to show; resolves to close the dialog. */
  onSubmit: (name: string) => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title}>
      {open ? (
        <NameForm
          initialName={initialName}
          submitLabel={submitLabel}
          onCancel={() => onOpenChange(false)}
          onSubmit={async (name) => {
            await onSubmit(name);
            onOpenChange(false);
          }}
        />
      ) : null}
    </Dialog>
  );
}
