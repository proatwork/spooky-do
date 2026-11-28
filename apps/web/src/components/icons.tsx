/**
 * The app's few icons (research R8), drawn in-house so no icon library is needed. 16 px strokes in
 * `currentColor`, so they follow the theme and forced-colours mode. Decorative by default: the
 * control that holds one gives the accessible name.
 */
import type { SVGProps } from "react";

type IconProps = Omit<SVGProps<SVGSVGElement>, "children"> & { size?: number };

function Icon({ size = 16, children, ...props }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export const MenuIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
  </Icon>
);

export const CloseIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 4l8 8M12 4l-8 8" />
  </Icon>
);

export const CheckIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 8.5l3.2 3L13 4.5" />
  </Icon>
);

export const ChevronIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4.5 6.5L8 10l3.5-3.5" />
  </Icon>
);

export const SunIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="2.75" />
    <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.06 1.06M11.54 11.54l1.06 1.06M3.4 12.6l1.06-1.06M11.54 4.46l1.06-1.06" />
  </Icon>
);

export const MoonIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M13.5 9.5A5.5 5.5 0 016.5 2.5a5.5 5.5 0 107 7z" />
  </Icon>
);

export const MonitorIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="1.75" y="2.5" width="12.5" height="8.5" rx="1.25" />
    <path d="M5.5 14h5M8 11v3" />
  </Icon>
);

export const BackIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M13 8H3.5M7.5 4L3.5 8l4 4" />
  </Icon>
);

export const MoreIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="3.5" cy="8" r="0.75" fill="currentColor" />
    <circle cx="8" cy="8" r="0.75" fill="currentColor" />
    <circle cx="12.5" cy="8" r="0.75" fill="currentColor" />
  </Icon>
);

/** Signal bars: as many filled as the priority is high; "urgent" is an exclamation mark. */
export const PriorityIcon = ({ level, ...p }: IconProps & { level: 0 | 1 | 2 | 3 | 4 }) =>
  level === 4 ? (
    <Icon {...p}>
      <rect x="2" y="2" width="12" height="12" rx="2.5" />
      <path d="M8 4.75v4M8 11.25v.01" />
    </Icon>
  ) : (
    <Icon {...p}>
      {[0, 1, 2].map((i) => (
        <path
          key={i}
          d={`M${3.5 + i * 4.5} ${13}V${10 - i * 3}`}
          strokeWidth={2}
          opacity={i < level ? 1 : 0.3}
        />
      ))}
    </Icon>
  );

/** A speech bubble, for comment counts (feature 004 contracts/ui-contract.md). */
export const CommentIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2.5 3.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H7l-3 2.5v-2.5h-.5a1 1 0 0 1-1-1z" />
  </Icon>
);

export const CalendarIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="2" y="3" width="12" height="11" rx="1.5" />
    <path d="M2 6.5h12M5.5 1.75v2.5M10.5 1.75v2.5" />
  </Icon>
);

export const GripIcon = (p: IconProps) => (
  <Icon {...p}>
    {[5.5, 10.5].flatMap((x) =>
      [4, 8, 12].map((y) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="0.9" fill="currentColor" stroke="none" />
      )),
    )}
  </Icon>
);
