/**
 * A template in a list (feature 009 contracts/ui-contract.md "Workspace → Workflows", "Admin →
 * Workflows"): its name (linking to the editor), the "Default" and "Company" badges, how many
 * projects use it, and a strip of its columns, each with its icon and name.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Template } from "../../lib/workflows";
import { TintedIcon } from "./ColumnRow";

/** "Used by 4 projects", or for company templates "Used by 4 projects in 2 workspaces". */
export function useUsageLine() {
  const { t } = useTranslation();
  return (template: Template) => {
    const projects = t("workflows.projects", { count: template.usage.projects });
    return template.usage.workspaces === undefined
      ? t("workflows.usedBy", { projects })
      : t("workflows.usedByCompany", {
          projects,
          workspaces: t("workflows.workspaces", { count: template.usage.workspaces }),
        });
  };
}

export function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="rounded border border-line-strong px-1.5 text-xs font-medium text-ink">
      {children}
    </span>
  );
}

export function TemplateCard({
  template,
  name,
  isDefault,
  headingLevel,
  actions,
}: {
  template: Template;
  /** The name as a link to the template's editor. */
  name: ReactNode;
  /** Default for this view: the workspace's own, or the company's in Admin. */
  isDefault: boolean;
  /** 2 directly under a page's `h1` (Admin), 3 under a workspace's "Workflows" heading. */
  headingLevel: 2 | 3;
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  const usage = useUsageLine();
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-line bg-surface-raised px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Heading className="flex flex-wrap items-center gap-2 text-base font-semibold break-words text-ink">
            {name}
            {isDefault ? <Badge>{t("workflows.badgeDefault")}</Badge> : null}
            {template.scope === "company" ? <Badge>{t("workflows.badgeCompany")}</Badge> : null}
          </Heading>
          <p className="text-sm text-muted">{usage(template)}</p>
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      <ColumnStrip template={template} />
    </li>
  );
}

/** The template's columns in order, each with its icon and name (cards, the new project form). */
export function ColumnStrip({ template }: { template: Pick<Template, "name" | "columns"> }) {
  const { t } = useTranslation();
  return (
    <ul
      aria-label={t("workflows.columnsOf", { template: template.name })}
      className="flex flex-wrap gap-1.5"
    >
      {template.columns.map((column) => (
        <li
          key={column.id}
          className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-sunken px-2 py-0.5 text-xs text-ink"
        >
          <TintedIcon column={column} />
          {column.name}
        </li>
      ))}
    </ul>
  );
}
