import type { Role } from "../lib/types";

/** Minimal line glyphs per role, 24px grid, drawn with currentColor. */
const GLYPHS: Record<Role, React.ReactNode> = {
  // clipboard with a short checklist
  pm: (
    <>
      <rect x="5" y="4.5" width="14" height="16" rx="2" />
      <path d="M9 4.5V3.5h6v1" />
      <path d="M8.5 10l1.5 1.5L12.5 9M8.5 15.5l1.5 1.5 2.5-2.5M14.5 10.5h2M14.5 16h2" />
    </>
  ),
  // browser window with a layout
  frontend: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M3.5 8.5h17M9.5 8.5v11" />
    </>
  ),
  // two stacked server units
  backend: (
    <>
      <rect x="4" y="4.5" width="16" height="6.5" rx="1.75" />
      <rect x="4" y="13" width="16" height="6.5" rx="1.75" />
      <path d="M7.5 7.75h.01M7.5 16.25h.01M11 7.75h5.5M11 16.25h5.5" />
    </>
  ),
  // circle with a check mark
  qa: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M8.5 12.25l2.25 2.25 4.75-4.75" />
    </>
  ),
};

export function RoleIcon({ role, size = 22, className }: { role: Role; size?: number; className?: string }) {
  return (
    <span className={`role-icon ${className ?? ""}`} style={{ width: size, height: size }}>
      <svg
        width={Math.round(size * 0.68)}
        height={Math.round(size * 0.68)}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {GLYPHS[role]}
      </svg>
    </span>
  );
}
