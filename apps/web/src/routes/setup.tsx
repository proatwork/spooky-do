import { createFileRoute } from "@tanstack/react-router";
import { SetupScreen } from "../components/setup/SetupScreen";

/** /setup: claim a fresh deployment (spec User Story 1, FR-001–FR-003). */
export const Route = createFileRoute("/setup")({
  component: SetupScreen,
});
