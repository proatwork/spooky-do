/** Shared test plumbing: a fetch mock keyed by method and path, and a memory-routed render. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  type AnyRoute,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  type RouteComponent,
  RouterProvider,
} from "@tanstack/react-router";
import { render } from "@testing-library/react";
import { vi } from "vitest";
import { routeTree } from "../src/routeTree.gen";

export function json(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export const NOT_FOUND_BODY = {
  code: "NOT_FOUND",
  message: "We couldn't find that. It may not exist, or you may not have access to it.",
};

export interface Call {
  method: string;
  path: string;
  search: string;
  body: unknown;
}

/** "GET /api/me" → handler. Unmatched requests get a 404. Returns every call made. */
export type Handlers = Record<string, (body: unknown, url: URL) => Response | Promise<Response>>;

export function mockFetch(handlers: Handlers): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : undefined;
      const url = new URL(request?.url ?? String(input), "http://localhost");
      const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
      const raw = init?.body ?? (request ? await request.clone().text() : undefined);
      let body: unknown = raw;
      if (typeof raw === "string" && raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          body = raw;
        }
      }
      calls.push({ method, path: url.pathname, search: url.search, body });
      const handler = handlers[`${method} ${url.pathname}`];
      return handler ? handler(body, url) : json(NOT_FOUND_BODY, 404);
    }),
  );
  return calls;
}

export const callsTo = (calls: Call[], method: string, path: string) =>
  calls.filter((c) => c.method === method && c.path === path);

export function newQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

/**
 * Renders `routes` under a bare root at `initial`. Paths not listed render "<path> page", so a
 * test can see where a navigation landed.
 */
export function renderRoutes(
  routes: Record<string, RouteComponent>,
  initial: string,
  {
    stubs = [],
    queryClient = newQueryClient(),
  }: { stubs?: string[]; queryClient?: QueryClient } = {},
) {
  const rootRoute = createRootRoute({ component: Outlet });
  const children: AnyRoute[] = [
    ...Object.entries(routes).map(([path, component]) =>
      createRoute({ getParentRoute: () => rootRoute, path, component }),
    ),
    ...stubs.map((path) =>
      createRoute({
        getParentRoute: () => rootRoute,
        path,
        component: () => <p>{`${path} page`}</p>,
      }),
    ),
  ];
  const router = createRouter({
    routeTree: rootRoute.addChildren(children),
    history: createMemoryHistory({ initialEntries: [initial] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

/** Renders the app's real route tree at `path`, guards included. Mock fetch first. */
export function renderApp(path: string, queryClient = newQueryClient()) {
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

const WIDTH_CLASS = /^(?:[a-z0-9-]+:)*(?:max-w-|mx-auto$)/;

/**
 * Feature 017: the width classes (`max-w-*`, `mx-auto`) on `el` and its ancestors inside
 * `main#content`, `main` itself excluded. Empty means the page fills the main column.
 */
export function pageWidthClasses(el: HTMLElement): string[] {
  const classes: string[] = [];
  for (
    let node: HTMLElement | null = el;
    node && node.id !== "content";
    node = node.parentElement
  ) {
    classes.push(...[...node.classList].filter((c) => WIDTH_CLASS.test(c)));
  }
  return classes;
}
