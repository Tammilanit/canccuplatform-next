/// <reference lib="dom" />
/**
 * The run of show in a large box (#1439): the Hero layout's hero (12 × 10 cells) takes it from the
 * pool for one turn of its Director cycle, and its Next page drew a rail's small lines at the top
 * over an empty foot, 41 % of the box (test/stack/clear.mjs, `panelFilled`). With that much room
 * it draws at the type scale's agenda sizes and its rows share the box, as sparse lists do (#980);
 * a rail its rows fill keeps frame 10b's small lines, and one with a single row grows. In a
 * turning box its footer stays clear of the rotation's bar and dots, as the coming hours' axis
 * does (#1102).
 */
import { afterAll, describe, expect, it } from "vitest";
import { POOL_NOW } from "./pool-facts.js";
import { entry, inBox, measure, partsOf, start, stop } from "./box-fill-kit.js";
import type { State } from "./box-fill-kit.js";
import { tick } from "./player-browser.js";
import { collectSamples, judgePage } from "./stack/readability.mjs";

const browser = await start();
afterAll(stop);

const NOW = POOL_NOW.getTime();
const ahead = (min: number) => new Date(NOW + min * 60_000).toISOString();
const row = (i: number, name: string, min: number, state = "next", delay = 0) => ({
  id: `it_${String(i)}`,
  name,
  state,
  starts_text: `${String(18 + Math.floor(min / 60))}:${String(min % 60).padStart(2, "0")}`,
  ends_text: "23:00",
  starts_at: ahead(min),
  ends_at: ahead(min + 60),
  delay_minutes: delay,
  location: "Café",
  kind: "activity",
});

/** The demo day as the stack shows it a few minutes past a quarter hour (test/stack/day.mjs). */
const DAY = {
  title: "Run of show",
  heading: "Run of show",
  page: "Next",
  pages: [{ state: "on" }, { state: "off" }],
  hours: { items: [], empty: false, page: "Hours", pages: [{ state: "off" }, { state: "on" }] },
  items: [row(0, "Dinner", -30, "now"), row(1, "Demo Game Cup, semis", 71, "delayed", 15)],
  later: [row(2, "Board games corner", 86), row(3, "Pub quiz", 146)],
};
/** From the kit's clock to the start of a Next page (run-of-show.ts: Next 12 s, Hours 10 s). */
const TO_NEXT = (22_000 - (NOW % 22_000)) % 22_000;

/**
 * The Hero layout (compose/layouts.ts): the Pulse's hero over all twelve columns, and under it the
 * one-row band of the rail, which shows its idle logo while the hero shows the run of show
 * (hero-rail.ts). The hero's turn and a countdown after it, so the rotation's bar and dots show.
 */
function heroLayout(state: State): void {
  const logo = state.regions.find((r) => r.id === "header")?.widgets[0];
  state.layout = { ...(state.layout as Record<string, unknown>), id: "hero", name: "Hero" };
  state.regions = state.regions.filter((r) => !["rail", "venue_rail", "venue_rail-2", "ticker"].includes(r.id)); // prettier-ignore
  const hero = state.regions.find((r) => r.id === "hero");
  if (hero === undefined || logo === undefined) throw new Error("the Pulse state has no hero or logo"); // prettier-ignore
  hero.area = { column: 1, row: 2, columns: 12, rows: 10 };
  const countdown = entry("countdown", { label: "Doors open", target_at: ahead(60), ends_text: null, kind: "other", description: null, game: null, chip: null }); // prettier-ignore
  hero.widgets = [...hero.widgets, countdown];
  hero.order = [0, 1];
  hero.cycle_started_at = POOL_NOW.toISOString();
  const band = { column: 1, row: 12, columns: 12, rows: 1 };
  state.regions.push({ ...hero, id: "rail", role: "rail", area: band, widgets: [logo], order: [0], rotation: "sequence" }); // prettier-ignore
}

