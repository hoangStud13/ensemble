// Small line icons taken from the workspace design (stroke icons, 24px grid).
import type { ReactNode } from "react";

function Svg({ size = 18, fill = false, children }: { size?: number; fill?: boolean; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? "currentColor" : "none"}
      stroke={fill ? "none" : "currentColor"}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const Glyph = {
  Frontend: ({ size = 14 }: { size?: number }) => (
    <Svg size={size}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18" />
    </Svg>
  ),
  Backend: ({ size = 14 }: { size?: number }) => (
    <Svg size={size}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
      <path d="M10 6.5h4a3 3 0 0 1 3 3V14" />
    </Svg>
  ),
  Chevron: ({ open }: { open: boolean }) => (
    <span className={`chevron ${open ? "chevron--open" : ""}`}>
      <Svg size={14}>
        <path d="M6 9l6 6 6-6" />
      </Svg>
    </span>
  ),
  Caret: ({ open }: { open: boolean }) => (
    <span className={`caret ${open ? "caret--open" : ""}`}>
      <Svg size={12}>
        <path d="M6 9l6 6 6-6" />
      </Svg>
    </span>
  ),
  Panel: ({ collapsed }: { collapsed: boolean }) => (
    <Svg size={18}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d={collapsed ? "M9 4v16M14 10l2 2-2 2" : "M9 4v16M16 10l-2 2 2 2"} />
    </Svg>
  ),
  Play: () => (
    <Svg size={14} fill>
      <path d="M7 4l13 8-13 8z" />
    </Svg>
  ),
  Stop: () => (
    <Svg size={14} fill>
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </Svg>
  ),
  Pointer: () => (
    <Svg>
      <path d="M5 3l14 8-6 2-3 6z" />
    </Svg>
  ),
  Target: () => (
    <Svg>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 1v3M12 20v3M1 12h3M20 12h3" />
    </Svg>
  ),
  Comment: () => (
    <Svg>
      <path d="M4 5h16v11H9l-5 4z" />
    </Svg>
  ),
  Sparkle: ({ size = 16 }: { size?: number }) => (
    <Svg size={size} fill>
      <path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z" />
    </Svg>
  ),
  Page: () => (
    <Svg size={16}>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" />
    </Svg>
  ),
};
