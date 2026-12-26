import type { ReactNode, SVGProps } from 'react';

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  size?: number;
}

function Svg({ size = 20, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconWall = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="6" rx="1" />
    <rect x="3" y="13" width="8" height="7" rx="1" />
    <rect x="13" y="13" width="8" height="7" rx="1" />
    <path d="M9 4v6M15 4v6M11 13v7" />
  </Svg>
);

export const IconTurret = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="11" cy="13" r="5.5" />
    <path d="M11 13l8-5M16 5h4v4M4 20l4-4" />
    <circle cx="11" cy="13" r="1.3" fill="currentColor" stroke="none" />
  </Svg>
);

export const IconAirbase = (p: IconProps) => (
  <Svg {...p}>
    <path d="M21 12l-8-2V5.5a1.5 1.5 0 00-3 0V10l-7 2v2l7-1v4l-2.5 1.5V20l4-1 4 1v-1.5L14 17v-4l7 1z" />
  </Svg>
);

export const IconSurvey = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8" />
    <circle cx="12" cy="12" r="3.5" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3M12 12l4-4" />
  </Svg>
);

export const IconRepair = (p: IconProps) => (
  <Svg {...p}>
    <path d="M14.5 5.5a4.5 4.5 0 00-5.8 5.8L3 17l4 4 5.7-5.7a4.5 4.5 0 005.8-5.8l-2.9 2.9-2.5-.5-.5-2.5z" />
  </Svg>
);

export const IconPause = (p: IconProps) => (
  <Svg {...p}>
    <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
    <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
  </Svg>
);

export const IconPlay = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 4.5l12 7.5-12 7.5z" fill="currentColor" stroke="none" />
  </Svg>
);

export const IconSoundOn = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 9v6h4l5 4V5L8 9z" />
    <path d="M16 9a4 4 0 010 6M18.5 6.5a7.5 7.5 0 010 11" />
  </Svg>
);

export const IconSoundOff = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 9v6h4l5 4V5L8 9z" />
    <path d="M17 9l5 6M22 9l-5 6" />
  </Svg>
);

export const IconSave = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 3h11l3 3v15H5z" />
    <path d="M8 3v6h7V3M8 21v-7h8v7" />
  </Svg>
);

export const IconMenu = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Svg>
);

export const IconClose = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);

export const IconHelp = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.2 9a2.9 2.9 0 115.1 1.9c-.9.8-2.3 1.2-2.3 2.6" />
    <circle cx="12" cy="17.2" r="1" fill="currentColor" stroke="none" />
  </Svg>
);

export const IconSkull = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3a8 8 0 00-5 14.2V20h3l1-2 1 2 1-2 1 2h3v-2.8A8 8 0 0012 3z" />
    <circle cx="9" cy="11" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="15" cy="11" r="1.6" fill="currentColor" stroke="none" />
  </Svg>
);

export const IconShield = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
    <path d="M8.5 12l2.5 2.5 4.5-5" />
  </Svg>
);

export const IconCrosshair = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="7" />
    <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
    <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
  </Svg>
);

export const IconWarning = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3l10 18H2z" />
    <path d="M12 9v5" />
    <circle cx="12" cy="17.5" r="1" fill="currentColor" stroke="none" />
  </Svg>
);

export const IconTrash = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
  </Svg>
);

export const IconChevronRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9 5l7 7-7 7" />
  </Svg>
);

export const IconExpand = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </Svg>
);

export const IconBuild = (p: IconProps) => (
  <Svg {...p}>
    <path d="M14.5 6.2a4 4 0 00-5.1 5.1L4 16.7V20h3.3l5.4-5.4a4 4 0 005.1-5.1l-2.5 2.5-2.3-.4-.4-2.3z" />
  </Svg>
);

export const IconResearch = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9.5 3h5M10.5 3v6L5.6 17.8A1.7 1.7 0 007.1 20.4h9.8a1.7 1.7 0 001.5-2.6L13.5 9V3" />
    <path d="M8 15h8" />
  </Svg>
);

export const IconSettings = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="12" r="2" />
    <circle cx="17" cy="17" r="2" />
  </Svg>
);

export const IconLock = (p: IconProps) => (
  <Svg {...p}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 018 0v3" />
  </Svg>
);

export const IconInfo = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5" />
    <circle cx="12" cy="7.8" r="1.05" fill="currentColor" stroke="none" />
  </Svg>
);

