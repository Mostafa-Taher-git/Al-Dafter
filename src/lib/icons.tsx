// Small inline SVG icon set — no external dependency, inherits currentColor.

import type { ReactElement, SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 16, children, ...rest }: IconProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const SearchIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Icon>
);
export const SunIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" /></Icon>
);
export const MoonIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.6 6.6 0 0 0 9.8 9.8Z" /></Icon>
);
export const StarIcon = ({ filled, ...p }: IconProps & { filled?: boolean }): ReactElement => (
  <Icon {...p} fill={filled ? 'currentColor' : 'none'}>
    <path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.4l6.1-.9Z" />
  </Icon>
);
export const DatabaseIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></Icon>
);
export const TrashIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14M10 10v7m4-7v7" /></Icon>
);
export const PlusIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M12 5v14M5 12h14" /></Icon>
);
export const PencilIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M4 20h4l10-10-4-4L4 16v4ZM14 6l4 4" /></Icon>
);
export const CloseIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M6 6l12 12M18 6 6 18" /></Icon>
);
export const FolderIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M3 6h6l2 2h10v11H3Z" /></Icon>
);
export const NoteIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M6 3h9l4 4v14H6Z" /><path d="M14 3v5h5M9 12h6M9 16h6" /></Icon>
);
export const CheckIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="m5 12 4 4L19 6" /></Icon>
);
export const ChevronIcon = ({ open, ...p }: IconProps & { open?: boolean }): ReactElement => (
  <Icon {...p} style={{ transform: open ? 'rotate(90deg)' : undefined, transition: 'transform .15s', ...p.style }}>
    <path d="m9 6 6 6-6 6" />
  </Icon>
);
export const LinkIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M10 13a5 5 0 0 0 7 .5l2-2a5 5 0 0 0-7-7l-1 1" /><path d="M14 11a5 5 0 0 0-7-.5l-2 2a5 5 0 0 0 7 7l1-1" /></Icon>
);
export const CopyIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></Icon>
);
export const ArchiveIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v12h14V8M10 12h4" /></Icon>
);
export const HistoryIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l4 2" /></Icon>
);
export const TagIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M20 13 13 20 4 11V4h7l9 9Z" /><circle cx="8.5" cy="8.5" r="1.2" /></Icon>
);
export const HomeIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="m3 11 9-7 9 7v9H3Z" /><path d="M9 20v-6h6v6" /></Icon>
);
export const TemplateIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 9v12" /></Icon>
);
export const MenuIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M4 7h16M4 12h16M4 17h16" /></Icon>
);
export const HomeIcon2 = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="m3 11 9-7 9 7v9H3Z" /><path d="M9 20v-6h6v6" /></Icon>
);
export const InboxIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M3 13h5l2 3h4l2-3h5" /><path d="M5 5h14l2 8v6H3v-6Z" /></Icon>
);
export const TaskIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></Icon>
);
export const CalendarIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18" /></Icon>
);
export const SettingsIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2 2-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21h-3v-.1A1.7 1.7 0 0 0 10.8 19a1.7 1.7 0 0 0-1.9.3l-.1.1-2-2 .1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H5v-3h.1A1.7 1.7 0 0 0 7 10.8a1.7 1.7 0 0 0-.3-1.9l-.1-.1 2-2 .1.1a1.7 1.7 0 0 0 1.9.3H11V5h3v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1 2 2-.1.1a1.7 1.7 0 0 0-.3 1.9V11h.1a1.7 1.7 0 0 0 1.6 1H21v3h-.1a1.7 1.7 0 0 0-1.5 1Z" /></Icon>
);
export const BoltIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M13 2 4 14h6l-1 8 9-12h-6Z" /></Icon>
);
export const BellIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M6 9a6 6 0 0 1 12 0c0 7 2 7 2 9H4c0-2 2-2 2-9M10 21h4" /></Icon>
);
export const PanelIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></Icon>
);
export const ChevronDownIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="m6 9 6 6 6-6" /></Icon>
);
export const GlobeIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></Icon>
);
export const RepairIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4L14 13l-3-3Z" /></Icon>
);
export const ClockIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l4 2" /></Icon>
);
export const LayersIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="m12 3 9 5-9 5-9-5Z" /><path d="m3 13 9 5 9-5M3 17l9 5 9-5" /></Icon>
);
export const DevicesIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><rect x="2" y="4" width="14" height="10" rx="1" /><rect x="16" y="8" width="6" height="12" rx="1" /><path d="M6 18h6" /></Icon>
);
export const BookmarkIcon = (p: IconProps): ReactElement => (
  <Icon {...p}><path d="M6 3h12v18l-6-4-6 4Z" /></Icon>
);
