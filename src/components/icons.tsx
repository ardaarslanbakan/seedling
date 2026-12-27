import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const base = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const Logo = (p: P) => (
  <svg viewBox="0 0 64 64" {...p}>
    <rect width="64" height="64" rx="14" fill="#1f3d2b" />
    <path d="M32 52V30" stroke="#f2b632" strokeWidth="5" strokeLinecap="round" />
    <path d="M32 32c0-10 8-16 18-16 0 10-8 16-18 16z" fill="#7bc47f" />
    <path d="M32 36c0-8-6-13-15-13 0 8 6 13 15 13z" fill="#a8dba8" />
  </svg>
);

/** Growth stage 0 (seed) to 5 (planted). */
export const Plant = ({ stage, ...p }: P & { stage: number }) => (
  <svg viewBox="0 0 24 24" {...p}>
    <path d="M4 20h16" stroke="var(--ink-3)" strokeWidth="2" strokeLinecap="round" />
    {stage === 0 && <ellipse cx="12" cy="17.5" rx="3" ry="2" fill="#a07a4a" />}
    {stage >= 1 && <path d={`M12 20V${20 - Math.min(stage, 5) * 2.4}`} stroke="var(--leaf)" strokeWidth="2" strokeLinecap="round" />}
    {stage >= 2 && <path d="M12 16c0-3 2.5-4.5 5-4.5 0 3-2.5 4.5-5 4.5z" fill="var(--leaf)" />}
    {stage >= 3 && <path d="M12 14c0-3-2.5-4.5-5-4.5 0 3 2.5 4.5 5 4.5z" fill="var(--leaf)" />}
    {stage >= 4 && <path d="M12 11c0-2.6 2.2-4 4.4-4 0 2.6-2.2 4-4.4 4z" fill="var(--leaf)" />}
    {stage >= 5 && <circle cx="12" cy="7" r="2.6" fill="var(--sun)" />}
  </svg>
);

export const Drop = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" fill="currentColor" fillOpacity=".15" />
  </svg>
);
export const Flame = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z" fill="currentColor" fillOpacity=".2" />
  </svg>
);
export const Bolt = (p: P) => (
  <svg {...base} {...p}>
    <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" fill="currentColor" fillOpacity=".15" />
  </svg>
);
export const Alert = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 3 2 20h20L12 3z" fill="currentColor" fillOpacity=".12" />
    <path d="M12 10v4M12 17h.01" />
  </svg>
);
export const Heart = ({ filled = true, ...p }: P & { filled?: boolean }) => (
  <svg {...base} {...p} stroke="var(--bad)">
    <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill={filled ? 'var(--bad)' : 'none'} />
  </svg>
);
export const Speaker = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" fillOpacity=".15" />
    <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
  </svg>
);
export const Plus = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const Upload = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
  </svg>
);
export const Back = (p: P) => (
  <svg {...base} {...p}>
    <path d="M15 18l-6-6 6-6" />
  </svg>
);
export const Close = (p: P) => (
  <svg {...base} {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
export const Edit = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />
  </svg>
);
export const Trash = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </svg>
);
export const Gear = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
);
export const Download = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 4v12M7 11l5 5 5-5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
  </svg>
);
export const Pairs = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3" y="4" width="8" height="6" rx="2" fill="currentColor" fillOpacity=".15" />
    <rect x="13" y="14" width="8" height="6" rx="2" fill="currentColor" fillOpacity=".15" />
    <path d="M7 10v3a4 4 0 0 0 4 4h2" />
  </svg>
);
export const Wave = (p: P) => (
  <svg {...base} {...p}>
    <path d="M3 10v4M7 7v10M11 10v4M15 4v16M19 8v8" />
  </svg>
);
export const Balance = (p: P) => (
  <svg {...base} {...p}>
    <rect x="4" y="4" width="16" height="16" rx="4" fill="currentColor" fillOpacity=".12" />
    <path d="M8 12.5l3 3 5-6.5" />
  </svg>
);
export const Leaf = (p: P) => (
  <svg {...base} {...p}>
    <path d="M5 19C4 10 10 4 20 4c0 10-6 16-15 15z" fill="currentColor" fillOpacity=".15" />
    <path d="M5 19 14 10" />
  </svg>
);
export const Letters = (p: P) => (
  <svg {...base} {...p}>
    <path d="M3 17 7 7l4 10M4.4 13.5h5.2M15 7v10M15 12h2.5a2.5 2.5 0 0 1 0 5H15M15 7h2a2.5 2.5 0 0 1 0 5" />
  </svg>
);
export const Blocks = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3" y="8" width="8" height="8" rx="2" fill="currentColor" fillOpacity=".15" />
    <rect x="13" y="8" width="8" height="8" rx="2" />
    <path d="M11 12h2" />
  </svg>
);
export const Grid = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3" y="9" width="18" height="6" rx="1.5" fill="currentColor" fillOpacity=".15" />
    <path d="M9 3v18M15 3v18M9 3h6M9 21h6" />
  </svg>
);
