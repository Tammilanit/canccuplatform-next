// The Demo stack's coming hours (#785, #981): the line composed as the server does, for a box's
// width, from the fixture's run of show (day.mjs), so its checks look at a line at any hour.
import { timelineFields } from "../../src/compose/timeline.ts";
import { aroundNow } from "./day.mjs";

/** A box `columns` of 12 wide on a 16:9 screen, in units of its short side (layouts.ts, unitsWide). */
export const unitsOf = (columns) => (columns / 12) * (1600 / 9);

/**
 * The run of show cut short (#981, `…-short` shots): short names, and only the items that share
 * two lanes, all a small box draws (timeline.css), so it keeps its line.
 */
const SHORT_NAMES = { Dinner: "Food", "Demo Game Cup, semis": "Semis", "Pub quiz": "Quiz" };

/**
 * The hero on the coming hours alone (#785), composed by src/compose/timeline.ts for the hero's
 * width from the fixture's run of show placed around now (day.mjs, `aroundNow`). The server's own
 * line is empty late at night, and in the hero's rotation it waits its turn; held here, the axis
 * and label check (timeline-fit.mjs) looks at a timeline whatever the hour.
 */
export function withComingHours(s, short = false) {
  const hero = s.regions.find((r) => r.role === "hero");
  if (hero === undefined) throw new Error("the demo zone has no hero for the coming hours");
  const now = Date.now();
  const time = (iso) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: s.tenant.time_zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(Date.parse(iso)); // prettier-ignore
  const agenda = aroundNow(now).flatMap((i) => (!short ? [i] : i.title in SHORT_NAMES ? [{ ...i, title: SHORT_NAMES[i.title] }] : [])); // prettier-ignore
  const fields = timelineFields(agenda, {
    nowMs: now,
    timeZone: s.tenant.time_zone,
    zoneKey: s.zone?.key,
    unitsWide: unitsOf(hero.area.columns),
    orders: [],
    time,
  });
  if (fields === null) throw new Error("the fixture's run of show left the coming hours empty");
  const line = { widget: "agenda_timeline", template: null, embed: null, dwell_seconds: 3600, stale_after_seconds: null, view: { ...fields, qr: null, stale: false, empty: false } }; // prettier-ignore
  return {
    ...s,
    regions: s.regions.map((r) =>
      r === hero ? { ...r, claim: null, order: [r.widgets.length], widgets: [...r.widgets, line] } : r,
    ), // prettier-ignore
  };
}
