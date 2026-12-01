/**
 * A task's Files section (feature 008 User Story 1, FR-001–FR-008): the task's own files, then
 * "In comments" for the rest, so one place shows everything about the task. Members and Admins
 * attach with the button or by dropping files on the section; each file uploads on its own, with
 * its progress and its own error. Images show a preview; every other file only downloads.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type DragEvent, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import {
  type Attachment,
  attachmentKeys,
  contentUrl,
  removeFile,
  taskFilesQuery,
  uploadFile,
} from "../../lib/attachments";
import { formatBytes } from "../../lib/format";
import { meQuery } from "../../lib/me";
import { AttachIcon, DownloadIcon, FileIcon, RemoveIcon } from "../icons";
import { Button, buttonClass } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { ErrorText } from "../ui/field";
import { ErrorState, Skeleton } from "../ui/states";

interface Upload {
  key: string;
  file: File;
  progress: number;
  error: string | null;
}

/** Whether a drag carries files (not text or a link from the page). */
const draggingFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");

export function FilesSection({
  workspaceId,
  taskRef,
  editable,
  isAdmin,
  headingLevel = 2,
}: {
  workspaceId: string;
  taskRef: string;
  /** Members and Admins on a live task. */
  editable: boolean;
  isAdmin: boolean;
  /** One level below the task's title: 2 on the full page, 3 in the drawer. */
  headingLevel?: 2 | 3;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const headingId = useId();
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** Uploads still running, stopped when the section goes (another task, or the drawer closes). */
  const running = useRef(new Set<AbortController>());
  const files = useQuery(taskFilesQuery(workspaceId, taskRef));
  const { data: me } = useQuery(meQuery);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [removing, setRemoving] = useState<Attachment | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const controllers = running.current;
    return () => {
      for (const c of controllers) c.abort();
    };
  }, []);

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: attachmentKeys.task(workspaceId, taskRef) });

  const patch = (key: string, change: Partial<Upload>) =>
    setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...change } : u)));

  async function send(upload: Upload) {
    const limit = files.data?.maxFileBytes;
    if (limit !== undefined && upload.file.size > limit) {
      patch(upload.key, {
        error: t("files.tooLarge", { name: upload.file.name, limit: formatBytes(limit) }),
      });
      return;
    }
    patch(upload.key, { error: null, progress: 0 });
    const controller = new AbortController();
    running.current.add(controller);
    try {
      await uploadFile(workspaceId, taskRef, upload.file, {
        onProgress: (progress) => patch(upload.key, { progress }),
        signal: controller.signal,
      });
      // The list shows the new file before its upload row goes, so nothing flickers.
      await refresh();
      setUploads((list) => list.filter((u) => u.key !== upload.key));
    } catch (e) {
      if (controller.signal.aborted) return;
      patch(upload.key, {
        error: e instanceof ApiError && e.message ? e.message : t("files.uploadFailed"),
      });
    } finally {
      running.current.delete(controller);
    }
  }

  function attach(list: FileList | readonly File[]) {
    const added = Array.from(list, (file) => ({
      key: crypto.randomUUID(),
      file,
      progress: 0,
      error: null,
    }));
    setUploads((current) => [...current, ...added]);
    for (const upload of added) void send(upload);
  }

  function onDrop(e: DragEvent) {
    if (!draggingFiles(e)) return;
    // Never let the browser open a dropped file in place of the app, even for Viewers.
    e.preventDefault();
    setDragging(false);
    if (editable && e.dataTransfer.files.length > 0) attach(e.dataTransfer.files);
  }

  const all = files.data?.files ?? [];
  const onTask = all.filter((f) => f.commentId === null);
  const inComments = all.filter((f) => f.commentId !== null);
  const canRemove = (f: Attachment) => editable && (isAdmin || f.createdBy === me?.user.id);
  const usage = files.data?.usage;

  return (
    <section
      aria-labelledby={headingId}
      className={`flex flex-col gap-3 rounded-lg ${dragging ? "outline-2 outline-offset-4 outline-focus outline-dashed" : ""}`}
      onDragOver={(e) => {
        if (!draggingFiles(e)) return;
        e.preventDefault();
        if (editable) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <div className="flex items-center justify-between gap-3">
        <Heading
          ref={heading}
          id={headingId}
          tabIndex={-1}
          className="text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-focus"
        >
          {t("files.title")}
        </Heading>
        {editable ? (
          <>
            {/* Reached through the button only: one control, one focus stop. */}
            <input
              ref={input}
              type="file"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              data-testid="attach-input"
              onChange={(e) => {
                if (e.target.files) attach(e.target.files);
                e.target.value = "";
              }}
            />
            <Button variant="ghost" size="sm" onClick={() => input.current?.click()}>
              <AttachIcon />
              {t("files.attach")}
            </Button>
          </>
        ) : null}
      </div>
      {dragging ? <p className="text-sm text-muted">{t("files.drop")}</p> : null}

      {uploads.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label={t("files.uploads")}>
          {uploads.map((u) => (
            <li key={u.key} className="flex flex-col gap-1 rounded-md border border-line p-2">
              {u.error ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <ErrorText>{u.error}</ErrorText>
                  <span className="flex gap-2">
                    <Button variant="secondary" size="sm" onClick={() => void send(u)}>
                      {t("files.retry")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setUploads((l) => l.filter((x) => x.key !== u.key))}
                    >
                      {t("common.dismiss")}
                    </Button>
                  </span>
                </div>
              ) : (
                <>
                  <span className="truncate text-sm text-ink">
                    {t("files.uploading", { name: u.file.name })}
                  </span>
                  <progress
                    className="h-1 w-full"
                    value={u.progress}
                    max={1}
                    aria-label={t("files.uploading", { name: u.file.name })}
                  />
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {files.isPending ? (
        <Skeleton rows={2} />
      ) : files.isError ? (
        <ErrorState message={t("files.loadFailed")} onRetry={() => void files.refetch()} />
      ) : all.length === 0 && uploads.length === 0 ? (
        <p className="text-sm text-muted">{t("files.empty")}</p>
      ) : (
        <>
          <FileList
            files={onTask}
            workspaceId={workspaceId}
            canRemove={canRemove}
            onRemove={(f) => {
              setRemoving(f);
              setConfirming(true);
            }}
          />
          {inComments.length > 0 ? (
            <>
              <p className="text-xs font-semibold text-muted">{t("files.inComments")}</p>
              <FileList
                files={inComments}
                workspaceId={workspaceId}
                canRemove={canRemove}
                onRemove={(f) => {
                  setRemoving(f);
                  setConfirming(true);
                }}
              />
            </>
          ) : null}
        </>
      )}

      {usage ? (
        <p className="text-xs text-muted">
          {t("files.usage", { used: formatBytes(usage.used), quota: formatBytes(usage.quota) })}
        </p>
      ) : null}

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("files.removeTitle")}
        message={t("files.removeConfirm", { name: removing?.name ?? "" })}
        confirmLabel={t("files.remove")}
        danger
        onConfirm={async () => {
          if (!removing) return;
          try {
            await removeFile(workspaceId, removing.id);
          } catch (e) {
            throw new Error(e instanceof ApiError ? e.message : t("files.removeFailed"));
          }
          await refresh();
          // The row and its button are gone: focus goes back to the section.
          heading.current?.focus();
        }}
      />
    </section>
  );
}

function FileList({
  files,
  workspaceId,
  canRemove,
  onRemove,
}: {
  files: readonly Attachment[];
  workspaceId: string;
  canRemove: (f: Attachment) => boolean;
  onRemove: (f: Attachment) => void;
}) {
  if (files.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2">
      {files.map((f) => (
        <FileRow
          key={f.id}
          file={f}
          workspaceId={workspaceId}
          removable={canRemove(f)}
          onRemove={onRemove}
        />
      ))}
    </ul>
  );
}

function FileRow({
  file,
  workspaceId,
  removable,
  onRemove,
}: {
  file: Attachment;
  workspaceId: string;
  removable: boolean;
  onRemove: (f: Attachment) => void;
}) {
  const { t } = useTranslation();
  const [gone, setGone] = useState(false);
  const href = contentUrl(workspaceId, file.id);
  const details = [file.size !== null ? formatBytes(file.size) : null, file.type]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="flex items-center gap-3 rounded-md border border-line p-2">
      {file.previewType && !gone ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0"
          aria-label={t("files.openNamed", { name: file.name })}
        >
          <img
            src={href}
            alt=""
            loading="lazy"
            onError={() => setGone(true)}
            className="h-12 w-12 rounded object-cover"
          />
        </a>
      ) : (
        <FileIcon className="shrink-0 text-muted" />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm text-ink">{file.name}</span>
        <span className="truncate text-xs text-muted" role={gone ? "status" : undefined}>
          {gone ? t("files.gone") : details}
        </span>
      </div>
      <a
        href={href}
        download={file.name}
        className={buttonClass("ghost", "sm")}
        aria-label={t("files.downloadNamed", { name: file.name })}
      >
        <DownloadIcon />
        <span className="sr-only sm:not-sr-only">{t("files.download")}</span>
      </a>
      {removable ? (
        <Button
          variant="ghost"
          size="sm"
          aria-label={t("files.removeNamed", { name: file.name })}
          onClick={() => onRemove(file)}
        >
          <RemoveIcon />
        </Button>
      ) : null}
    </li>
  );
}