/** The Next page of `box`'s run of show, measured, with its footer and the rotation's marks. */
async function nextPage(
  box: "Pulse hero" | "Pulse rail",
  edit?: (s: State) => void,
  day: typeof DAY = DAY,
) {
  const id = box === "Pulse hero" ? "hero" : "rail";
  return inBox(
    box,
    { entry: entry("agenda_now", day) },
    async (page) => {
      await tick(page, TO_NEXT + 500);
      await page.waitForTimeout(400);
      const marks = await page.evaluate((regionId) => {
        const top = (sel: string) =>
          document.querySelector(`.lanstage-region--${regionId} ${sel}`)?.getBoundingClientRect();
        return {
          foot:
            top("> .lanstage-widget.lanstage-is-active > .lanstage-widget__pages")?.bottom ?? null,
          rotation: top("> .lanstage-rotation")?.top ?? null,
          logo: ((band, name) =>
            band !== null &&
            name !== null &&
            name.top >= band.top - 1 &&
            name.bottom <= band.bottom + 1)(
            document.querySelector(".lanstage-region--rail")?.getBoundingClientRect() ?? null,
            document
              .querySelector(".lanstage-region--rail .lanstage-widget--logo .lanstage-widget__name")
              ?.getBoundingClientRect() ?? null,
          ),
        };
      }, id);
      const problems = judgePage(await page.evaluate(collectSamples));
      return { ...(await measure(page, id)), problems, ...marks };
    },
    "",
    edit,
  );
}

