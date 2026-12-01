/**
 * Files pasted or dropped into a text box (feature 008 User Story 2, FR-011, research R5). Each
 * file uploads on its own. While it runs, the text holds a placeholder at the cursor; once it's
 * stored, an image becomes `![name](attachment:<id>)` in place of the placeholder, and any other
 * file only joins the list. A failed upload takes its placeholder out and can be tried again.
 * The comment box uploads drafts its comment claims; the description uploads task files.
 */
import { attachmentMarkdown } from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type ClipboardEvent,
  type DragEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "./api";
import { type Attachment, attachmentKeys, taskFilesQuery, uploadFile } from "./attachments";
import { formatBytes } from "./format";

/** The scheme of a placeholder's address; never a real image source. */
const PLACEHOLDER_SCHEME = "uploading:";

export interface TextUpload {
  key: string;
  file: File;
  error: string | null;
  /** Dropped files go at the end: a drop says nothing about where the cursor should be. */
  atEnd: boolean;
}

export interface TextUploads {
  /** Uploads still running, or failed and waiting for "Try again" or dismissal. */
  pending: readonly TextUpload[];
  /** Stored files, in the order they finished. */
  done: readonly Attachment[];
  /** True while any upload runs: posting and saving wait (FR-011). */
  busy: boolean;
  /** Uploads files chosen with a button: images go at the end of the text. */
  add: (files: readonly File[]) => void;
  retry: (key: string) => void;
  dismiss: (key: string) => void;
  /** Takes a stored file off the list (a draft left out is purged by retention). */
  forget: (id: string) => void;
  /** Starts over, e.g. after the comment was posted. */
  reset: () => void;
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
  onDrop: (e: DragEvent<HTMLTextAreaElement>) => void;
  onDragOver: (e: DragEvent<HTMLTextAreaElement>) => void;
}

const isImage = (file: File) => file.type.startsWith("image/");

/** Whether a drag carries files (not text or a link from the page). */
export const draggingFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");

/** Text without any upload placeholders, for saving a text whose uploads were stopped. */
export function withoutPlaceholders(text: string): string {
  return text.replace(/!\[(?:\\.|[^\]\\])*\]\(uploading:[^)]*\)/g, "");
}

