import { createFileRoute, redirect } from "@tanstack/react-router";
import { rememberedView } from "../../../../../../lib/projects";

/** `/workspace/{id}/p/{KEY}` opens the view last used in this browser (feature 003 FR-022). */
export const Route = createFileRoute("/_app/workspace/$id_/p/$key/")({
  beforeLoad: ({ params }) => {
    const view = rememberedView(params.id, params.key);
    throw redirect({
      to: view === "list" ? "/workspace/$id/p/$key/list" : "/workspace/$id/p/$key/board",
      params,
      replace: true,
    });
  },
});
