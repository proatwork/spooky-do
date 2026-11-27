/** Loads what the route guards need: the setup state and the current session. */
import { queryOptions } from "@tanstack/react-query";
import { api, authApi, unwrap } from "./api";
import type { SetupState } from "./guards";

export const setupStatusQuery = queryOptions({
  queryKey: ["setup-status"],
  queryFn: () => unwrap<{ state: SetupState }>(fetch("/api/setup/status")),
  staleTime: 60_000,
});

export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: () => authApi.getSession(),
  staleTime: 5_000,
});

export { api };
