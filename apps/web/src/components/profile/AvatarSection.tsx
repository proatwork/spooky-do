/** Change or remove the avatar (FR-008b), reusing the claim form's cropper. */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { deleteAvatar, uploadAvatar } from "../../lib/avatar";
import { type Me, meQuery } from "../../lib/me";
import { sessionQuery } from "../../lib/session";
import { AvatarField, useAvatarSelection } from "../AvatarField";
import { UserAvatar } from "../UserAvatar";
import { Button } from "../ui/button";
import { ErrorText } from "../ui/field";

const PREVIEW_SIZE_PX = 64;

export function AvatarSection({ user }: { user: Me["user"] }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const avatar = useAvatarSelection();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      avatar.reset();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: meQuery.queryKey }),
        queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey }),
      ]);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("common.unexpectedError"));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const blob = await avatar.prepare();
    if (blob && blob !== "invalid") await run(() => uploadAvatar(blob));
  }

  return (
    <div className="flex flex-col gap-4">
      <UserAvatar name={user.name} image={user.image} size={PREVIEW_SIZE_PX} />
      <AvatarField label={t("profile.avatarLabel")} {...avatar.fieldProps} />
      {error ? <ErrorText>{error}</ErrorText> : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" pending={busy} disabled={!avatar.avatar} onClick={save}>
          {t("profile.uploadAvatar")}
        </Button>
        {user.image ? (
          <Button variant="secondary" disabled={busy} onClick={() => run(deleteAvatar)}>
            {t("profile.removeAvatar")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
