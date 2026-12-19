/// <reference lib="dom" />
/**
 * A fitted box redrawn in place with new data is never painted at its unfitted size (#1185). The
 * redraw (`refillSlot`) copies the fresh widget's `style` onto the slot, so the fits' inline
 * results (`--lanstage-fit`, `--lanstage-fit-cols`/`-rows`) are gone for a moment; `Screen.tick` fits
 * every box again later in the same task (`fitAll`), before the browser can paint. Each case draws
 * new data through `Screen.draw` (whose tick redraws in place) and measures in that same task, with
 * no frame yielded, and again on the next animation frame: both must be the fitted size. A reading
 * straight after `refillSlot` alone would catch a state that is never painted.
 */
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { WIDE_FONT, entry, inBox, start, stateFor, stop } from "./box-fill-kit.js";
import type { Box, Holds } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

type Json = Record<string, unknown>;

/** The digits, or the list, as drawn: what an unfitted frame would show larger or in one column. */
interface Look {
  /** The measured parts' type sizes, in px. */
  sizes: number[];
  /** The parts' union, in px. */
  width: number;
  height: number;
  /** The slot's fit results, as the fits leave them inline. */
  fit: string;
  cols: string;
  rows: string;
  text: string;
}

interface Redrawn {
  before: Look;
  sameTask: Look;
  nextFrame: Look;
  /** The digits with the fit's results taken off: the frame #1185 feared. */
  unfitted: Look;
  /** The slot is the element that was there before: the redraw was in place, not a new draw. */
  inPlace: boolean;
}

/**
 * `next` drawn over what `page` shows, through `Screen.draw` as a live screen's update is: the
 * region's widget measured before, in the same task as the draw, on the next frame, and unfitted.
 */
function redraw(page: Page, region: string, parts: string, next: unknown): Promise<Redrawn> {
  return page.evaluate(
    async ({ id, sel, state }) => {
      const slotOf = () => {
        const el = document.querySelector<HTMLElement>(
          `.lanstage-region--${id} > .lanstage-widget`,
        );
        if (el === null) throw new Error(`the region ${id} shows no widget`);
        return el;
      };
      const look = () => {
        const slot = slotOf();
        const els = [...slot.querySelectorAll<HTMLElement>(sel)].filter(
          (el) => el.getClientRects().length > 0,
        );
        if (els.length === 0) throw new Error(`no ${sel} drawn in ${id}`);
        const rects = els.map((el) => el.getBoundingClientRect());
        const style = slot.style;
        return {
          sizes: els.map((el) => parseFloat(getComputedStyle(el).fontSize)),
          width: Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left)),
          height: Math.max(...rects.map((r) => r.bottom)) - Math.min(...rects.map((r) => r.top)),
          fit: style.getPropertyValue("--lanstage-fit"),
          cols: style.getPropertyValue("--lanstage-fit-cols"),
          rows: style.getPropertyValue("--lanstage-fit-rows"),
          text: slot.textContent,
        };
      };
      const screen = (window as unknown as { lanstageScreen: { draw(s: unknown): HTMLElement } })
        .lanstageScreen;
      const before = look();
      const slot = slotOf();
      screen.draw(state);
      // Same task: no frame has been painted since the redraw.
      const sameTask = look();
      const inPlace = slotOf() === slot;
      await new Promise<void>((done) =>
        requestAnimationFrame(() => {
          done();
        }),
      );
      const nextFrame = look();
      const s = slotOf().style;
      for (const v of ["--lanstage-fit", "--lanstage-fit-cols", "--lanstage-fit-rows"])
        s.removeProperty(v);
      slotOf().removeAttribute("data-lanstage-down");
      slotOf().removeAttribute("data-fit-columns");
      const unfitted = look();
      return { before, sameTask, nextFrame, unfitted, inPlace };
    },
    { id: region, sel: parts, state: next },
  );
}

const BOX: Box = "Dashboard box";
const REGION = "right_now";

/** The countdown of box-fill-kit's VIEWS, to a start `minutes` from the pool's now. */
const countdown = (minutes: number): Json => {
  const e = entry("countdown", {
    label: "Demo Game Cup, semis",
    target_at: "",
    ends_text: "20:30",
    kind: "tournament",
    description: null,
    game: null,
    chip: null,
  }) as Json & { view: Json };
  e.view.target_at = new Date(Date.parse(stateFor(BOX, { entry: e }).time) + minutes * 60_000).toISOString(); // prettier-ignore
  return e;
};

const NICKS = ["Nova", "Kestrel", "Juno", "Pike", "Vega", "Orion", "Lyra", "Talon", "Ember"];

/**
 * A leaderboard of `n` players, their points `bonus` up: new scores for the same players. Short
 * names, so the cascade sets them in columns whole on every page, two-digit ranks too (#1188).
 */
const board = (n: number, bonus: number): Json =>
  entry("leaderboard", {
    title: "Cup standings",
    rows: Array.from({ length: n }, (_, i) => ({
      rank: String(i + 1),
      name: `${(NICKS[i % NICKS.length] ?? "Nova").slice(0, 3)}${String(i)}`,
      points: String(100 - i + bonus),
    })),
  });

const drawnOver = (first: Holds, next: Holds, parts: string, css = ""): Promise<Redrawn> =>
  inBox(BOX, first, (page) => redraw(page, REGION, parts, stateFor(BOX, next)), css);

describe.skipIf(browser === undefined)(
  "a fitted box redrawn in place",
  { timeout: 120_000 },
  () => {
    it("paints the countdown's new count at its fitted size, never larger", async () => {
      const r = await drawnOver(
        { entry: countdown(61) },
        { entry: countdown(62) },
        ".lanstage-widget__big",
        await WIDE_FONT,
      );
      // The widest display font steps the count down: unfitted, its digits would draw larger.
      expect(Math.max(...r.unfitted.sizes)).toBeGreaterThan(Math.max(...r.before.sizes));
      expect(r.inPlace, "redrawn in place").toBe(true);
      expect(r.sameTask.text, "the new count is drawn").not.toBe(r.before.text);
      for (const [when, look] of [
        ["in the redraw's task", r.sameTask],
        ["on the next frame", r.nextFrame],
      ] as const) {
        // prettier-ignore
        expect(look.sizes, when).toEqual(r.before.sizes);
        expect(look.fit, when).toBe(r.before.fit);
        expect(look.height, when).toBeCloseTo(r.before.height, 0);
      }
    });

    it("paints a list's new scores in its fitted columns and rows", async () => {
      const r = await drawnOver(
        { entry: board(60, 0) },
        { entry: board(60, 7) },
        ".lanstage-widget__row:not(.lanstage-widget__row--off)",
      );
      // The cascade condensed the list into columns: unfitted, it would draw in one, and taller.
      expect(Number(r.before.cols)).toBeGreaterThan(1);
      expect(r.unfitted.cols).toBe("");
      expect(r.inPlace, "redrawn in place").toBe(true);
      expect(r.sameTask.text, "the new scores are drawn").not.toBe(r.before.text);
      for (const [when, look] of [
        ["in the redraw's task", r.sameTask],
        ["on the next frame", r.nextFrame],
      ] as const) {
        // prettier-ignore
        expect([look.cols, look.rows], when).toEqual([r.before.cols, r.before.rows]);
        expect(look.sizes, when).toEqual(r.before.sizes);
        expect(look.width, when).toBeCloseTo(r.before.width, 0);
        expect(look.height, when).toBeCloseTo(r.before.height, 0);
      }
    });
  },
);
