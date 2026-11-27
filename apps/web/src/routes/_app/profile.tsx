import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AvatarSection } from "../../components/profile/AvatarSection";
import { ConnectedAccounts } from "../../components/profile/ConnectedAccounts";
import { PasswordForm } from "../../components/profile/PasswordForm";
import { ProfileForm } from "../../components/profile/ProfileForm";
import { meQuery } from "../../lib/me";

/** /profile: name, position, avatar, password and connected accounts (FR-008b, FR-008a, FR-019). */
export const Route = createFileRoute("/_app/profile")({
  component: ProfilePage,
});

function ProfilePage() {
  const { t } = useTranslation();
  const { data: me, isError } = useQuery(meQuery);
  const [passwordChanged, setPasswordChanged] = useState(false);

  if (isError) return <p role="alert">{t("common.unexpectedError")}</p>;
  if (!me) return <p className="text-muted">{t("common.loading")}</p>;
  return (
    <div className="mx-auto flex max-w-md flex-col gap-8">
      <section className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">{t("profile.title")}</h1>
        <ProfileForm user={me.user} />
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">{t("profile.avatarTitle")}</h2>
        <AvatarSection user={me.user} />
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">{t("profile.passwordTitle")}</h2>
        {passwordChanged ? (
          <p role="status" className="text-sm">
            {t("password.changed")}
          </p>
        ) : null}
        <PasswordForm requireCurrent onChanged={() => setPasswordChanged(true)} />
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">{t("profile.accountsTitle")}</h2>
        <ConnectedAccounts />
      </section>
    </div>
  );
}
