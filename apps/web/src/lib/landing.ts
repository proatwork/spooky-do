/**
 * Where "/" takes a signed-in person (spec User Story 2 scenario 1): their last-used workspace,
 * else their only (or first) workspace, else the "no workspace yet" empty state.
 */
export interface LandingWorkspace {
  id: string;
  archived: boolean;
}

/**
 * The workspace to open, or null for the empty state. An archived workspace is opened only when
 * it was the last one used: otherwise it waits under "Show archived" in the switcher.
 */
export function landingWorkspaceId(
  workspaces: readonly LandingWorkspace[],
  lastWorkspaceId: string | null | undefined,
): string | null {
  const remembered = lastWorkspaceId ? workspaces.find((w) => w.id === lastWorkspaceId) : undefined;
  if (remembered) return remembered.id;
  return workspaces.find((w) => !w.archived)?.id ?? null;
}
