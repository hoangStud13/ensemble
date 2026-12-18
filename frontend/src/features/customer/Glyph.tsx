// Line icons used in the customer profile.
const paths = {
  "timeline": "M6 3a2 2 0 1 0 0 4 2 2 0 1 0 0-4 M6 10a2 2 0 1 0 0 4 2 2 0 1 0 0-4 M6 17a2 2 0 1 0 0 4 2 2 0 1 0 0-4 M6 7v3 M6 14v3 M12 5h8 M12 12h6 M12 19h8",
  "list": "M4 5h1 M4 12h1 M4 19h1 M9 5h11 M9 12h11 M9 19h11",
  "chat": "M21 12a9 9 0 0 1-13 8l-6 2 2-6a9 9 0 1 1 17-4z M8 11h8 M8 15h5",
  "pin": "M19 10q0 5-7 12-7-7-7-12a7 7 0 1 1 14 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  "globe": "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M2 12h20 M12 2q-8 10 0 20 8-10 0-20",
  "phone": "M6 3H4Q2 3 3 8a18 18 0 0 0 13 13q5 1 5-1v-4l-5-2-2 2a15 15 0 0 1-6-6l2-2-2-5z",
  "plus": "M5 12h14M12 5v14",
  "right": "M9 6l6 6-6 6",
  "down": "M6 9l6 6 6-6",
  "x": "M6 6l12 12M6 18 18 6",
  "file": "M14 2H5v20h14V7z M14 2v6h5 M9 12h6 M9 16h4",
  "spark": "M10 4q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9z M19 2v6 M16 5h6",
  "check": "M4 12l5 5L20 6",
  "building": "M4 21V4h11v17M15 10h5v11M2 21h20M8 8h3M8 12h3M8 16h3",
  "copy": "M9 9h12v12H9z M5 15H3V3h12v2",
  "back": "M20 12H4M10 6l-6 6 6 6",
  "clock": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2"
};

export function Glyph({ name }: { name: keyof typeof paths }) {
  return (
    <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
