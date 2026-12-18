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
  Frame: () => (
    <Svg>
      <path d="M7 3v18M17 3v18M3 7h18M3 17h18" />
    </Svg>
  ),
  Text: () => (
    <Svg>
      <path d="M5 5h14M12 5v14" />
    </Svg>
  ),
  Note: () => (
    <Svg>
      <path d="M4 4h16v10l-6 6H4z" />
      <path d="M14 20v-6h6" />
    </Svg>
  ),
  AddNode: () => (
    <Svg>
      <rect x="3" y="6" width="18" height="12" rx="3" />
      <path d="M12 9v6M9 12h6" />
    </Svg>
  ),
  Connect: () => (
    <Svg>
      <circle cx="5" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
      <path d="M7 12h10" />
    </Svg>
  ),
  Cursor: ({ color }: { color: string }) => (
    <svg width="20" height="22" viewBox="0 0 20 22" style={{ display: "block", fill: color, stroke: "#fff", strokeWidth: 1.5 }}>
      <path d="M2 1.5v16.2l4.6-4.3 3 6.9 2.9-1.3-3-6.8h6.3z" />
    </svg>
  ),
  Logo: () => (
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
      <circle cx="9" cy="9" r="6" fill="#F76B15" />
      <circle cx="17" cy="9" r="6" fill="#3E63DD" opacity="0.9" />
      <circle cx="13" cy="17" r="6" fill="#B8F26B" opacity="0.9" />
    </svg>
  ),
  Page: () => (
    <Svg size={16}>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" />
    </Svg>
  ),
  /** Fit the whole canvas into view */
  Fit: () => (
    <Svg size={16}>
      <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
    </Svg>
  ),
};
