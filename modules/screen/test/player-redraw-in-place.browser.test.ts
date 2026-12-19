/// <reference lib="dom" />
/**
 * A box redrawn in place ends as a fresh draw of the same data (#1148): every after-draw pass
 * marks the box it fitted (rows fit and its "Other games" count, rows grow, the cascade's key and
 * page, the header chips and the centre line), and a mark kept from the last data held the box
 * in the last data's fit (#1136: rows grow, PR #1008; the header's centre line, PR #1112). In
 * Chromium, where the passes measure: one page draws the first data and then the second over it,
 * in place; another draws the second at once. Every box, its marks, classes and styles and those
 * of all it holds, must be the same on both.
 */
import { readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, plainCss, screenPage, tick } from "./player-browser.js";

type Json = Record<string, unknown>;
interface State extends Json {
  time: string;
  regions: { id: string; order: number[]; widgets: Json[] }[];
}

const PULSE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    landscape: State;
  }
).landscape;

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const entry = (widget: string, view: Json): Json => ({
  widget,
  template: null,
  embed: null,
  dwell_seconds: 45,
  stale_after_seconds: null,
  view: { qr: null, stale: false, empty: false, ...view },
});

const NAMES = ["Nova", "Kestrel", "Juno", "Pike", "Vega", "Orion", "Lyra", "Talon", "Ember"];

/** `n` games now played, `others` playing the rest: the rows fit folds what its box cannot hold. */
const playing = (n: number, prefix: string, others: number): Json =>
  entry("now_playing", {
    available: true,
    games: Array.from({ length: n }, (_, i) => ({
      game_id: `g_${String(i)}`,
      name: `${prefix} ${String(i + 1)}`,
      players: 30 - i,
    })),
    others: { players: others },
  });

/** Top games of `names`: one or two grow into their box, while their names stay whole. */
const top = (names: string[]): Json =>
  entry("top_games", {
    window_hours: 96,
    games: names.map((name, i) => ({
      game_id: `g_${String(i)}`,
      name,
      rank: i + 1,
      hours: 100 - i * 5,
      level: 10 - i,
      move: "flat",
    })),
  });

/** A leaderboard the cascade pages: `n` players, named from `shift` on. */
const board = (n: number, shift: number): Json =>
  entry("leaderboard", {
    title: "Cup standings",
    rows: Array.from({ length: n }, (_, i) => ({
      rank: String(i + 1),
      name: `${NAMES[(i + shift) % NAMES.length] ?? "Nova"}${String(i + shift)}`,
      points: String(100 - i),
    })),
  });

const chip = (look: number): Json => ({
  kind: "food",
  label: "Food",
  text: "Order closes",
  time: "20:00",
  detail: null,
  at: `2026-03-14T20:00:0${String(look)}Z`,
});

/** The Pulse with a box for each pass that marks one: `look` picks the first or second data. */
function pulse(look: 1 | 2): State {
  const state = structuredClone(PULSE);
  // No motion: a sweep queued on new data is a passing effect, not the box's fit.
  state.display = { ...(state.display as Json), motion: "none", motion_level: "calm" };
  const set = (id: string, widget: Json) => {
    const region = state.regions.find((r) => r.id === id);
    if (region === undefined) throw new Error(`the fixture has no ${id}`);
    region.order = [0];
    region.widgets = [widget];
  };
  // A name too long to grow first, short ones then: the rows grow only if the last fit is gone.
  const LONG = "An Exceptionally Long Demo Game Name That Takes Far More Than Two Lines".repeat(3);
  set("hero", look === 1 ? top([LONG, `${LONG} II`]) : top(["Demo Game 1", "Demo Game 2"]));
  set("rail", look === 1 ? playing(12, "Demo Game", 40) : playing(12, "Another Game", 7));
  set("venue_rail", board(60, look === 1 ? 0 : 5));
  for (const r of state.regions)
    for (const w of r.widgets as { widget: string; view: Json }[]) {
      // The logo draws the same in both: only data it does not show is new (the centre line).
      if (w.widget === "logo") w.view = { ...w.view, zone_name: "Main hall", seq: look };
      // The chips draw the same too: the header's items lose their places on the centre line.
      if (w.widget === "clock") w.view = { ...w.view, chips: [chip(look)] };
    }
  return state;
}

/** Every box's widget and all it holds: tag, classes, marks and styles, in document order. */
function boxes(page: Page): Promise<Record<string, string[]>> {
  return page.evaluate(() => {
    const out: Record<string, string[]> = {};
    for (const w of document.querySelectorAll<HTMLElement>(".lanstage-region > .lanstage-widget")) {
      const id = [...(w.parentElement?.classList ?? [])].find((c) => c.startsWith("lanstage-region--")); // prettier-ignore
      const els = [w, ...w.querySelectorAll("*")];
      out[id ?? "?"] = els.map((el) => {
        const attrs = [...el.attributes]
          .map((a) => `${a.name}=${a.value}`)
          .sort()
          .join(" ");
        return `${el.tagName.toLowerCase()} ${attrs}`;
      });
    }
    return out;
  });
}

/** Lets the fades and entrances end and a tick fit what they leave, as a live screen's next second does. */
async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(600);
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished),
    ),
  );
  await tick(page, 0);
}

