/**
 * What every installation has since feature 012: its status (Active, or Disabled with why),
 * "Turn off" / "Turn on", "Send test event" with the result inline, "Regenerate secret" for
 * generated fields, and the one-time view of a generated secret. Admins of a workspace that
 * isn't archived act; other admins see the status.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { writeClipboard } from "../../lib/clipboard";
import {
  answerText,
  type DisabledReason,
  type GeneratedSecrets,
  type Installation,
  type Plugin,
  pluginKeys,
  regenerateSecret,
  sendTestEvent,
  setInstallationEnabled,
  useEventWords,
} from "../../lib/plugins";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { Dialog, DialogActions } from "../ui/dialog";
import { CONTROL_CLASS, ErrorText, LABEL_CLASS } from "../ui/field";
import { Select } from "../ui/select";

const NOTICE_CLASS = "rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink";

export function useReasonText(): (reason: DisabledReason) => string {
  const { t } = useTranslation();
  return (reason) =>
    ({
      failures: t("plugins.disabledReason.failures"),
      creator_left: t("plugins.disabledReason.creatorLeft"),
      admin: t("plugins.disabledReason.admin"),
    })[reason];
}

/** "Active" or "Disabled", as a badge. */
export function StatusBadge({ installation }: { installation: Installation }) {
  const { t } = useTranslation();
  const active = installation.status === "active";
  return (
    <span
      className={`rounded border px-1.5 text-xs ${active ? "border-line-strong text-ink" : "border-danger font-medium text-danger"}`}
    >
      {active ? t("plugins.status.active") : t("plugins.status.disabled")}
    </span>
  );
}

/** The generated secrets, shown once with a copy button each (012 R6). */
export function SecretOnceDialog({
  secrets,
  plugin,
  onClose,
}: {
  secrets: GeneratedSecrets | null;
  plugin: Plugin | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const entries = Object.entries(secrets ?? {});
  const label = (key: string) => plugin?.settings.find((f) => f.key === key)?.label ?? key;
  return (
    <Dialog
      open={entries.length > 0}
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={entries.length === 1 ? label(entries[0]?.[0] ?? "") : t("plugins.secret.title")}
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm font-medium text-ink">{t("plugins.secret.once")}</p>
        {entries.map(([key, value]) => (
          <SecretValue key={key} label={label(key)} value={value} />
        ))}
        <DialogActions>
          <Button onClick={onClose}>{t("plugins.secret.done")}</Button>
        </DialogActions>
      </div>
    </Dialog>
  );
}

function SecretValue({ label, value }: { label: string; value: string }) {
  const { t } = useTranslation();
  const inputId = useId();
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (await writeClipboard(value)) {
      setCopied(true);
      return;
    }
    // No clipboard access: select the text for a manual copy.
    const input = document.getElementById(inputId);
    if (input instanceof HTMLInputElement) input.select();
  }
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className={LABEL_CLASS}>
        {label}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={inputId}
          readOnly
          value={value}
          onFocus={(e) => e.target.select()}
          className={`${CONTROL_CLASS} min-w-0 flex-1 basis-48 font-mono text-xs`}
        />
        <Button variant="secondary" onClick={copy}>
          {copied ? t("plugins.secret.copied") : t("plugins.secret.copy")}
        </Button>
      </div>
    </div>
  );
}