describe.skipIf(browser === undefined)(
  "the run of show in a large box",
  { timeout: 60_000 },
  () => {
    it("fills the Hero layout's hero: its rows grown and spread over the box", async () => {
      const f = await nextPage("Pulse hero", heroLayout);
      expect(f.emptyDown, "the widest empty band down (#980: a quarter)").toBeLessThanOrEqual(0.25);
      const size = (part: string) => Math.min(...partsOf(f, part).map((p) => p.size)) / f.unit;
      // The type scale's agenda sizes (type-scale-roles.css): its lines at the title step, not at
      // the frames' small meta step of a rail.
      expect(size("name"), "the smallest name, in units").toBeGreaterThanOrEqual(5.5);
      expect(f.whole, "every part inside the box").toBe(true);
      expect(f.problems, "the screen's text, as the screen shots judge it").toEqual([]);
    });

    // One item left in the day (#1587): the grown rows' even spread left two empty bands around
    // the lone card. The card fills the box instead, as a lone game does (sparse-lists.css).
    it("fills the Hero layout's hero with one item left, its time and title a step larger", async () => {
      const f = await nextPage("Pulse hero", heroLayout, { ...DAY, items: DAY.items.slice(1), later: [] }); // prettier-ignore
      expect(f.emptyDown, "the widest empty band down (#980: a quarter)").toBeLessThanOrEqual(0.25);
      const size = (part: string) => Math.min(...partsOf(f, part).map((p) => p.size)) / f.unit;
      expect(size("name"), "the title, in units: the number step").toBeGreaterThanOrEqual(8);
      expect(size("starts"), "the time, in units: the display step").toBeGreaterThanOrEqual(16);
      expect(f.whole, "every part inside the box").toBe(true);
      expect(f.problems, "the screen's text, as the screen shots judge it").toEqual([]);
    });

    // #1613 (the lead's look at PR #1626's shots): the lone card's title was small in a mostly
    // empty card. It takes the largest step it fits whole at, in two lines at most, never under
    // the time's; "in …" and the delay a step under it.
    const lone = (name: string) => ({
      ...DAY,
      items: [row(1, name, 71, "delayed", 15)],
      later: [],
    });
    const LONG = "Demo Game Cup grand final, best of three, on the main stage";
    const lines = (f: { parts: { top: number }[] }) => new Set(f.parts.map((p) => Math.round(p.top))).size; // prettier-ignore
    for (const [what, name, least] of [
      ["a short title at the display step", "Demo Game Cup, semis", 16],
      ["a long title as large as it fits", LONG, 8],
    ] as const) {
      it(`gives the lone card in the Hero layout's hero ${what}, as large as its time`, async () => {
        const f = await nextPage("Pulse hero", heroLayout, lone(name));
        const size = (part: string) => Math.max(...partsOf(f, part).map((p) => p.size)) / f.unit;
        expect(size("name"), "the title, in units").toBeGreaterThanOrEqual(least);
        expect(size("name"), "the title against the time").toBeGreaterThanOrEqual(size("starts"));
        expect(lines({ parts: partsOf(f, "name") }), "the title's lines").toBeLessThanOrEqual(2);
        expect(size("in"), "how long until it, a step under the title").toBeLessThan(size("name"));
        expect(size("delay"), "the delay, as large as how long until it").toBe(size("in"));
        expect(f.emptyDown, "the widest empty band down (#980: a quarter)").toBeLessThanOrEqual(0.25); // prettier-ignore
        expect(f.whole, "every part inside the box").toBe(true);
        expect(f.problems, "the screen's text, as the screen shots judge it").toEqual([]);
      });
    }

    it("keeps its footer clear of the turning hero's bar and dots", async () => {
      const f = await nextPage("Pulse hero", heroLayout);
      expect(f.rotation, "the hero's rotation marks").not.toBeNull();
      expect(f.foot ?? Infinity).toBeLessThanOrEqual(f.rotation ?? -Infinity);
    });

    it("draws the band's idle logo whole under it", async () => {
      const f = await nextPage("Pulse hero", heroLayout);
      expect(f.problems.filter((p) => p.includes("lanstage-region--rail"))).toEqual([]);
      expect(f.logo, "the band's logo name inside the band").toBe(true);
    });

    it("keeps a rail's small lines (frame 10b)", async () => {
      const f = await nextPage("Pulse rail");
      const names = partsOf(f, "name").map((p) => p.size / f.unit);
      expect(Math.max(...names), "the largest name, in units: under the title step").toBeLessThan(
        5.5,
      );
    });

    // A rail's small lines are for a rail its rows fill: one row alone would leave most of it
    // empty, so it grows as any box with room to spare does (#980).
    it("grows a rail with one row into its room", async () => {
      const f = await nextPage("Pulse rail", undefined, { ...DAY, items: DAY.items.slice(0, 1), later: [] }); // prettier-ignore
      expect(f.emptyDown, "the widest empty band down (#980: a quarter)").toBeLessThanOrEqual(0.25);
      const names = partsOf(f, "name").map((p) => p.size / f.unit);
      expect(Math.min(...names), "the name, in units: the title step").toBeGreaterThanOrEqual(5.5);
      expect(f.whole, "every part inside the box").toBe(true);
    });

    // #1613 (from #1615): a long title left the rail ungrown, its name cut at the meta step over
    // an empty band of 0.38.
    it("grows a rail with one next item of a long title, uncut", async () => {
      const f = await nextPage("Pulse rail", undefined, lone(LONG));
      expect(f.emptyDown, "the widest empty band down (#980: a quarter)").toBeLessThanOrEqual(0.25);
      const names = partsOf(f, "name").map((p) => p.size / f.unit);
      expect(Math.min(...names), "the name, in units: past the rail's meta step").toBeGreaterThan(
        3.4,
      );
      expect(f.whole, "every part inside the box").toBe(true);
      expect(f.problems, "the screen's text, as the screen shots judge it").toEqual([]);
    });

    // The lone card's steps (#1587, #1613) are taken only where they fit: in a rail the hero's
    // largest cut its title, which used to drop the grown rows too, back to small lines over an
    // empty band.
    it("grows a rail with one next item, at a step it fits whole", async () => {
      const f = await nextPage("Pulse rail", undefined, { ...DAY, items: DAY.items.slice(1), later: [] }); // prettier-ignore
      expect(f.emptyDown, "the widest empty band down (#980: a quarter)").toBeLessThanOrEqual(0.25);
      const names = partsOf(f, "name").map((p) => p.size / f.unit);
      expect(Math.min(...names), "the name, in units: the title step").toBeGreaterThanOrEqual(5.5);
      expect(f.whole, "every part inside the box").toBe(true);
      expect(f.problems, "the screen's text, as the screen shots judge it").toEqual([]);
    });
  },
);
