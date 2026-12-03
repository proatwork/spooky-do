import { createFileRoute, redirect } from "@tanstack/react-router";

/** Bare /settings/deployment opens its first page. */
export const Route = createFileRoute("/_app/settings/deployment/")({
  beforeLoad: () => {
    throw redirect({ to: "/settings/deployment/workspaces" });
  },
});
