/**
 * Loading, empty and error states (feature 002 FR-012, FR-013): placeholder rows where content
 * will appear, 001's empty wording with the next step, and the error sentence with "Try again".
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./button";

/** Placeholder rows for a loading list. Hidden from screen readers, which hear `label` instead. */
export function Skeleton({ rows = 3, label }: { rows?: number; label?: string }) {
  const { t } = useTranslation();
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-2">
      <span className="sr-only">{label ?? t("common.loading")}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholder rows have no identity.
          key={i}
          aria-hidden="true"
          data-skeleton=""
          className="h-12 animate-pulse rounded-md border border-line bg-surface-raised"
        />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  titleAs: Title = "p",
  children,
  action,
}: {
  title?: ReactNode;
  /** `h2` when the empty state is a section of the page with its own heading. */
  titleAs?: "p" | "h2";
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-line-strong px-6 py-8">
      {title ? <Title className="text-base font-semibold text-ink">{title}</Title> : null}
      {children ? <div className="max-w-[70ch] text-sm text-muted">{children}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/** The error sentence, plus "Try again" when the read can be retried. */
export function ErrorState({
  message,
  onRetry,
  retrying = false,
}: {
  message: ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border border-danger px-4 py-4">
      <p role="alert" className="text-sm text-danger">
        {message}
      </p>
      {onRetry ? (
        <Button variant="secondary" size="sm" pending={retrying} onClick={onRetry}>
          {t("common.tryAgain")}
        </Button>
      ) : null}
    </div>
  );
}
