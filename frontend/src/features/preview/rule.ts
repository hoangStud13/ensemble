// Bistro Wien booking rule (project.md §5, demo/bistro-wien/buchungsregel.md).

export type BookingMode = "direct" | "request" | "phone";

export const DIRECT_MAX = 6;
export const REQUEST_MAX = 12;
export const GUESTS_MIN = 1;
export const GUESTS_MAX = 20;
export const BISTRO_PHONE = "+43 1 234 56 78";

export function bookingMode(guests: number): BookingMode {
  if (guests <= DIRECT_MAX) return "direct";
  if (guests <= REQUEST_MAX) return "request";
  return "phone";
}

export const MODE_LABEL: Record<BookingMode, string> = {
  direct: "Direkt buchen",
  request: "Anfrage senden",
  phone: "Telefonnummer anzeigen",
};

/** QA cases incl. the boundaries 6/7 and 12/13. */
export const TEST_CASES: { guests: number; expected: BookingMode; note?: string }[] = [
  { guests: 1, expected: "direct" },
  { guests: 6, expected: "direct", note: "Grenzwert" },
  { guests: 7, expected: "request", note: "Grenzwert" },
  { guests: 12, expected: "request", note: "Grenzwert" },
  { guests: 13, expected: "phone", note: "Grenzwert" },
  { guests: 20, expected: "phone" },
];