export function useTextUploads({
  target,
  draft,
  textarea,
  setText,
}: {
  /** The task the files go to; null turns uploads off. */
  target: { workspaceId: string; taskRef: string } | null;
  draft: boolean;
  textarea: RefObject<HTMLTextAreaElement | null>;
  /** Changes the box's text; called with an updater, as React's state setters are. */
  setText: (update: (text: string) => string) => void;
}): TextUploads {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const workspaceId = target?.workspaceId ?? "";
  const taskRef = target?.taskRef ?? "";
  // The per-file limit, so a larger file is refused before it's sent (US1 scenario 4).
  const files = useQuery({ ...taskFilesQuery(workspaceId, taskRef), enabled: target !== null });
  const [pending, setPending] = useState<TextUpload[]>([]);
  const [done, setDone] = useState<Attachment[]>([]);
  /** Uploads still running, stopped when the box goes (another task, or the drawer closes). */
  const running = useRef(new Map<string, AbortController>());

  useEffect(() => {
    const controllers = running.current;
    return () => {
      for (const c of controllers.values()) c.abort();
    };
  }, []);

  const placeholder = useCallback(
    (upload: TextUpload) => {
      const alt = t("files.uploading", { name: upload.file.name }).replace(/[\\[\]]/g, "\\$&");
      return `![${alt}](${PLACEHOLDER_SCHEME}${upload.key})`;
    },
    [t],
  );

  /**
   * Puts `text` in place of the selection, or on a line of its own at the end when the box isn't
   * focused or the file was dropped.
   */
  const insertAtCursor = useCallback(
    (text: string, atEnd: boolean) => {
      const box = textarea.current;
      const focused = !atEnd && box !== null && box.ownerDocument.activeElement === box;
      const start = focused ? box.selectionStart : null;
      const end = focused ? box.selectionEnd : null;
      setText((now) => {
        if (start === null || end === null || start > now.length) {
          return now ? `${now}\n${text}` : text;
        }
        // Kept apart from a word it would otherwise touch.
        const before = now.slice(0, start);
        const gap = before && !/\s$/.test(before) ? " " : "";
        return `${before}${gap}${text}${now.slice(end)}`;
      });
    },
    [textarea, setText],
  );

  const send = useCallback(
    async (upload: TextUpload) => {
      const limit = files.data?.maxFileBytes;
      if (limit !== undefined && upload.file.size > limit) {
        setPending((list) =>
          list.map((u) =>
            u.key === upload.key
              ? {
                  ...u,
                  error: t("files.tooLarge", { name: upload.file.name, limit: formatBytes(limit) }),
                }
              : u,
          ),
        );
        return;
      }
      const marker = isImage(upload.file) ? placeholder(upload) : null;
      if (marker) insertAtCursor(marker, upload.atEnd);
      setPending((list) => list.map((u) => (u.key === upload.key ? { ...u, error: null } : u)));
      const controller = new AbortController();
      running.current.set(upload.key, controller);
      try {
        const stored = await uploadFile(workspaceId, taskRef, upload.file, {
          draft,
          direct: files.data?.direct ?? false,
          signal: controller.signal,
        });
        if (marker) {
          // A function, so a "$" in the name is never read as a replacement pattern.
          setText((now) => now.replace(marker, () => attachmentMarkdown(stored.name, stored.id)));
        }
        setDone((list) => [...list, stored]);
        setPending((list) => list.filter((u) => u.key !== upload.key));
        // A task file shows in Files at once; a draft shows once its comment is posted.
        if (!draft) {
          void queryClient.invalidateQueries({
            queryKey: attachmentKeys.task(workspaceId, taskRef),
          });
        }
      } catch (e) {
        if (marker) setText((now) => now.replace(marker, ""));
        if (controller.signal.aborted) return;
        const error = e instanceof ApiError && e.message ? e.message : t("files.uploadFailed");
        setPending((list) => list.map((u) => (u.key === upload.key ? { ...u, error } : u)));
      } finally {
        running.current.delete(upload.key);
      }
    },
    [files.data, workspaceId, taskRef, draft, placeholder, insertAtCursor, setText, queryClient, t],
  );

  const start = useCallback(
    (list: readonly File[], atEnd: boolean) => {
      const added = list.map((file) => ({ key: crypto.randomUUID(), file, error: null, atEnd }));
      if (added.length === 0 || !workspaceId) return;
      setPending((current) => [...current, ...added]);
      for (const upload of added) void send(upload);
    },
    [send, workspaceId],
  );

  return {
    pending,
    done,
    busy: pending.some((u) => u.error === null),
    add: (list) => start(list, true),
    retry: (key) => {
      const upload = pending.find((u) => u.key === key);
      if (upload) void send(upload);
    },
    dismiss: (key) => setPending((list) => list.filter((u) => u.key !== key)),
    forget: (id) => setDone((list) => list.filter((f) => f.id !== id)),
    reset: () => {
      setDone([]);
      setPending((list) => list.filter((u) => u.error === null));
    },
    onPaste: (e) => {
      const pasted = Array.from(e.clipboardData.files);
      // Text copied from an office app carries a picture of itself too: the text wins.
      if (pasted.length === 0 || !target || e.clipboardData.getData("text/plain")) return;
      e.preventDefault();
      start(pasted, false);
    },
    onDrop: (e) => {
      if (!draggingFiles(e)) return;
      // Never let the browser open a dropped file in place of the app.
      e.preventDefault();
      if (!target) return;
      // Not the task's own drop zone around the box as well.
      e.stopPropagation();
      start(Array.from(e.dataTransfer.files), true);
    },
    onDragOver: (e) => {
      if (!draggingFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
