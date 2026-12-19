// The living stage's strips (#787 D10–D13; sheets 03 and 04), handed to the main zone's Pulse as
// living.mjs hands its own: the background over a day (morning, the evening's peak, late night)
// and the hype low and high. Each frame is its own state, the page reloaded for it: the time of
// day comes from the event's time zone, handed so that its clock reads the frame's hour now.
import { timelineFields } from "../../src/compose/timeline.ts";
import { turnsSettled } from "./dashboard.mjs";
import { unitsOf } from "./coming-hours.mjs";
import { keyArt } from "./handed.mjs";

/** The game's art as the server sends it, blurred; the demo cover stands in (handed-stage.mjs). */
const blurred = keyArt(18);

export const STAGE_FRAMES = {
  "living-day": [
    { hour: 8, part: "morning", look: "glows", level: "calm", hype: { level: 0.1, phase: "quiet" } },
    { hour: 21, part: "day", look: "particles", level: "party", hype: { level: 1, phase: "live" }, game: true },
    { hour: 1, part: "late", look: "waves", level: "calm", hype: { level: 0, phase: "quiet" } },
  ],
  "living-hype": [
    { hour: 18, part: "day", look: "particles", level: "calm", hype: { level: 0.1, phase: "quiet" } },
    { hour: 22, part: "day", look: "particles", level: "party", hype: { level: 1, phase: "live" }, game: true },
  ],
}; // prettier-ignore

/** The frame the next state is handed for; each strip starts at its first. */
let frame = 0;

/** An `Etc/GMT` zone whose clock reads `hour` now (its sign is the offset's reverse). */
function zoneAt(hour) {
  const d = (((hour - new Date().getUTCHours()) % 24) + 24) % 24;
  const offset = d > 14 ? d - 24 : d;
  return offset === 0 ? "Etc/GMT" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
}

/**
 * The coming hours as the server composes them in `zone` (#981): the server wrote the line's hour
 * times in the event's own zone, so a frame that moves the clock draws it again from its items,
 * which keep their instants, as do its food marks. Without it the morning and the late night showed the afternoon's line.
 */
function lineIn(w, area, zone) {
  // The run of show's Hours page (#1088) is the same line, drawn again the same way.
  if (w.widget === "agenda_now" && w.view.hours && area !== undefined) {
    const hours = lineIn({ widget: "agenda_timeline", view: w.view.hours }, area, zone).view;
    return { ...w, view: { ...w.view, hours } };
  }
  if (w.widget !== "agenda_timeline" || w.view.empty || area === undefined) return w;
  const time = (iso) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(Date.parse(iso)); // prettier-ignore
  const items = w.view.items.map((i, n) => ({ id: `ai_${n}`, title: i.name, kind: i.kind, starts_at: i.starts_at, ends_at: i.ends_at, delay_minutes: 0, location: i.place, visibility: "public", status: "scheduled", zone: null })); // prettier-ignore
  const fields = timelineFields(items, { nowMs: Date.now(), timeZone: zone, zoneKey: undefined, unitsWide: unitsOf(area.columns), orders: w.view.marks.map((m) => ({ state: "open", closes_at: m.at })), time }); // prettier-ignore
  return fields === null ? w : { ...w, view: { ...w.view, ...fields } };
}

export function withStageLife(view) {
  frame = 0;
  return (s) => {
    const f = STAGE_FRAMES[view][frame];
    const stage = s.display?.stage ?? { phase: "build_up", kind: null, tint: null };
    const zone = zoneAt(f.hour);
    return {
      ...s,
      tenant: { ...s.tenant, time_zone: zone },
      regions: s.regions.map((r) => ({ ...r, widgets: r.widgets.map((w) => lineIn(w, r.area, zone)) })),
      // One look a frame: a look with no cycle, so the frame shows the one it is named for.
      theme: { ...s.theme, backdrop: { looks: [f.look], game_art: true, daylight: true, hype: true } },
      display: {
        ...s.display,
        motion_level: f.level,
        hype: { ...f.hype, item: null },
        stage: { ...stage, game: f.game ? { url: blurred, scrim: 0.7 } : null },
      },
    }; // prettier-ignore
  };
}

/** Each frame once its look, time of day and hype are drawn and the game's art has faded in. */
export async function stageStrip(page, view, shoot) {
  for (const [i, f] of STAGE_FRAMES[view].entries()) {
    frame = i;
    if (i > 0) await page.reload();
    const want = `.lanstage-stage--look-${f.look}.lanstage-stage--daylight-${f.part}.lanstage-stage--hype-${f.hype.phase}`;
    await page.waitForSelector(`.lanstage-stage${want}${f.game ? ".lanstage-stage--game" : ""}`, {
      state: "attached",
    });
    await page.evaluate(() => document.fonts.ready);
    // The daylight's 2 s and the game art's 3 s fades.
    await page.waitForTimeout(3500);
    // Never mid-turn: a frame caught in a crossfade shows two items over each other.
    await turnsSettled(page);
    await shoot(`f${i + 1}`);
  }
}
