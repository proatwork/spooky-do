/**
 * Notification settings (feature 006 User Story 6, FR-022; feature 007 FR-011): one row per type
 * with "In the app" and "Email digest" columns, saved on toggle. Mentions and assignments are
 * always on in the app; every type can be turned off for email. An email switch whose type is
 * off in the app is unavailable. The email column shows only while the deployment sends email.
 */
import {
  type EmailSettingType,
  NOTIFICATION_SETTING_TYPES,
  type NotificationSettingType,
} from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { digestSettingsQuery } from "../../lib/email";
import {
  notificationSettingsQuery,
  updateEmailSettingOptimistically,
  updateSettingOptimistically,
} from "../../lib/notifications";
import { SettingsSection } from "../ui/settings-section";
import { ErrorState, Skeleton } from "../ui/states";
import { Switch } from "../ui/switch";

type Row =
  | { kind: "always"; label: "mentions" | "assignments"; email: EmailSettingType }
  | { kind: "type"; type: NotificationSettingType };

const ROWS: readonly Row[] = [
  { kind: "always", label: "mentions", email: "mention" },
  { kind: "always", label: "assignments", email: "assignment" },
  ...NOTIFICATION_SETTING_TYPES.map((type) => ({ kind: "type" as const, type })),
];

const CELL = "px-2 py-2 align-middle";

export function NotificationSettings() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const settings = useQuery(notificationSettingsQuery);
  const digest = useQuery(digestSettingsQuery);
  const showEmail = digest.data?.emailAvailable === true;
  const [error, setError] = useState<string | null>(null);

  const done = (p: Promise<void>) => {
    setError(null);
    p.then(
      () => setError(null),
      () => setError(t("notifications.saveFailed")),
    );
  };

  const data = settings.data;
  return (
    <SettingsSection
      title={t("notificationSettings.title")}
      description={
        showEmail
          ? `${t("notificationSettings.intro")} ${t("notificationSettings.emailIntro")}`
          : t("notificationSettings.intro")
      }
    >
      {data ? (
        <table className="w-full max-w-xl text-left text-sm text-ink">
          <caption className="sr-only">{t("notificationSettings.title")}</caption>
          <thead className="text-xs text-muted">
            <tr>
              <td className={CELL} />
              <th scope="col" className={`${CELL} font-medium`}>
                {t("notificationSettings.inApp")}
              </th>
              {showEmail ? (
                <th scope="col" className={`${CELL} font-medium`}>
                  {t("notificationSettings.emailDigest")}
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => {
              const name = t(
                `notificationSettings.${row.kind === "always" ? row.label : row.type}`,
              );
              const emailType: EmailSettingType = row.kind === "always" ? row.email : row.type;
              const offInApp = row.kind === "type" && !data[row.type];
              return (
                <tr key={name} className="border-t border-line">
                  <th scope="row" className={`${CELL} font-normal`}>
                    {name}
                  </th>
                  <td className={CELL}>
                    {row.kind === "always" ? (
                      <span className="text-xs text-muted">
                        {t("notificationSettings.alwaysOn")}
                      </span>
                    ) : (
                      <Switch
                        label={name}
                        hideLabel
                        checked={data[row.type]}
                        onCheckedChange={(on) =>
                          done(updateSettingOptimistically(queryClient, row.type, on))
                        }
                      />
                    )}
                  </td>
                  {showEmail ? (
                    <td className={CELL}>
                      <span className="inline-flex items-center gap-2">
                        <Switch
                          label={t("notificationSettings.emailSwitch", { type: name })}
                          hideLabel
                          checked={!offInApp && data.email[emailType]}
                          disabled={offInApp}
                          describedBy={offInApp ? `email-off-${emailType}` : undefined}
                          onCheckedChange={(on) =>
                            done(updateEmailSettingOptimistically(queryClient, emailType, on))
                          }
                        />
                        {offInApp ? (
                          <span id={`email-off-${emailType}`} className="text-xs text-muted">
                            {t("notificationSettings.offInApp")}
                          </span>
                        ) : null}
                      </span>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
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
