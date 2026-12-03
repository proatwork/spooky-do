import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { type FormEvent, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../../components/ui/button";
import { ErrorText, Field } from "../../../../components/ui/field";
import { PageHeader } from "../../../../components/ui/page-header";
import { RadioCards } from "../../../../components/ui/radio-cards";
import { SettingsSection } from "../../../../components/ui/settings-section";
import { ErrorState, Skeleton } from "../../../../components/ui/states";
import { ApiError } from "../../../../lib/api";
import { formatBytes, formatDateTime } from "../../../../lib/format";
import {
  type BucketFields,
  GB,
  MB,
  type StorageSettings,
  type StorageTest,
  saveStorage,
  storageSettingsQuery,
  testStorage,
} from "../../../../lib/storage";

/**
 * /settings/deployment/files: where new files go, a bucket's "Test connection", replaced buckets, and the
 * built-in limits (feature 008 User Story 8, FR-025, FR-026). Deployment admins only.
 */
export const Route = createFileRoute("/_app/settings/deployment/files")({
  component: AdminFilesPage,
});

type Message = { text: string; error: boolean };

function Notice({ message }: { message: Message | null }) {
  if (!message) return null;
  if (message.error) return <ErrorText>{message.text}</ErrorText>;
  return (
    <p role="status" className="text-sm text-ink">
      {message.text}
    </p>
  );
}

/** What "Test connection" says (spec Communication "Test", "Test failed"). */
function useTestMessage() {
  const { t } = useTranslation();
  return (result: StorageTest): Message => {
    if (result.ok) return { text: t("storage.testOk"), error: false };
    switch (result.step) {
      case "write":
        return { text: t("storage.testWrite"), error: true };
      case "read":
        return { text: t("storage.testRead"), error: true };
      case "delete":
        return { text: t("storage.testDelete"), error: true };
      case "cors":
        return { text: t("storage.testCors", { origin: window.location.origin }), error: true };
      default:
        return { text: t("storage.testAuth"), error: true };
    }
  };
}

const EMPTY_BUCKET: BucketFields = {
  endpoint: "",
  region: "",
  bucket: "",
  accessKeyId: "",
  secretAccessKey: "",
};

function LocationSection({ settings }: { settings: StorageSettings }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const testMessage = useTestMessage();
  const current = settings.location;
  const [kind, setKind] = useState<"builtin" | "s3">(current.kind);
  const [fields, setFields] = useState<BucketFields>(
    current.kind === "s3"
      ? {
          endpoint: current.endpoint,
          region: current.region,
          bucket: current.bucket,
          accessKeyId: current.accessKeyId,
          secretAccessKey: "",
        }
      : EMPTY_BUCKET,
  );
  /** Save waits for a passing test of exactly these fields (US8 scenario 3). */
  const [passed, setPassed] = useState<BucketFields | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  /** The latest test's number: an older test that answers late is ignored. */
  const testRun = useRef(0);
  const saveHintId = useId();
  const tested = passed !== null && JSON.stringify(passed) === JSON.stringify(fields);
  const complete = Object.values(fields).every((v) => v.trim() !== "");
  const changed = kind !== current.kind || kind === "s3";

  const edit = (key: keyof BucketFields) => (e: { target: { value: string } }) => {
    testRun.current++;
    setFields((f) => ({ ...f, [key]: e.target.value }));
    setMessage(null);
  };

  async function runTest() {
    const run = ++testRun.current;
    setBusy("test");
    setMessage(null);
    try {
      const result = await testStorage(fields);
      if (run !== testRun.current) return;
      setMessage(testMessage(result));
      setPassed(result.ok ? fields : null);
    } catch (e) {
      if (run !== testRun.current) return;
      setMessage({
        text: e instanceof ApiError && e.message ? e.message : t("common.unexpectedError"),
        error: true,
      });
    } finally {
      setBusy(null);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy("save");
    setMessage(null);
    try {
      const next = await saveStorage({
        location: kind === "s3" ? { kind: "s3", ...fields } : { kind: "builtin" },
        maxFileBytes: settings.maxFileBytes,
        workspaceQuotaBytes: settings.workspaceQuotaBytes,
      });
      queryClient.setQueryData(storageSettingsQuery.queryKey, next);
      setMessage({ text: t("common.saved"), error: false });
      setFields((f) => ({ ...f, secretAccessKey: "" }));
      setPassed(null);
    } catch (e) {
      setMessage({
        text: e instanceof ApiError && e.message ? e.message : t("common.unexpectedError"),
        error: true,
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <SettingsSection title={t("storage.locationTitle")} description={t("storage.locationIntro")}>
      <CurrentLocation settings={settings} />
      <form className="flex max-w-lg flex-col gap-4" noValidate onSubmit={save}>
        <RadioCards
          label={t("storage.locationLabel")}
          value={kind}
          onValueChange={(v) => {
            setKind(v);
            setMessage(null);
          }}
          options={[
            { value: "builtin", label: t("storage.builtin") },
            { value: "s3", label: t("storage.connect") },
          ]}
        />
        {kind === "s3" ? (
          <>
            <Field
              label={t("storage.endpoint")}
              value={fields.endpoint}
              onChange={edit("endpoint")}
              placeholder="https://s3.eu-central-1.amazonaws.com"
              hint={t("storage.endpointHint")}
            />
            <Field label={t("storage.region")} value={fields.region} onChange={edit("region")} />
            <Field label={t("storage.bucket")} value={fields.bucket} onChange={edit("bucket")} />
            <Field
              label={t("storage.accessKeyId")}
              value={fields.accessKeyId}
              onChange={edit("accessKeyId")}
              autoComplete="off"
            />
            <Field
              label={t("storage.secretAccessKey")}
              type="password"
              value={fields.secretAccessKey}
              onChange={edit("secretAccessKey")}
              autoComplete="new-password"
              hint={current.kind === "s3" ? t("storage.secretHint") : undefined}
            />
            <div>
              <Button
                variant="secondary"
                pending={busy === "test"}
                disabled={!complete || busy !== null}
                onClick={() => void runTest()}
              >
                {t("storage.test")}
              </Button>
            </div>
          </>
        ) : null}
        <Notice message={message} />
        <div>
          <Button
            type="submit"
            pending={busy === "save"}
            disabled={!changed || busy !== null || (kind === "s3" && !tested)}
            aria-describedby={kind === "s3" && !tested ? saveHintId : undefined}
          >
            {t("storage.save")}
          </Button>
          {kind === "s3" && !tested ? (
            <p id={saveHintId} className="mt-1 text-xs text-muted">
              {t("storage.testFirst")}
            </p>
          ) : null}
        </div>
      </form>
      {settings.previous.length > 0 ? (
        <ul className="flex flex-col gap-1 text-sm text-ink">
          {settings.previous.map((p) => (
            <li key={p.id} className="flex flex-col">
              <span>{t("storage.previous", { count: p.files })}</span>
              <span className="truncate text-xs text-muted">
                {p.endpoint} · {p.bucket}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </SettingsSection>
  );
}

function CurrentLocation({ settings }: { settings: StorageSettings }) {
  const { t } = useTranslation();
  const location = settings.location;
  const holds = t("storage.holds", {
    count: settings.holds.files,
    size: formatBytes(settings.holds.bytes),
  });
  return (
    <div role="status" className="flex flex-col gap-1 text-sm text-ink">
      <p>
        <span className="font-medium">
          {location.kind === "s3"
            ? t("storage.currentBucket", { bucket: location.bucket })
            : t("storage.builtin")}
        </span>{" "}
        <span className="text-muted">{holds}</span>
      </p>
      {location.kind === "s3" ? (
        <p className="truncate text-xs text-muted">{location.endpoint}</p>
      ) : null}
      {location.kind === "s3" && location.lastError ? (
        <p className="rounded-md border border-line bg-notice px-3 py-2">
          {location.lastError.refused
            ? t("storage.keysRefused")
            : t("storage.lastError", {
                date: formatDateTime(location.lastError.at),
                message: location.lastError.message,
              })}
        </p>
      ) : null}
    </div>
  );
}

function LimitsSection({ settings }: { settings: StorageSettings }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [file, setFile] = useState(String(settings.maxFileBytes / MB));
  const [quota, setQuota] = useState(String(settings.workspaceQuotaBytes / GB));
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    const maxFileBytes = Math.round(Number(file) * MB);
    const workspaceQuotaBytes = Math.round(Number(quota) * GB);
    if (
      !(maxFileBytes >= 1 && maxFileBytes <= 100 * MB) ||
      !(Number.isSafeInteger(workspaceQuotaBytes) && workspaceQuotaBytes >= 1)
    ) {
      setMessage({ text: t("storage.limitsInvalid"), error: true });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const next = await saveStorage({ maxFileBytes, workspaceQuotaBytes });
      queryClient.setQueryData(storageSettingsQuery.queryKey, next);
      setMessage({ text: t("common.saved"), error: false });
    } catch (e) {
      setMessage({
        text: e instanceof ApiError && e.message ? e.message : t("common.unexpectedError"),
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection title={t("storage.limitsTitle")} description={t("storage.limitsIntro")}>
      <form className="flex max-w-xs flex-col gap-4" noValidate onSubmit={save}>
        <Field
          label={t("storage.largestFile")}
          type="number"
          min={1}
          max={100}
          step="any"
          inputMode="decimal"
          value={file}
          onChange={(e) => setFile(e.target.value)}
          hint={t("storage.largestFileHint")}
        />
        <Field
          label={t("storage.perWorkspace")}
          type="number"
          min={0.001}
          step="any"
          inputMode="decimal"
          value={quota}
          onChange={(e) => setQuota(e.target.value)}
          hint={t("storage.perWorkspaceHint")}
        />
        <Notice message={message} />
        <div>
          <Button type="submit" pending={busy}>
            {t("storage.saveLimits")}
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}

function AdminFilesPage() {
  const { t } = useTranslation();
  const { data, isError, refetch, isFetching } = useQuery(storageSettingsQuery);
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t("storage.title")} description={t("storage.intro")} />
      {isError && !data ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => refetch()}
          retrying={isFetching}
        />
      ) : !data ? (
        <Skeleton rows={3} />
      ) : (
        <div>
          <LocationSection settings={data} />
          <LimitsSection settings={data} />
        </div>
      )}
    </div>
  );
}
