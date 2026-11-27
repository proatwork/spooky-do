/** Picks a workspace role (FR-013): Admin, Member or Viewer. */
import { WORKSPACE_ROLES, type WorkspaceRole } from "@ppm/shared";
import { type ReactNode, useId } from "react";
import { useRoleLabel } from "../lib/workspaces";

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
  const id = useId();
  const roleLabel = useRoleLabel();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className={hideLabel ? "sr-only" : "text-sm font-medium"}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as R)}
        className="rounded-md border border-line bg-white px-3 py-2 text-sm"
      >
        {roles.map((role) => (
          <option key={role} value={role}>
            {roleLabel(role)}
          </option>
        ))}
      </select>
    </div>
  );
}
