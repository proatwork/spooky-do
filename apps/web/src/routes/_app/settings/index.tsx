import { createFileRoute, redirect } from "@tanstack/react-router";

/** Bare /settings opens the account page (feature 016 contracts/ui-routes.md). */
export const Route = createFileRoute("/_app/settings/")({
  beforeLoad: () => {
    throw redirect({ to: "/settings/account" });
  },
});
