/** Admin → Backups (feature 015 contracts "Backups"): deployment admins only. */
import { queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";

type BackupsEndpoint = typeof api.api.admin.backups;
export type BackupList = InferResponseType<BackupsEndpoint["$get"], 200>;
export type Backup = BackupList["backups"][number];

export const backupKeys = { all: ["admin", "backups"] as const };

export const backupsQuery = queryOptions({
  queryKey: backupKeys.all,
  queryFn: () => unwrap<BackupList>(api.api.admin.backups.$get()),
  // A running backup finishes within minutes: the page follows it.
  refetchInterval: (query) =>
    query.state.data?.backups.some((b) => b.status === "running") ? 5000 : false,
});

export function startBackup() {
  return unwrap<{ backup: Backup }>(api.api.admin.backups.$post());
}

/** A plain link: the browser downloads the file itself. */
export const backupDownloadUrl = (id: string) =>
  `/api/admin/backups/${encodeURIComponent(id)}/download`;
