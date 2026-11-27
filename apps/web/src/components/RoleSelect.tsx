/** Picks a workspace role (FR-013): Admin, Member or Viewer. */
import { WORKSPACE_ROLES, type WorkspaceRole } from "@ppm/shared";
import type { ReactNode } from "react";
import { useRoleLabel } from "../lib/workspaces";
import { Select } from "./ui/select";

export function RoleSelect<R extends WorkspaceRole = WorkspaceRole>({
  label,
  value,
  onChange,
  disabled,
  roles = WORKSPACE_ROLES as readonly WorkspaceRole[] as readonly R[],
  hideLabel = false,
}: {
  label: ReactNode;
  value: R;
  onChange: (role: R) => void;
  disabled?: boolean;
  /** The roles to offer; all of them by default. */
  roles?: readonly R[];
  /** Keeps the label for screen readers only, e.g. in a list row. */
  hideLabel?: boolean;
}) {
  const roleLabel = useRoleLabel();
  return (
    <Select
      label={label}
      hideLabel={hideLabel}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as R)}
    >
      {roles.map((role) => (
        <option key={role} value={role}>
          {roleLabel(role)}
        </option>
      ))}
    </Select>
  );
}