/** Picks one of the installation's events and sends it as a test; the answer shows inline. */
function TestEventDialog({
  open,
  onOpenChange,
  workspaceId,
  installation,
  events,
  name,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  installation: Installation;
  events: readonly string[];
  name: string;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const eventWord = useEventWords();
  const [event, setEvent] = useState(events[0] ?? "");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function send() {
    setBusy(true);
    setResult(null);
    try {
      const { delivery } = await sendTestEvent(workspaceId, installation.id, event);
      const answer =
        answerText(delivery.lastAnswer) ??
        (delivery.lastStatus === null ? t("plugins.test.noAnswer") : String(delivery.lastStatus));
      setResult(
        delivery.status === "delivered"
          ? { ok: true, text: t("plugins.test.delivered", { answer }) }
          : { ok: false, text: t("plugins.test.failed", { answer }) },
      );
    } catch (e) {
      setResult({
        ok: false,
        text: e instanceof ApiError ? e.message : t("common.unexpectedError"),
      });
    } finally {
      setBusy(false);
      // The log has a new entry.
      await queryClient.invalidateQueries({ queryKey: pluginKeys.all(workspaceId) });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("plugins.test.title", { name })}>
      <div className="flex flex-col gap-4">
        <Select
          label={t("plugins.test.event")}
          value={event}
          onChange={(e) => setEvent(e.target.value)}
        >
          {events.map((e) => (
            <option key={e} value={e}>
              {eventWord(e)}
            </option>
          ))}
        </Select>
        <p
          role="status"
          className={`text-sm empty:hidden ${result && !result.ok ? "font-medium text-danger" : "text-ink"}`}
        >
          {result?.text ?? ""}
        </p>
        <DialogActions>
          <Button variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
          <Button pending={busy} disabled={!event} onClick={send}>
            {t("plugins.test.send")}
          </Button>
        </DialogActions>
      </div>
    </Dialog>
  );
}

export function InstallationControls({
  workspaceId,
  plugin,
  installation,
  name,
  canManage,
}: {
  workspaceId: string;
  plugin: Plugin | undefined;
  installation: Installation;
  /** The installation's name, for labels. */
  name: string;
  /** Admins of a workspace that isn't archived. */
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const reasonText = useReasonText();
  const [toggling, setToggling] = useState(false);
  const [testing, setTesting] = useState(false);
  const [regenerating, setRegenerating] = useState<string | null>(null);
  const [secrets, setSecrets] = useState<GeneratedSecrets | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = installation.status === "active";
  const available = plugin?.available === true;
  const generated = (plugin?.settings ?? []).filter((f) => f.generated);
  const events = installation.events ?? (plugin?.events ?? []).map((e) => e.name);
  const refresh = () => queryClient.invalidateQueries({ queryKey: pluginKeys.all(workspaceId) });

  async function toggle() {
    setToggling(true);
    setError(null);
    try {
      await setInstallationEnabled(workspaceId, installation.id, !active);
      await refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("common.unexpectedError"));
    } finally {
      setToggling(false);
    }
  }

  return (
    <>
      {installation.disabledReason ? (
        <p role="status" className={NOTICE_CLASS}>
          {reasonText(installation.disabledReason)}
        </p>
      ) : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
      {canManage ? (
        <div className="flex flex-wrap gap-2">
          {active || available ? (
            <Button
              variant="secondary"
              aria-label={
                active ? t("plugins.turnOffOf", { name }) : t("plugins.turnOnOf", { name })
              }
              pending={toggling}
              onClick={toggle}
            >
              {active ? t("plugins.turnOff") : t("plugins.turnOn")}
            </Button>
          ) : null}
          {available && events.length > 0 ? (
            <Button
              variant="secondary"
              aria-label={t("plugins.test.sendOf", { name })}
              onClick={() => setTesting(true)}
            >
              {t("plugins.test.send")}
            </Button>
          ) : null}
          {available
            ? generated.map((f) => (
                <Button
                  key={f.key}
                  variant="secondary"
                  aria-label={t("plugins.secret.regenerateOf", { name, field: f.label })}
                  onClick={() => setRegenerating(f.key)}
                >
                  {t("plugins.secret.regenerate")}
                </Button>
              ))
            : null}
        </div>
      ) : null}
      {canManage && testing ? (
        <TestEventDialog
          open={testing}
          onOpenChange={setTesting}
          workspaceId={workspaceId}
          installation={installation}
          events={events}
          name={name}
        />
      ) : null}
      {canManage ? (
        <ConfirmDialog
          open={regenerating !== null}
          onOpenChange={(open) => (open ? undefined : setRegenerating(null))}
          title={t("plugins.secret.regenerateTitle", { name })}
          message={t("plugins.secret.regenerateConfirm")}
          confirmLabel={t("plugins.secret.regenerate")}
          onConfirm={async () => {
            try {
              const out = await regenerateSecret(
                workspaceId,
                installation.id,
                regenerating as string,
              );
              await refresh();
              setSecrets(out.secrets);
            } catch (e) {
              throw new Error(e instanceof ApiError ? e.message : t("common.unexpectedError"));
            }
          }}
        />
      ) : null}
      <SecretOnceDialog secrets={secrets} plugin={plugin} onClose={() => setSecrets(null)} />
    </>
  );
}
