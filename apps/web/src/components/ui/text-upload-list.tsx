/**
 * The files a text box is uploading (feature 008 User Story 2): "Uploading {name}…" while each
 * runs, its error with "Try again" when it fails, and, for the comment box, the stored files the
 * comment will hold, each with a way to leave it out.
 */
import { useTranslation } from "react-i18next";
import type { TextUploads } from "../../lib/text-uploads";
import { FileIcon, RemoveIcon } from "../icons";
import { Button } from "./button";
import { ErrorText } from "./field";

export function TextUploadList({
  uploads,
  showStored = false,
}: {
  uploads: TextUploads;
  /** Lists the stored files too: the comment box's drafts, which aren't shown anywhere else yet. */
  showStored?: boolean;
}) {
  const { t } = useTranslation();
  const stored = showStored ? uploads.done : [];
  if (uploads.pending.length === 0 && stored.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1.5" aria-label={t("files.uploads")}>
      {uploads.pending.map((u) => (
        <li key={u.key} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          {u.error ? (
            <>
              <ErrorText>{u.error}</ErrorText>
              <span className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => uploads.retry(u.key)}>
                  {t("files.retry")}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => uploads.dismiss(u.key)}>
                  {t("common.dismiss")}
                </Button>
              </span>
            </>
          ) : (
            <span role="status" className="truncate text-muted">
              {t("files.uploading", { name: u.file.name })}
            </span>
          )}
        </li>
      ))}
      {stored.map((f) => (
        <li key={f.id} className="flex items-center gap-2 text-sm text-ink">
          <FileIcon className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate">{f.name}</span>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t("files.removeNamed", { name: f.name })}
            onClick={() => uploads.forget(f.id)}
          >
            <RemoveIcon />
          </Button>
        </li>
      ))}
    </ul>
  );
}
