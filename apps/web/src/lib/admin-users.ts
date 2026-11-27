/** The deployment admin's user list (contracts/http-api.md `GET /admin/users?query&cursor`). */
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";

export type AdminUsersPage = InferResponseType<typeof api.api.admin.users.$get, 200>;
export type AdminUser = AdminUsersPage["users"][number];

/** Wait this long after the last keystroke before searching. */
export const USER_SEARCH_DEBOUNCE_MS = 300;

export const adminUserKeys = {
  all: ["admin-users"] as const,
  search: (query: string) => ["admin-users", query] as const,
  pages: (query: string) => ["admin-users", query, "pages"] as const,
};

function fetchUsers(query: string, cursor?: string): Promise<AdminUsersPage> {
  return unwrap<AdminUsersPage>(
    api.api.admin.users.$get({
      query: { ...(query ? { query } : {}), ...(cursor ? { cursor } : {}) },
    }),
  );
}

/** The first page of people matching `query` (trimmed; empty lists everyone). */
export const adminUsersQuery = (query: string) =>
  queryOptions({ queryKey: adminUserKeys.search(query), queryFn: () => fetchUsers(query) });

/** Every page so far, for "Show more". */
export const adminUsersPagesQuery = (query: string) =>
  infiniteQueryOptions({
    queryKey: adminUserKeys.pages(query),
    queryFn: ({ pageParam }) => fetchUsers(query, pageParam ?? undefined),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
