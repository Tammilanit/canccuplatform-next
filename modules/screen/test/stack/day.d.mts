// Types for day.mjs, which runs as plain JavaScript in the screenshot run.
export interface PlacedItem {
  title: string;
  kind: string;
  starts_at: string;
  ends_at: string;
  location: string;
  /** Minutes the fixture delays the item by once it is added; 0 for none. */
  delay: number;
}
/** The fixture's day around `now` on the event's date in `zone` (default UTC). */
export function placeDay(now: number, zone?: string): PlacedItem[];
/** How far `zone`'s wall clock is ahead of UTC at `at`, in ms. */
export function offsetOf(zone: string, at: number): number;
export function aroundNow(now: number): {
  id: string;
  title: string;
  kind: string;
  starts_at: string;
  ends_at: string;
  delay_minutes: number;
  location: string;
  visibility: string;
  status: string;
  zone: null;
}[];
