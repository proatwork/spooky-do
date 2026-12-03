import { MAX_COMPANY_DOMAINS } from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { EnforcementDialog } from "../../../../components/admin/EnforcementDialog";
import { Button } from "../../../../components/ui/button";
import { CONTROL_CLASS, ErrorText, LABEL_CLASS } from "../../../../components/ui/field";
import { PageHeader } from "../../../../components/ui/page-header";
import { ErrorState, Skeleton } from "../../../../components/ui/states";
import { ApiError } from "../../../../lib/api";
import {
  type DomainSettings,
  displayDomain,
  domainSettingsQuery,
  type EnforcementPreview,
  needsPreview,
  parseDomainList,
  previewEnforcement,
  saveDomainSettings,
} from "../../../../lib/domains";

/**
 * /settings/deployment/domains: the company domains and "Require company email domains" (spec User Story 5,
 * FR-020, FR-021a). Blocking anyone shows who first.
 */
export const Route = createFileRoute("/_app/settings/deployment/domains")({
  component: AdminDomainsPage,
});

function DomainsForm({ saved }: { saved: DomainSettings }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const textareaId = useId();
  const hintId = useId();
  const [text, setText] = useState(saved.companyDomains.map(displayDomain).join("\n"));
  const [require, setRequire] = useState(saved.requireCompanyDomains);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    result: EnforcementPreview;
    next: DomainSettings;
  } | null>(null);

  async function save(next: DomainSettings) {
    try {
      await saveDomainSettings(next);
    } catch (e) {
      throw new Error(e instanceof ApiError ? e.message : t("common.unexpectedError"));
    }
    setStatus(t("common.saved"));
    await queryClient.invalidateQueries({ queryKey: domainSettingsQuery.queryKey });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setStatus(null);
    const parsed = parseDomainList(text);
    if (!parsed.ok) {
      setError(
        parsed.problem === "tooMany"
          ? t("domains.tooMany", { max: MAX_COMPANY_DOMAINS })
          : t("domains.domainInvalid", { value: parsed.value }),
      );
      return;
    }
    if (require && parsed.domains.length === 0) {
      setError(t("domains.needDomains"));
      return;
    }
    const next = { companyDomains: parsed.domains, requireCompanyDomains: require };
    setBusy(true);
    try {
      if (needsPreview(saved, next)) {
        setPreview({ result: await previewEnforcement(next), next });
      } else {
        await save(next);
      }
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t("common.unexpectedError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="flex max-w-md flex-col gap-4" noValidate onSubmit={submit}>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={textareaId} className={LABEL_CLASS}>
          {t("domains.domainsLabel")}
        </label>
        <textarea
          id={textareaId}
          rows={4}
          aria-describedby={hintId}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={`${CONTROL_CLASS} font-mono`}
        />
        <p id={hintId} className="text-xs text-muted">
          {t("domains.domainsHint", { max: MAX_COMPANY_DOMAINS })}
        </p>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-accent"
          checked={require}
          onChange={(e) => setRequire(e.target.checked)}
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium text-ink">{t("domains.requireLabel")}</span>
          <span className="text-muted">{t("domains.requireHint")}</span>
        </span>
      </label>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {status ? (
        <p role="status" className="text-sm text-ink">
          {status}
        </p>
      ) : null}
      <Button type="submit" className="self-start" pending={busy}>
        {t("domains.save")}
      </Button>
      <EnforcementDialog
        preview={preview?.result ?? null}
        domains={preview?.next.companyDomains ?? []}
        onCancel={() => setPreview(null)}
        onConfirm={() => (preview ? save(preview.next) : Promise.resolve())}
      />
    </form>
  );
}

function AdminDomainsPage() {
  const { t } = useTranslation();
  const { data, isError, refetch, isFetching } = useQuery(domainSettingsQuery);
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t("domains.title")} description={t("domains.intro")} />
      {isError && !data ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => refetch()}
          retrying={isFetching}
        />
      ) : !data ? (
        <Skeleton rows={2} />
      ) : (
        <DomainsForm saved={data} />
      )}
    </div>
  );
}
