/**
 * Notification settings (feature 006 User Story 6, FR-022): one switch per update type, saved on
 * toggle; mentions and assignments are always on.
 */
import { NOTIFICATION_SETTING_TYPES, type NotificationSettingType } from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { notificationSettingsQuery, updateSettingOptimistically } from "../../lib/notifications";
import { SettingsSection } from "../ui/settings-section";
import { ErrorState, Skeleton } from "../ui/states";
import { Switch } from "../ui/switch";

export function NotificationSettings() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const settings = useQuery(notificationSettingsQuery);
  const [error, setError] = useState<string | null>(null);

  const toggle = (type: NotificationSettingType, on: boolean) => {
    setError(null);
    updateSettingOptimistically(queryClient, type, on).then(
      () => setError(null),
      () => setError(t("notifications.saveFailed")),
    );
  };

  return (
    <SettingsSection
      title={t("notificationSettings.title")}
      description={t("notificationSettings.intro")}
    >
      {settings.data ? (
        <ul className="flex flex-col gap-3">
          {(["mentions", "assignments"] as const).map((k) => (
            <li key={k} className="flex items-center justify-between gap-3 text-sm text-ink">
              {t(`notificationSettings.${k}`)}
              <span className="text-xs text-muted">{t("notificationSettings.alwaysOn")}</span>
            </li>
          ))}
          {NOTIFICATION_SETTING_TYPES.map((type) => (
            <li key={type}>
              <Switch
                label={t(`notificationSettings.${type}`)}
                checked={settings.data[type]}
                onCheckedChange={(on) => toggle(type, on)}
              />
            </li>
          ))}
        </ul>
      ) : settings.isError ? (
        <ErrorState
          message={t("notificationSettings.loadFailed")}
          onRetry={() => settings.refetch()}
          retrying={settings.isFetching}
        />
      ) : (
        <Skeleton rows={3} />
      )}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </SettingsSection>
  );
}
