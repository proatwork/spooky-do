/** Labels (feature 009 contracts/http-api.md "Labels"; research R1). */
import { type ColorPreset, labelNameKey } from "@ppm/shared";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import type { InferResponseType } from "hono/client";
import { useEffect } from "react";
import { api, unwrap } from "./api";
import type { Task } from "./tasks";

type LabelsEndpoint = (typeof api.api.workspaces)[":id"]["labels"];
export type LabelWithCount = InferResponseType<LabelsEndpoint["$get"], 200>["labels"][number];
export type Label = Pick<LabelWithCount, "id" | "name" | "color">;

export const labelKeys = {
  all: (workspaceId: string) => ["labels", workspaceId] as const,
};

/** The workspace's labels by name, with use counts: one list shared by every card (R1). */
export const labelsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: labelKeys.all(workspaceId),
    queryFn: () =>
      unwrap<{ labels: LabelWithCount[] }>(
        api.api.workspaces[":id"].labels.$get({ param: { id: workspaceId } }),
      ).then((r) => r.labels),
  });

export function createLabel(workspaceId: string, body: { name: string; color?: ColorPreset }) {
  return unwrap<{ label: Label }>(
    api.api.workspaces[":id"].labels.$post({ param: { id: workspaceId }, json: body }),
  );
}

export function updateLabel(
  workspaceId: string,
  labelId: string,
  body: { name?: string; color?: ColorPreset },
) {
  return unwrap<{ label: Label }>(
    api.api.workspaces[":id"].labels[":labelId"].$patch({
      param: { id: workspaceId, labelId },
      json: body,
    }),
  );
}

export function deleteLabel(workspaceId: string, labelId: string) {
  return unwrap<{ removedFrom: number }>(
    api.api.workspaces[":id"].labels[":labelId"].$delete({ param: { id: workspaceId, labelId } }),
  );
}

export function setTaskLabel(workspaceId: string, ref: string, labelId: string, on: boolean) {
  const endpoint = api.api.workspaces[":id"].tasks[":ref"].labels[":labelId"];
  const param = { id: workspaceId, ref, labelId };
  return unwrap<{ task: Task }>(on ? endpoint.$put({ param }) : endpoint.$delete({ param }));
}

/** A task's labels, sorted by name; IDs of deleted labels are skipped (contracts "Task"). */
export function labelsOf(labelIds: readonly string[], labels: readonly Label[]): Label[] {
  const wanted = new Set(labelIds);
  return labels
    .filter((l) => wanted.has(l.id))
    .sort((a, b) => labelNameKey(a.name).localeCompare(labelNameKey(b.name)));
}

/** The label whose name is the same as `name`, ignoring case and spacing (FR-001). */
export function labelNamed(name: string, labels: readonly Label[]): Label | undefined {
  const key = labelNameKey(name);
  return labels.find((l) => labelNameKey(l.name) === key);
}

/**
 * A task's labels, sorted by name, from the current workspace's list (for components under a
 * workspace route). A label someone else just created isn't in the cached list yet: when a task
 * names one, the list is fetched again, once.
 */
export function useTaskLabels(labelIds: readonly string[]): Label[] {
  const { id } = useParams({ strict: false }) as { id?: string };
  const query = useQuery({ ...labelsQuery(id ?? ""), enabled: id !== undefined });
  const labels = query.data ?? [];
  const missing = query.isSuccess && labelIds.some((l) => !labels.some((x) => x.id === l));
  const { refetch, isFetching } = query;
  // Only when a task starts naming an unknown label; not again while it stays unknown.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on `missing` changing only
  useEffect(() => {
    if (missing && !isFetching) void refetch();
  }, [missing]);
  return labelsOf(labelIds, labels);
}
