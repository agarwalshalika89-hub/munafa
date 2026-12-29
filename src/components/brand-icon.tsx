/**
 * Icons from public/brand/icons, inlined so the stroke is currentColor.
 * tests/unit/brand.test.ts checks these stay the same as the files.
 */
export const ICON_PATHS = {
  calendar: "M4 5H20V21H4Z M8 3V7 M16 3V7 M5 10H19",
  delete: "M3 6H21 M6 6L7 21H17L18 6 M9 6V3H15V6 M10 10V17 M14 10V17",
  expense: "M5 19L19 5 M8 5H19V16",
  goal: "M2 9L12 4L22 9L12 14Z M6 12V17Q12 22 18 17V12 M22 9V17",
  home: "M3 10L12 3L21 10V20Q21 21 20 21H15V14H9V21H4Q3 21 3 20Z",
  income: "M19 5L5 19 M5 8V19H16",
  insights: "M4 20V14H7V20Z M11 20V9H14V20Z M18 20V4H21V20Z",
  khata: "M5 3H18Q20 3 20 5V19Q20 21 18 21H5Z M3 7H7 M3 12H7 M3 17H7 M11 8H16 M11 12H14",
  listen: "M3 9H7L12 5V19L7 15H3Z M16 8Q20 12 16 16 M19 5Q25 12 19 19",
  mic: "M9 5A3 3 0 0 1 15 5V12A3 3 0 0 1 9 12Z M5 11V12A7 7 0 0 0 19 12V11 M12 19V22 M9 22H15",
  next: "M9 6L15 12L9 18",
  oil: "M10 3H15V7H10Z M10 7L6 12V21H18V12L15 7 M7 13H17 M7 17H17",
  potato: "M4 10C1 16 4 22 10 21S22 14 21 8S9 0 4 10Z M8 12H8.5 M14 7H14.5 M13 16H13.5",
  profile: "M16 7A4 4 0 1 1 8 7A4 4 0 1 1 16 7 M4 21C4 12 20 12 20 21Z",
  shop: "M2 9L4 4H20L22 9Q20 14 17 10Q14 14 12 10Q9 14 7 10Q4 14 2 9 M4 12V20H20V12 M9 20V15H15V20",
  stop: "M7 5H17Q19 5 19 7V17Q19 19 17 19H7Q5 19 5 17V7Q5 5 7 5Z",
  trend: "M3 17L9 11L13 15L21 6 M15 6H21V12",
  udhaar: "M3 12V5H21V12Z M10 8.5H14 M3 17H7L11 20H16L21 16 M7 17L10 15H14L16 17",
} as const;

export type IconName = keyof typeof ICON_PATHS;

export function BrandIcon({ name, className = "h-6 w-6" }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
