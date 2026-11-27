import { createFileRoute, redirect } from "@tanstack/react-router";

/** `/workspace/{id}/p/{KEY}` opens the board (feature 003 US4 adds the remembered view). */
export const Route = createFileRoute("/_app/workspace/$id_/p/$key/")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/workspace/$id/p/$key/board", params, replace: true });
  },
});
