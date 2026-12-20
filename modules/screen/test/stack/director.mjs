// The Director's and the choreographer's frame strips (#447; contracts/screen.md, The Director;
// design guideline sheet 13), handed to the main zone's Pulse as screens.mjs hands its other
// views: the hero's features in turn with the thin line, a surge jumping the queue with the ring,
// and two boxes that would turn together pushed three seconds apart.
import { graphsScaled, turnsSettled } from "./dashboard.mjs";
import { dayTextOf } from "../../src/compose/day-text.ts";
import { graphOf } from "../../src/compose/graph.ts";
import { unitsOf } from "./coming-hours.mjs";
import { GAME, TILES, hoursFrom } from "./handed.mjs";

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const feature = (widget, view, dwell) => ({
  widget,
  template: null,
  embed: null,
  dwell_seconds: dwell,
  stale_after_seconds: null,
  view: { qr: null, stale: false, empty: false, ...view },
});

/**
 * "Today in numbers" as the server composes it at wind-down, with a day of sample counts: its day
 * the server's, in the event's zone at `nowMs`, so a shot never names another (#985).
 */
export const todayView = (timeZone, nowMs) => ({
  title: "Today in numbers",
  day_text: dayTextOf(nowMs, timeZone),
  online_peak: { count: 231, at: "2026-03-14T23:30:00Z", time_text: "01:30" },
  photos: 38,
  // In the Pulse hero, 8 of 12 columns wide.
  ...graphOf(hoursFrom(10, [40, 62, 88, 120, 150, 171, 160, 198, 231, 212]), unitsOf(8)),
});

/** Each strip: its view, its frames, and the gap before each frame after the first. */
export const DIRECTOR_STRIPS = [
  { view: "director-line", frames: 3 },
  { view: "director-ring", frames: 2 },
  { view: "choreographer", frames: 3 },
];

export const stripNames = (name, frames) =>
  Array.from({ length: frames }, (_, i) => `${name}-f${i + 1}`);

/** The hero's features: tonight's highlight (the demo's next item), the photo wall, the day. */
function features(s, dwell, since) {
  const hero = s.regions.find((r) => r.role === "hero");
  const next = hero?.idle_view?.view;
  if (next === undefined) throw new Error("the demo zone's hero has no next item to highlight");
  return {
    highlight: feature("countdown", { ...next, chip: null, highlight: true }, dwell),
    photo: feature("photo", { ...TILES[0], featured: false, featured_until: null, tiles: TILES }, dwell),
    today: feature("today_numbers", todayView(s.tenant.time_zone, Date.now()), dwell),
    surge: feature("hot_game", { game: GAME, players: 14, since }, dwell),
  }; // prettier-ignore
}

/**
 * The state each strip hands the page. The surge started 15 s before the strip, once: the page
 * polls the state again while it has no stream, and each answer must say the same.
 */
export function withDirector(view) {
  const since = ago(15_000);
  return (s) => {
    const f = features(s, 6, since);
    const hero =
      view === "director-line"
        ? { widgets: [f.highlight, f.photo, f.today], indicator: "line" }
        : view === "director-ring"
          ? { widgets: [f.highlight, f.photo, f.surge], indicator: "ring" }
          : // No highlight: the rail would give a countdown of the same item its run of show.
            { widgets: [f.photo, f.today], indicator: "line" };
    return {
      ...s,
      // No claim the stack holds (a moment an earlier shot left) covers the Director (#845).
      regions: s.regions.map((held) => {
        const r = { ...held, claim: null };
        if (r.role === "hero")
          return { ...r, ...hero, rotation: "director", order: hero.widgets.map((_, i) => i) };
        // Both turn every 6 s, so the choreographer has two changes to space.
        if (r.role === "rail" && view === "choreographer")
          return { ...r, widgets: r.widgets.map((w) => ({ ...w, dwell_seconds: 6 })) };
        return r;
      }),
    };
  };
}

/** Wait until `offsetMs` past the next whole multiple of `periodS` seconds of the clock. */
async function untilTurn(page, periodS, offsetMs) {
  const period = periodS * 1000;
  const wait = (period - (Date.now() % period) + offsetMs) % period;
  await page.waitForTimeout(wait);
}

/**
 * The hero's next feature as drawn, once it is one not in `seen`: its widget type. The
 * choreographer holds a turn up to 3 s past the clock's when another box just turned
 * (player/src/pacing.ts), so frames on the clock's turns missed "Today in numbers" (#845).
 */
async function nextFeature(page, seen) {
  const drawn = await page.waitForFunction(
    (seen) => {
      const shown = [...document.querySelectorAll(".lanstage-region--hero > .lanstage-widget.lanstage-is-active")]
        .filter((w) => !w.classList.contains("lanstage-slot--in") && !w.classList.contains("lanstage-slot--out"))
        .at(-1);
      const type = [...(shown?.classList ?? [])].find((c) => c.startsWith("lanstage-widget--"));
      return type !== undefined && !seen.includes(type) && type;
    },
    seen,
    { timeout: 30_000 },
  ); // prettier-ignore
  return drawn.jsonValue();
}

/**
 * The strip's frames. `director-line`: one frame in each feature's turn as the hero draws it, 2 s
 * in, so each feature shows with its line part filled; the first from a turn that starts while
 * the page watches. `director-ring`: the surge holds the hero, its ring 5 s fuller in the
 * second frame. `choreographer`: just before both turn, after the hero turned, after the rail did.
 * The first two take each frame once every fade has settled; the choreographer's show the turns.
 */
export async function directorStrip(page, view, shoot) {
  let graphs = 0;
  const frame = async (n) => {
    if (view !== "choreographer") await turnsSettled(page);
    await shoot(`f${n}`);
    graphs += await graphsScaled(page);
  };
  if (view === "director-ring") {
    await page.waitForSelector(
      ".lanstage-region--hero .lanstage-widget--hot_game.lanstage-is-active",
    );
    await page.waitForSelector(".lanstage-rotation--ring");
    await page.waitForTimeout(1000);
    await frame(1);
    await page.waitForTimeout(5000);
    return frame(2);
  }
  if (view === "director-line") {
    await page.waitForSelector(".lanstage-region--hero .lanstage-rotation__bar");
    // What is drawn now is left out once, so the first frame too is 2 s into its turn.
    let drawn = await nextFeature(page, []);
    const shot = [];
    for (const n of [1, 2, 3]) {
      drawn = await nextFeature(page, [drawn, ...shot]);
      shot.push(drawn);
      await page.waitForTimeout(2000);
      await frame(n);
    }
    // The line's turn passes "Today in numbers", whose graph must show its scale (#523).
    if (graphs === 0) throw new Error("director-line: no frame drew a graph");
    return;
  }
  await untilTurn(page, 6, 5000);
  await frame(1);
  await untilTurn(page, 6, 1500);
  await frame(2);
  await page.waitForTimeout(2800);
  await frame(3);
}
