import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DigestSettings } from "../../../components/notifications/DigestSettings";
import { NotificationSettings } from "../../../components/notifications/NotificationSettings";
import { AppearanceSection } from "../../../components/profile/AppearanceSection";
import { AvatarSection } from "../../../components/profile/AvatarSection";
import { ConnectedAccounts } from "../../../components/profile/ConnectedAccounts";
import { ConnectedApps } from "../../../components/profile/ConnectedApps";
import { PasswordForm } from "../../../components/profile/PasswordForm";
import { ProfileForm } from "../../../components/profile/ProfileForm";
import { PageHeader } from "../../../components/ui/page-header";
import { SettingsSection } from "../../../components/ui/settings-section";
import { ErrorState, Skeleton } from "../../../components/ui/states";
import { meQuery } from "../../../lib/me";

/**
 * /settings/account: appearance, name, position, avatar, password and connected accounts (FR-008b,
 * FR-008a, FR-019; feature 002 FR-010, FR-016). Appearance comes first.
 */
export const Route = createFileRoute("/_app/settings/account")({
  component: ProfilePage,
});

function ProfilePage() {
  const { t } = useTranslation();
  const { data: me, isError, refetch, isFetching } = useQuery(meQuery);
  const [passwordChanged, setPasswordChanged] = useState(false);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t("profile.title")} />
      {isError && !me ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => refetch()}
          retrying={isFetching}
        />
      ) : !me ? (
        <Skeleton rows={4} />
      ) : (
        <div className="flex flex-col">
          <AppearanceSection />
          <NotificationSettings />
          <DigestSettings />
          <SettingsSection title={t("profile.detailsTitle")}>
            <div className="max-w-md">
              <ProfileForm user={me.user} />
            </div>
          </SettingsSection>
          <SettingsSection title={t("profile.avatarTitle")}>
            <AvatarSection user={me.user} />
          </SettingsSection>
          <SettingsSection title={t("profile.passwordTitle")}>
            <div className="flex max-w-md flex-col gap-4">
              {passwordChanged ? (
                <p role="status" className="text-sm text-ink">
                  {t("password.changed")}
                </p>
              ) : null}
              <PasswordForm
                requireCurrent
                submitVariant="secondary"
                onChanged={() => setPasswordChanged(true)}
              />
            </div>
          </SettingsSection>
          <SettingsSection
            title={t("profile.accountsTitle")}
            description={t("profile.accountsIntro")}
          >
            <ConnectedAccounts />
          </SettingsSection>
          <SettingsSection title={t("profile.appsTitle")} description={t("profile.appsIntro")}>
            <ConnectedApps />
          </SettingsSection>
        </div>
      )}
    </div>
  );
}
