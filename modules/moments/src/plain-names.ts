/**
 * What the Moments pages call a stored key (#1697): a class, a region role and a calendar day in
 * the organiser's words. The keys stay as they are in the rows, the API and the CSV.
 */
import type { Class } from "./arbiter.js";

export const CLASS_NAMES: Record<Class, string> = {
  emergency: "Emergency",
  stream: "Stream",
  announcement: "Announcement",
  spotlight: "Crew spotlight",
  storyboard: "Storyboard",
  tournament: "Tournament",
  finals: "Finals",
  hot_game: "Hot game",
  reactions: "Reactions",
  ticker: "Ticker",
};

/**
 * A region role in the crew's words (#1697), on On air's pill and in History; the hero is the
 * screen's main spot. The stored role keeps its key.
 */
export const ROLE_NAMES: Record<string, string> = {
  full: "Full screen",
  hero: "Main spot",
  rail: "Rail",
  venue_rail: "Venue rail",
  ticker: "Ticker",
  overlay: "Overlay",
};
export const roleName = (role: string): string => ROLE_NAMES[role] ?? role.replaceAll("_", " ");

/** A chart day ("2026-12-28") in the event's date style, "Mon 28 Dec" (#1697); a calendar date, so UTC. */
const DAY = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
export const dayText = (date: string): string => {
  const t = Date.parse(`${date}T12:00:00Z`);
  return Number.isNaN(t) ? date : DAY.format(t).replace(",", "");
};
