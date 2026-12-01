import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet, redirect } from "@tanstack/react-router";
import { decideRedirect, rawSearch } from "../lib/guards";
import { sessionQuery, setupStatusQuery } from "../lib/session";

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  beforeLoad: async ({ context, location }) => {
    const [{ state }, session] = await Promise.all([
      context.queryClient.ensureQueryData(setupStatusQuery),
      context.queryClient.ensureQueryData(sessionQuery),
    ]);
    const target = decideRedirect({
      setupState: state,
      signedIn: Boolean(session),
      mustChangePassword: Boolean(session?.user.mustChangePassword),
      path: location.pathname,
      // Kept byte for byte: a signed OAuth query must survive sign-in (feature 013).
      search: rawSearch(location.pathname, location.searchStr),
    });
    if (target && target !== location.href) throw redirect({ href: target });
    return { session };
  },
  component: () => <Outlet />,
});
