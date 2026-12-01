/**
 * Public links (feature 014 contracts "Sharing"): the project's link for its members and admins,
 * and the read-only public view for anyone with it, which needs no session.
 */
import { queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";

type LinkEndpoint = (typeof api.api.workspaces)[":id"]["projects"][":key"]["public-link"];
export type PublicLink = InferResponseType<LinkEndpoint["$get"], 200>;

type ShareEndpoint = (typeof api.api.share)[":token"];
export type PublicView = InferResponseType<ShareEndpoint["$get"], 200>;
export type PublicColumn = PublicView["columns"][number];
export type PublicTaskPage = InferResponseType<
  ShareEndpoint["columns"][":columnId"]["tasks"]["$get"],
  200
>;
export type PublicTask = PublicTaskPage["items"][number];
export type PublicTaskDetail = InferResponseType<
  ShareEndpoint["tasks"][":ref"]["$get"],
  200
>["task"];

export const publicLinkKeys = {
  project: (workspaceId: string, key: string) => ["public-link", workspaceId, key] as const,
};

export const publicLinkQuery = (workspaceId: string, key: string) =>
  queryOptions({
    queryKey: publicLinkKeys.project(workspaceId, key),
    queryFn: () =>
      unwrap<PublicLink>(
        api.api.workspaces[":id"].projects[":key"]["public-link"].$get({
          param: { id: workspaceId, key },
        }),
      ),
  });

const linkParam = (workspaceId: string, key: string) => ({ param: { id: workspaceId, key } });

export function turnOnPublicLink(workspaceId: string, key: string) {
  return unwrap<PublicLink>(
    api.api.workspaces[":id"].projects[":key"]["public-link"].$put(linkParam(workspaceId, key)),
  );
}

export function turnOffPublicLink(workspaceId: string, key: string) {
  return unwrap<PublicLink>(
    api.api.workspaces[":id"].projects[":key"]["public-link"].$delete(linkParam(workspaceId, key)),
  );
}

export function replacePublicLink(workspaceId: string, key: string) {
  return unwrap<PublicLink>(
    api.api.workspaces[":id"].projects[":key"]["public-link"].replace.$post(
      linkParam(workspaceId, key),
    ),
  );
}

// ---------------------------------------------------------------------------------------------
// The public view

export const shareKeys = {
  all: (token: string) => ["share", token] as const,
};

export const publicViewQuery = (token: string) =>
  queryOptions({
    queryKey: shareKeys.all(token),
    queryFn: () => unwrap<PublicView>(api.api.share[":token"].$get({ param: { token } })),
    retry: false,
  });

export function publicColumnPage(token: string, columnId: string, cursor?: string) {
  return unwrap<PublicTaskPage>(
    api.api.share[":token"].columns[":columnId"].tasks.$get({
      param: { token, columnId },
      query: cursor ? { cursor } : {},
    }),
  );
}

export const publicTaskQuery = (token: string, ref: string) =>
  queryOptions({
    queryKey: [...shareKeys.all(token), "task", ref] as const,
    queryFn: () =>
      unwrap<{ task: PublicTaskDetail }>(
        api.api.share[":token"].tasks[":ref"].$get({ param: { token, ref } }),
      ).then((r) => r.task),
    retry: false,
  });