export const IconChart = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 20V4M4 20h16" />
    <rect x="7.5" y="12" width="3" height="5" rx="0.6" />
    <rect x="12.5" y="8" width="3" height="9" rx="0.6" />
    <rect x="17" y="5" width="3" height="12" rx="0.6" />
  </Svg>
);

export const IconCheck = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 12.5l4.4 4.4L19 6.8" />
  </Svg>
);

export const IconInfoBadge = IconInfo;

export const IconChevronDown = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 9l7 7 7-7" />
  </Svg>
);

export const IconArrowLeft = (p: IconProps) => (
  <Svg {...p}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Svg>
);

export const IconUser = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="8" r="3.6" />
    <path d="M4.8 20.2c.7-3.8 3.4-5.9 7.2-5.9s6.5 2.1 7.2 5.9" />
  </Svg>
);

export const IconUsers = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="9" cy="8.5" r="3.1" />
    <path d="M3.2 19.5c.5-3.2 2.7-5 5.8-5s5.3 1.8 5.8 5" />
    <circle cx="17" cy="9.5" r="2.4" />
    <path d="M15.4 14.8c2.8-.2 4.8 1.3 5.4 4.1" />
  </Svg>
);

export const IconMods = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10.5 4.5a2.1 2.1 0 014.1 0v1.2h3.1a1.3 1.3 0 011.3 1.3v3.1h1.2a2.1 2.1 0 010 4.1H19v3.1a1.3 1.3 0 01-1.3 1.3h-3.1v-1.2a2.1 2.1 0 00-4.1 0v1.2H7.4a1.3 1.3 0 01-1.3-1.3v-3.1h1.2a2.1 2.1 0 000-4.1H6.1V7a1.3 1.3 0 011.3-1.3h3.1z" />
  </Svg>
);

export const IconDisplay = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="4.5" width="18" height="12" rx="2" />
    <path d="M8.5 20h7M12 16.5V20" />
  </Svg>
);

export const IconGauge = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4.2 17.5a8.5 8.5 0 1115.6 0" />
    <path d="M12 13.5l4-4" />
    <circle cx="12" cy="14" r="1.5" fill="currentColor" stroke="none" />
  </Svg>
);

export const IconBolt = (p: IconProps) => (
  <Svg {...p}>
    <path d="M13 2.5L5.5 13H11l-1 8.5L18.5 10H13z" />
  </Svg>
);

export const IconGlobe = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17M12 3.5c2.6 2.3 3.9 5.1 3.9 8.5S14.6 18.2 12 20.5c-2.6-2.3-3.9-5.1-3.9-8.5S9.4 5.8 12 3.5z" />
  </Svg>
);

export const IconCompass = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M15.4 8.6l-2.1 4.7-4.7 2.1 2.1-4.7z" />
  </Svg>
);
export const IconTrophy = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 4h8v5a4 4 0 01-8 0V4z" />
    <path d="M8 5.5H5V7a3 3 0 003 3M16 5.5h3V7a3 3 0 01-3 3M12 13v4M9 20h6M10 17h4" />
  </Svg>
);

export const IconChat = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 5.5h16a1.5 1.5 0 011.5 1.5v9a1.5 1.5 0 01-1.5 1.5H10l-4.5 3v-3H4A1.5 1.5 0 012.5 16V7A1.5 1.5 0 014 5.5z" />
    <path d="M7 9.5h10M7 12.5h7" />
  </Svg>
);

export const IconSearch = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="10.8" cy="10.8" r="6.3" />
    <path d="M15.5 15.5L21 21" />
  </Svg>
);

export const IconRefresh = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 7v5h-5" />
    <path d="M18.2 16.5a7.5 7.5 0 11.6-8.1L20 12" />
  </Svg>
);

export const IconServer = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.5" y="4" width="17" height="6.5" rx="1.6" />
    <rect x="3.5" y="13.5" width="17" height="6.5" rx="1.6" />
    <path d="M7 7.3h.01M7 16.8h.01M11 7.3h6M11 16.8h6" />
  </Svg>
);

export const IconSwitch = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4" />
  </Svg>
);

export const IconEdit = (p: IconProps) => (
  <Svg {...p}>
    <path d="M13.5 5.5l5 5M4.5 19.5l1-4.6L16.8 3.6a1.6 1.6 0 012.3 0l1.3 1.3a1.6 1.6 0 010 2.3L9.1 18.5z" />
    <path d="M4 20h16" />
  </Svg>
);

export const IconUpload = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 16V4M7.5 8.5L12 4l4.5 4.5M4.5 15v3.5a1 1 0 001 1h13a1 1 0 001-1V15" />
  </Svg>
);
