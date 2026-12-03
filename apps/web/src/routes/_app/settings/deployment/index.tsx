import { createFileRoute, redirect } from "@tanstack/react-router";

/** /admin opens its first page. */
export const Route = createFileRoute("/_app/admin/")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/workspaces" });
  },
});
