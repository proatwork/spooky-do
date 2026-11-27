/**
 * Invite someone by email with a role (spec User Story 3 scenario 2, FR-010). With email set
 * up the invitation is emailed; without it the admin gets a link to send themselves.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { emailSchema, type WorkspaceRole, workspaceRoleSchema } from "@ppm/shared";
import { useQueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ApiError, api, unwrap } from "../lib/api";
import { workspaceKeys } from "../lib/workspaces";
import { InviteLinkNotice } from "./InviteLinkNotice";
import { RoleSelect } from "./RoleSelect";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { Field } from "./ui/field";

/** Most invitees work in the workspace; Admin and Viewer are deliberate choices. */
export const DEFAULT_INVITE_ROLE: WorkspaceRole = "member";

type InviteResult = InferResponseType<
  (typeof api.api.workspaces)[":id"]["invitations"]["$post"],
  201
>;

/** Server error codes about the email itself, shown next to the email field. */
const EMAIL_ERROR_CODES = new Set(["ALREADY_MEMBER", "DOMAIN_NOT_ALLOWED", "VALIDATION_FAILED"]);

const inviteSchema = z.object({ email: emailSchema, role: workspaceRoleSchema });
type InviteInput = z.input<typeof inviteSchema>;
type InviteValues = z.output<typeof inviteSchema>;

function InviteResultView({ result, onAnother }: { result: InviteResult; onAnother: () => void }) {
  const { t } = useTranslation();
  const { invitation, link } = result;
  return (
    <div className="flex flex-col gap-3">
      {link ? (
        <InviteLinkNotice email={invitation.email} expiresAt={invitation.expiresAt} link={link} />
      ) : (
        <p role="status" className="text-sm">
          {t("invite.sent", { email: invitation.email })}
        </p>
      )}
      <Button variant="secondary" className="self-start" onClick={onAnother}>
        {t("invite.another")}
      </Button>
    </div>
  );
}

export function InviteForm({
  workspaceId,
  onInvited,
}: {
  workspaceId: string;
  onInvited?: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [result, setResult] = useState<InviteResult | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<InviteInput, unknown, InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: "", role: DEFAULT_INVITE_ROLE },
  });

  async function onSubmit(values: InviteValues) {
    try {
      const created = await unwrap<InviteResult>(
        api.api.workspaces[":id"].invitations.$post({ param: { id: workspaceId }, json: values }),
      );
      setResult(created);
    } catch (error) {
      if (!(error instanceof ApiError)) {
        setError("root", { message: t("common.unexpectedError") });
        return;
      }
      const field = EMAIL_ERROR_CODES.has(error.code) ? "email" : "root";
      setError(field, { type: "server", message: error.message });
      return;
    }
    void queryClient.invalidateQueries({ queryKey: workspaceKeys.invitations(workspaceId) });
    onInvited?.();
  }

  if (result) {
    return (
      <InviteResultView
        result={result}
        onAnother={() => {
          reset();
          setResult(null);
        }}
      />
    );
  }

  const emailError = errors.email
    ? errors.email.type === "server"
      ? errors.email.message
      : t("invite.emailInvalid")
    : undefined;

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit(onSubmit)}>
      <Field
        label={t("invite.emailLabel")}
        type="email"
        autoComplete="off"
        error={emailError}
        {...register("email")}
      />
      <Controller
        control={control}
        name="role"
        render={({ field }) => (
          <RoleSelect label={t("invite.roleLabel")} value={field.value} onChange={field.onChange} />
        )}
      />
      {errors.root ? (
        <p role="alert" className="text-sm text-danger">
          {errors.root.message}
        </p>
      ) : null}
      <Button type="submit" className="self-start" disabled={isSubmitting}>
        {t("invite.submit")}
      </Button>
    </form>
  );
}

export function InviteDialog({
  open,
  onOpenChange,
  workspaceId,
  workspaceName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  workspaceName: string;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("invite.title", { workspace: workspaceName })}
    >
      {/* Remounted on each open, so a finished invitation doesn't linger. */}
      {open ? <InviteForm workspaceId={workspaceId} /> : null}
      <div className="mt-4 flex justify-end">
        <Button variant="ghost" onClick={() => onOpenChange(false)}>
          {t("common.close")}
        </Button>
      </div>
    </Dialog>
  );
}
