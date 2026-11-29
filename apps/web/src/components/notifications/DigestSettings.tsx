/**
 * Profile → Email digest (feature 007 User Story 3, contracts/ui-contract.md): Off, Daily or
 * Weekly, when the next one arrives, and the time zone it follows. Saved at once, optimistically.
 * While the deployment doesn't send email, the choice is shown greyed out with why.
 */
import type { DigestFrequency } from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type DigestPatch,
  digestDay,
  digestSettingsQuery,
  saveDigestOptimistically,
  timeZoneOptions,
} from "../../lib/email";
import { SegmentedControl } from "../ui/segmented-control";
import { Select } from "../ui/select";
import { SettingsSection } from "../ui/settings-section";
import { ErrorState, Skeleton } from "../ui/states";

export function DigestSettings() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const digest = useQuery(digestSettingsQuery);
  const [error, setError] = useState<string | null>(null);
  const data = digest.data;
  const zones = useMemo(() => timeZoneOptions(data?.timeZone ?? null), [data?.timeZone]);

  const save = (patch: DigestPatch) => {
    setError(null);
    saveDigestOptimistically(queryClient, patch).catch(() =>
      setError(t("notifications.saveFailed")),
    );
  };

  return (
    <SettingsSection title={t("digest.title")} description={t("digest.intro")}>
      {data ? (
        <div className="flex max-w-md flex-col gap-4">
          {!data.emailAvailable ? (
            <p
              id="digest-not-set-up"
              className="rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink"
            >
              {t("digest.notSetUp")}
            </p>
          ) : null}
          <SegmentedControl<DigestFrequency>
            label={t("digest.frequency")}
            value={data.frequency}
            onValueChange={(frequency) => save({ frequency })}
            disabled={!data.emailAvailable}
            describedBy={data.emailAvailable ? undefined : "digest-not-set-up"}
            options={[
              { value: "off", label: t("digest.off") },
              { value: "daily", label: t("digest.daily") },
              { value: "weekly", label: t("digest.weekly") },
            ]}
          />
          {data.emailAvailable ? (
            <p role="status" className="text-sm text-ink">
              {data.frequency === "off" || data.nextDigestAt === null
                ? t("digest.offNow")
                : t("digest.next", {
                    day: digestDay(data.nextDigestAt, data.timeZone, i18n.language),
                  })}
            </p>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <Select
              label={t("digest.timeZone")}
              value={data.timeZone ?? "UTC"}
              onChange={(e) => save({ timeZone: e.target.value })}
              aria-describedby="digest-time-zone-hint"
            >
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </Select>
            <p id="digest-time-zone-hint" className="text-xs text-muted">
              {t("digest.timeZoneHint")}
            </p>
          </div>
        </div>
      ) : digest.isError ? (
        <ErrorState
          message={t("digest.loadFailed")}
          onRetry={() => digest.refetch()}
          retrying={digest.isFetching}
        />
      ) : (
        <Skeleton rows={2} />
      )}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </SettingsSection>
  );
}