describe.skipIf(browser === undefined)("a redraw in place", { timeout: 60_000 }, () => {
  it("ends every box as a fresh draw of the same data", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const css = await plainCss();
    const now = Date.parse(PULSE.time);
    const redrawn = await screenPage(browser, code, [1920, 1080], now, css);
    const fresh = await screenPage(browser, code, [1920, 1080], now, css);
    try {
      await draw(redrawn, pulse(1));
      await settle(redrawn);
      const first = await boxes(redrawn);
      await draw(redrawn, pulse(2));
      await settle(redrawn);
      await draw(fresh, pulse(2));
      await settle(fresh);
      const want = await boxes(fresh);
      // Each pass marked its box in the first data, so a mark kept from it would show here.
      const marks = Object.values(first).flat().join(" ");
      for (const mark of [
        "data-rows-fit",
        "data-others",
        "data-rows-grow",
        "data-fit-key",
        "data-chips-key",
        "data-line-fit",
      ])
        // prettier-ignore
        expect(marks, mark).toContain(`${mark}=`);
      expect(await boxes(redrawn)).toEqual(want);
    } finally {
      await redrawn.close();
      await fresh.close();
    }
  });
});

/** The Pulse under a full-screen Info that stays alive, started 0.5 s before the state's time. */
function announced(body: string): State {
  const state = structuredClone(PULSE);
  state.display = { ...(state.display as Json), motion: "lively", motion_level: "lively" };
  const startsAt = new Date(Date.parse(PULSE.time) - 500).toISOString();
  const region = state.regions.find((r) => r.id === "_full") as Json | undefined;
  if (region === undefined) throw new Error("the fixture has no _full");
  region.claim = {
    override_id: "ov_full", hidden: false, role: "full", rank: 100, template: "announcement",
    content: { title: "The raffle at 21", body, level: "info", starts_at: startsAt },
    steps: null, sound: null, on_end: "resume", starts_at: startsAt, ends_at: null, expires_at: null,
  }; // prettier-ignore
  return state;
}

/**
 * The card's own motion (announce-motion.css): its entrance, its frame's light and the drifting
 * ground with its particles, not a passing glow on new words. `note` keeps them on `window`;
 * `held` counts the noted ones that still run, `fresh` the ones started since (a restart is a new
 * animation).
 */
function motionOf(
  page: Page,
  note: boolean,
): Promise<{ held: number; fresh: number; names: string[] }> {
  return page.evaluate((keep) => {
    const w = window as unknown as { lanstageNoted?: CSSAnimation[] };
    const box = document.querySelector(".lanstage-region--_full > .lanstage-widget");
    const own = document.getAnimations().filter((a): a is CSSAnimation => {
      const target = (a.effect as KeyframeEffect | null)?.target ?? null;
      if (!(a instanceof CSSAnimation) || !a.animationName.startsWith("lanstage-ann-"))
        return false;
      return target !== null && box?.contains(target) === true;
    });
    if (keep) w.lanstageNoted = own;
    const noted = w.lanstageNoted ?? [];
    return {
      held: noted.filter((a) => own.includes(a) && a.playState === "running").length,
      fresh: own.filter((a) => !noted.includes(a)).length,
      names: [...new Set(own.map((a) => a.animationName))].sort(),
    };
  }, note);
}

/** An edit `ms` on, as a live screen draws it: the same box takes the new words in place. */
async function edit(page: Page, ms: number, body: string): Promise<void> {
  await page.evaluate((step) => {
    (window as unknown as { lanstageNow: number }).lanstageNow += step;
  }, ms);
  await draw(page, announced(body));
  await page.waitForTimeout(100);
  expect(await page.textContent(".lanstage-region--_full > .lanstage-widget")).toContain(body);
}

describe.skipIf(browser === undefined)(
  "a live announcement redrawn in place",
  { timeout: 60_000 },
  () => {
    // prettier-ignore
    it("carries on its entrance, its frame's light and its drifting ground", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const page = await screenPage(browser, code, [1920, 1080], Date.parse(PULSE.time), await plainCss()); // prettier-ignore
    try {
      await draw(page, announced("Tickets at the info desk"));
      await page.waitForTimeout(100);
      const entering = await motionOf(page, true);
      expect(entering.names).toEqual(["lanstage-ann-drift", "lanstage-ann-flash", "lanstage-ann-rise", "lanstage-ann-slide"]); // prettier-ignore
      // 0.3 s in, inside the entrance's 2 s: it neither restarts nor ends.
      await edit(page, 300, "Tickets at the bar");
      expect(await motionOf(page, false)).toEqual({ ...entering, fresh: 0 });
      // Past the entrance the frame breathes; an edit 40 s in keeps its breath and the drift.
      await tick(page, 2000);
      await page.waitForTimeout(100);
      const alive = await motionOf(page, true);
      expect(alive.names).toEqual(["lanstage-ann-breathe", "lanstage-ann-drift", "lanstage-ann-rise"]);
      await edit(page, 40_000, "Tickets at the door");
      expect(await motionOf(page, false)).toEqual({ ...alive, fresh: 0 });
    } finally {
      await page.close();
    }
  });
  },
);
