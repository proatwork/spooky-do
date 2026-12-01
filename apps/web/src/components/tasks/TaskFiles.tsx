/**
 * A task's files for everything on its page (feature 008 User Story 2): images in the
 * description and comments resolve against them (FR-012), and each comment lists its own. One
 * query, the one the Files section uses, so they all change together.
 */
import { useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { type Attachment, taskFilesQuery } from "../../lib/attachments";
import { type AttachmentImages, AttachmentImagesContext } from "../ui/inline-markdown";
import { FileList } from "./FilesSection";

interface TaskFiles {
  workspaceId: string;
  /** Null while the list loads. */
  files: readonly Attachment[] | null;
}

const TaskFilesContext = createContext<TaskFiles | null>(null);

export function TaskFilesProvider({
  workspaceId,
  taskRef,
  children,
}: {
  workspaceId: string;
  taskRef: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const query = useQuery(taskFilesQuery(workspaceId, taskRef));
  const files = query.data?.files ?? null;
  const removed = t("files.removedImage");
  const images = useMemo<AttachmentImages>(
    () => ({
      workspaceId,
      removed,
      files: files
        ? Object.fromEntries(
            files
              .filter((f) => f.kind === "file")
              .map((f) => [f.id, { name: f.name, previewType: f.previewType }]),
          )
        : null,
    }),
    [workspaceId, removed, files],
  );
  const list = useMemo(() => ({ workspaceId, files }), [workspaceId, files]);
  return (
    <TaskFilesContext.Provider value={list}>
      <AttachmentImagesContext.Provider value={images}>{children}</AttachmentImagesContext.Provider>
    </TaskFilesContext.Provider>
  );
}

/** A comment's files under its text (US2 scenario 2); nothing outside a task's page. */
export function CommentFiles({ commentId }: { commentId: string }) {
  const ctx = useContext(TaskFilesContext);
  const files = ctx?.files?.filter((f) => f.commentId === commentId) ?? [];
  if (!ctx || files.length === 0) return null;
  return (
    <div className="mt-2">
      <FileList
        files={files}
        workspaceId={ctx.workspaceId}
        canRemove={() => false}
        onRemove={() => {}}
      />
    </div>
  );
}
