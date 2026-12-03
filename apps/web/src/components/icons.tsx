/**
 * The app's icons: lucide (feature 005 research R1), re-exported under our own names so call sites
 * never import lucide directly and a later swap touches only this file. 16 px strokes in
 * `currentColor`, so they follow the theme and forced-colours mode. Decorative by default: the
 * control that holds one gives the accessible name.
 */
import type { ColumnIcon as ColumnIconName, StatusCategory } from "@ppm/shared";
import {
  Activity,
  Archive,
  ArrowLeft,
  ArrowUpRight,
  Bell,
  BellOff,
  Bug,
  Calendar,
  Check,
  ChevronDown,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleX,
  Clock,
  Contrast,
  Download,
  Ellipsis,
  Eye,
  FileText,
  Flag,
  GripVertical,
  Inbox,
  Kanban,
  Link,
  List,
  ListChecks,
  type LucideIcon,
  type LucideProps,
  Maximize2,
  Menu,
  MessageSquare,
  Minus,
  Monitor,
  Moon,
  OctagonAlert,
  PanelLeft,
  Paperclip,
  Pause,
  Plus,
  Rocket,
  Search,
  Settings,
  SignalHigh,
  SignalLow,
  SignalMedium,
  Star,
  Sun,
  Trash2,
  User,
  X,
} from "lucide-react";

type IconProps = Omit<LucideProps, "ref">;

const STROKE = 1.75;

function icon(Lucide: LucideIcon) {
  const Wrapped = ({ size = 16, ...props }: IconProps) => (
    <Lucide size={size} strokeWidth={STROKE} aria-hidden="true" focusable="false" {...props} />
  );
  Wrapped.displayName = Lucide.displayName;
  return Wrapped;
}

export const MenuIcon = icon(Menu);
export const CloseIcon = icon(X);
export const CheckIcon = icon(Check);
export const ChevronIcon = icon(ChevronDown);
export const SunIcon = icon(Sun);
export const MoonIcon = icon(Moon);
export const MonitorIcon = icon(Monitor);
export const BackIcon = icon(ArrowLeft);
export const MoreIcon = icon(Ellipsis);
export const CommentIcon = icon(MessageSquare);
export const CalendarIcon = icon(Calendar);
export const GripIcon = icon(GripVertical);
export const PlusIcon = icon(Plus);
/** "Open full page" in the task drawer. */
export const ExpandIcon = icon(Maximize2);
/** The "↗" before a subtask's parent (research R16). */
export const ParentIcon = icon(ArrowUpRight);
export const PanelIcon = icon(PanelLeft);
export const BoardIcon = icon(Kanban);
export const ListIcon = icon(List);
/** Subtask progress on cards. */
export const SubtasksIcon = icon(ListChecks);
export const ActivityIcon = icon(Activity);
export const ArchiveIcon = icon(Archive);
export const SearchIcon = icon(Search);
export const SettingsIcon = icon(Settings);
export const UserIcon = icon(User);
// Feature 006: the bell and following.
export const BellIcon = icon(Bell);
export const BellOffIcon = icon(BellOff);
export const DotIcon = icon(Circle);
// Feature 008: files.
export const AttachIcon = icon(Paperclip);
export const FileIcon = icon(FileText);
export const DownloadIcon = icon(Download);
export const RemoveIcon = icon(Trash2);
/** A Dropbox link: a plain link mark, never Dropbox's logo (research R13). */
export const LinkIcon = icon(Link);

const PRIORITY_ICONS = [Minus, SignalLow, SignalMedium, SignalHigh, OctagonAlert] as const;

/** Signal bars, more as the priority rises; "urgent" is an alert. */
export const PriorityIcon = ({ level, ...p }: IconProps & { level: 0 | 1 | 2 | 3 | 4 }) => {
  const Lucide = PRIORITY_ICONS[level];
  return <Lucide size={16} strokeWidth={STROKE} aria-hidden="true" focusable="false" {...p} />;
};

const STATUS_ICONS: Record<StatusCategory, LucideIcon> = {
  backlog: CircleDashed,
  todo: Circle,
  in_progress: Contrast,
  done: CircleCheck,
  cancelled: CircleX,
};

/** A column's status by its category, as Kaneo's column headers and chips show it. */
export const StatusIcon = ({ category, ...p }: IconProps & { category: StatusCategory }) => {
  const Lucide = STATUS_ICONS[category];
  return <Lucide size={16} strokeWidth={STROKE} aria-hidden="true" focusable="false" {...p} />;
};

/** Feature 009 research R2: each preset column icon, the five category icons first. */
const COLUMN_ICON_COMPONENTS: Record<ColumnIconName, LucideIcon> = {
  "circle-dashed": CircleDashed,
  circle: Circle,
  "circle-half": Contrast,
  "circle-check": CircleCheck,
  "circle-x": CircleX,
  eye: Eye,
  flag: Flag,
  clock: Clock,
  pause: Pause,
  rocket: Rocket,
  bug: Bug,
  inbox: Inbox,
  star: Star,
};

/** A column's chosen icon (feature 009); always shown beside the column's name, never alone. */
export const ColumnIcon = ({ name, ...p }: IconProps & { name: ColumnIconName }) => {
  const Lucide = COLUMN_ICON_COMPONENTS[name] ?? Circle;
  return <Lucide size={16} strokeWidth={STROKE} aria-hidden="true" focusable="false" {...p} />;
};
