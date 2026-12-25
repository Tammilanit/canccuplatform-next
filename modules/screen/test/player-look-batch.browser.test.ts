/// <reference lib="dom" />
/**
 * The fast lane's screen-look follow-ups (#1256), in Chromium, where the cascade and the boxes are
 * real: each test names the line of the issue it holds.
 */
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { timelineFields } from "../src/compose/timeline.js";
import {
  GAME,
  VIEWS,
  WIDE_FONT,
  entry,
  filled,
  inBox,
  poolEntry,
  start,
  stateFor,
  stop,
} from "./box-fill-kit.js";
import type { State } from "./box-fill-kit.js";
import { aroundNow } from "./stack/day.mjs";
import { unitsOf } from "./stack/coming-hours.mjs";
import { draw, synthwaveCss, themeCss, tick } from "./player-browser.js";

const browser = await start();
afterAll(stop);

/** A strip beside a grown hero: two of the Dashboard's twelve rows, wide (dashboard.css). */
const STRIP = { column: 5, row: 2, columns: 8, rows: 2 };
const toStrip = (state: State): void => {
  const r = state.regions.find((x) => x.id === "right_now");
  if (r !== undefined) r.area = STRIP;
};

/** The screen's unit of the region's widget, in px. */
const unitOf = (page: Page, id: string): Promise<number> =>
  page.$eval(`.lanstage-region--${id} > .lanstage-widget`, (w) =>
    parseFloat(getComputedStyle(w).getPropertyValue("--lanstage-u")),
  );

/** Puts a pizza rule's food view in the overlay band, as a moment rule hands it. */
const bandWith =
  (content: Record<string, unknown>) =>
  (state: State): void => {
    const band = state.regions.find((x) => x.id === "_overlay");
    if (band === undefined) throw new Error("no overlay band");
    band.claim = {
      override_id: "ov_pizza",
      hidden: false,
      role: "overlay",
      rank: 80,
      template: "pizza_placed",
      content,
      steps: null,
      sound: null,
      on_end: "resume",
      starts_at: new Date(Date.parse(state.time) - 1000).toISOString(),
      ends_at: null,
      expires_at: null,
    };
  };

describe.skipIf(browser === undefined)("the screen-look follow-ups", { timeout: 60_000 }, () => {
  it("a pizza rule in the overlay band draws its note in the band's words, not small and grey", async () => {
    const food = VIEWS.food() as { view: Record<string, unknown> };
    const put = bandWith(food.view);
    const got = await inBox("Pulse hero", { entry: VIEWS.countdown() }, async (page) => {
      const u = await unitOf(page, "hero");
      return page.$eval(
        ".lanstage-region--_overlay .lanstage-widget__detail",
        (d, unit) => ({
          size: parseFloat(getComputedStyle(d).fontSize) / unit,
          same: getComputedStyle(d).color === getComputedStyle(d.closest(".lanstage-widget") ?? d).color,
        }),
        u,
      );
    }, "", put); // prettier-ignore
    expect(got.same).toBe(true);
    expect(got.size).toBeCloseTo(4.4, 1);
  });

  it('a pizza rule in the overlay band draws "Order closes at" in the band\'s words too (#1585)', async () => {
    const food = VIEWS.food() as { view: Record<string, unknown> };
    const got = await inBox("Pulse hero", { entry: VIEWS.countdown() }, async (page) => {
      const u = await unitOf(page, "hero");
      return page.$eval(
        ".lanstage-region--_overlay > .lanstage-widget--food_status .lanstage-widget__label",
        (d, unit) => ({
          text: d.textContent,
          size: parseFloat(getComputedStyle(d).fontSize) / unit,
          same: getComputedStyle(d).color === getComputedStyle(d.closest(".lanstage-widget") ?? d).color,
        }),
        u,
      );
    }, "", bandWith(food.view)); // prettier-ignore
    expect(got.text).toContain("Order closes at");
    expect(got.same).toBe(true);
    expect(got.size).toBeCloseTo(4.4, 1);
  });

  it("a pizza rule in the overlay band draws its heading and pizzeria in the band's colour, in Synthwave too (#1585)", async () => {
    const food = VIEWS.food() as { view: Record<string, unknown> };
    for (const css of ["", await synthwaveCss()]) {
      const got = await inBox("Pulse hero", { entry: VIEWS.countdown() }, (page) =>
        page.$eval(".lanstage-region--_overlay > .lanstage-widget--food_status", (w) => {
          const colour = (s: string) => {
            const el = w.querySelector(s);
            return el === null ? null : getComputedStyle(el).color;
          };
          return { band: getComputedStyle(w).color, title: colour(".lanstage-widget__title"), name: colour(".lanstage-widget__name") }; // prettier-ignore
        }),
      css, bandWith(food.view)); // prettier-ignore
      expect(got.title).toBe(got.band);
      expect(got.name).toBe(got.band);
    }
  });

  it("a theme's food template that prints a status in __meta outside a row keeps it", async () => {
    const shown = await inBox("Pulse rail", { entry: VIEWS.food() }, (page) =>
      page.$eval(".lanstage-region--rail > .lanstage-widget--food_status", (w) => {
        const meta = document.createElement("p");
        meta.className = "lanstage-widget__meta";
        meta.textContent = "Open";
        w.append(meta);
        return getComputedStyle(meta).display;
      }),
    );
    expect(shown).not.toBe("none");
  });

  it("the coming hours in a thin Dashboard strip wrap the name and show the place", async () => {
    const now = Date.parse(new Date().toISOString());
    const view = timelineFields(aroundNow(now), {
      nowMs: now,
      timeZone: "Europe/Helsinki",
      zoneKey: undefined,
      unitsWide: unitsOf(STRIP.columns),
      orders: [],
      time: (iso) =>
        new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Helsinki", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(Date.parse(iso)), // prettier-ignore
    });
    if (view === null) throw new Error("the coming hours are empty");
    const slot = await inBox("Dashboard grown box", { entry: entry("agenda_timeline", view) }, (page) =>
      page.$eval(".lanstage-region--right_now .lanstage-widget__slot", (s) => ({
        name: getComputedStyle(s.querySelector(".lanstage-widget__name") ?? s).whiteSpace,
        where: getComputedStyle(s.querySelector(".lanstage-widget__where") ?? s).display,
      })),
      "", toStrip); // prettier-ignore
    expect(slot.name).not.toBe("nowrap");
    expect(slot.where).not.toBe("none");
  });

  it("a countdown in a Dashboard strip says when and counts on one line", async () => {
    const dir = await inBox("Dashboard grown box", { entry: VIEWS.countdown() }, (page) =>
      page.$eval(
        ".lanstage-region--right_now .lanstage-widget__count",
        (c) => getComputedStyle(c).flexDirection,
      ),
      "", toStrip); // prettier-ignore
    expect(dir).toBe("row");
  });

  it("a countdown with game art stays centred while its tracing ring is on", async () => {
    const withArt = entry("countdown", { ...(VIEWS.countdown() as { view: object }).view, game: GAME }); // prettier-ignore
    const moved = await inBox("Pulse hero", { entry: withArt }, (page) =>
      page.$eval(".lanstage-region--hero > .lanstage-widget--countdown", (w) => {
        const count = w.querySelector(".lanstage-widget__count") ?? w;
        const before = count.getBoundingClientRect().top;
        const ring = document.createElement("span");
        ring.className = "lanstage-fx-layer lanstage-fx-layer--trace";
        w.append(ring);
        return count.getBoundingClientRect().top - before;
      }),
    );
    expect(Math.abs(moved)).toBeLessThan(1);
  });
  it("a countdown is not fitted again each second as its digits tick", async () => {
    const keys = await inBox("Dashboard box", { entry: VIEWS.countdown() }, async (page) => {
      const key = () =>
        page.$eval(".lanstage-region--right_now > .lanstage-widget--countdown", (w) => (w as HTMLElement).dataset.fit); // prettier-ignore
      const first = await key();
      await tick(page, 1000);
      return [first, await key()];
    });
    expect(keys[0]).toBeDefined();
    expect(keys[1]).toBe(keys[0]);
  });

  it("Right now is fitted again when a trend arrow comes while its numbers stay", async () => {
    const still = VIEWS.stats() as { view: Record<string, unknown> };
    const keys = await inBox("Dashboard box", { entry: still }, async (page) => {
      const key = () =>
        page.$eval(".lanstage-region--right_now > .lanstage-widget--stats", (w) => (w as HTMLElement).dataset.fit); // prettier-ignore
      const first = await key();
      const next = entry("stats", { ...still.view, in_voice_trend: "up", checked_in_trend: "up" });
      await draw(page, stateFor("Dashboard box", { entry: next }));
      await tick(page, 0);
      return [first, await key()];
    });
    expect(keys[0]).toBeDefined();
    expect(keys[1]).not.toBe(keys[0]);
  });

  it("every pickup note gives way before the pizzerias' names step down", async () => {
    const food = VIEWS.food() as { view: Record<string, unknown> };
    const note = "Pick up at the side door by the car park";
    const orders = [1, 2].map((seq) => ({
      state: "open",
      seq,
      pizzeria_name: `Demo Pizzeria ${String(seq)}`,
      status_text: "Open · closes 18:11",
      detail_text: note,
    }));
    const got = await inBox("Dashboard hero", { entry: entry("food_status", { ...food.view, orders }) }, (page) =>
      page.$eval(".lanstage-region--hero > .lanstage-widget--food_status", (w) => ({
        down: (w as HTMLElement).style.getPropertyValue("--lanstage-fit"),
        notes: [...w.querySelectorAll<HTMLElement>(".lanstage-widget__detail")].map((d) => d.dataset.clamp ?? "whole"),
      })),
    ); // prettier-ignore
    // A step down while a note still shows is the bug: the names shrank for a note that could go.
    if (got.down !== "1") expect(got.notes).toEqual(["gone", "gone"]);
    expect(got.notes).toContain("gone");
  });
  it("a lone game's grown count line stays inside a narrow box", async () => {
    const narrow = (state: State): void => {
      const r = state.regions.find((x) => x.id === "right_now");
      if (r !== undefined) r.area = { column: 5, row: 7, columns: 2, rows: 5 };
    };
    // A big event's hours: the count is wider than the box at the number step.
    const games = poolEntry("top_games", 1) as { view: { games: Record<string, unknown>[] } };
    games.view.games = games.view.games.map((g) => ({ ...g, hours: 12345 }));
    for (const [type, held] of [
      ["now_playing", poolEntry("now_playing", 1)],
      ["top_games", games],
    ] as const) {
      const out = await inBox("Dashboard box", { entry: held }, (page) =>
        page.$eval(`.lanstage-region--right_now > .lanstage-widget--${type}`, (w) => {
          const box = w.getBoundingClientRect();
          return [...w.querySelectorAll(".lanstage-widget__row .lanstage-widget__meta")]
            .map((m) => m.getBoundingClientRect())
            .filter((r) => r.width > 0 && (r.left < box.left - 1 || r.right > box.right + 1))
            .map((r) => `${String(Math.round(r.left - box.left))}..${String(Math.round(r.right - box.left))} of ${String(Math.round(box.width))}`);
        }),
        "", narrow); // prettier-ignore
      expect(out, type).toEqual([]);
    }
  });
  it("the event-name card in a rail or hero draws its name at the title step, as designed", async () => {
    for (const [box, id] of [
      ["Pulse rail", "rail"],
      ["Pulse hero", "hero"],
    ] as const) {
      const size = await inBox(box, { entry: entry("logo", { url: null, name: "Demo Event", zone_name: null }) }, async (page) => {
        const u = await unitOf(page, id);
        return page.$eval(`.lanstage-region--${id} .lanstage-widget__name`, (n, unit) => parseFloat(getComputedStyle(n).fontSize) / unit, u);
      }); // prettier-ignore
      expect(size, box).toBeCloseTo(5.5, 1);
    }
  });
  it("an idle logo in the ticker's one-row band keeps its name at the band step, as the header's", async () => {
    const logo = entry("logo", { url: null, name: "Demo Event", zone_name: null });
    const idle = (state: State): void => {
      const t = state.regions.find((x) => x.id === "ticker");
      if (t !== undefined) Object.assign(t, { widgets: [logo], order: [0], claim: null });
    };
    const size = await inBox("Pulse rail", { entry: logo }, async (page) => {
      const u = await unitOf(page, "ticker");
      return page.$eval(".lanstage-region--ticker .lanstage-widget__name", (n, unit) => parseFloat(getComputedStyle(n).fontSize) / unit, u);
    }, "", idle); // prettier-ignore
    expect(size).toBeCloseTo(4.4, 1);
  });
  it("Arcade's hero countdown takes the player's fit, never a size the theme pins", async () => {
    const css = (await WIDE_FONT) + (await themeCss("arcade", ["arcade.css"]));
    // A narrow hero (a theme's own layout): the digits at a whole em a figure need a smaller step.
    const narrow = (state: State): void => {
      const r = state.regions.find((x) => x.id === "hero");
      if (r !== undefined) r.area = { ...(r.area as object), columns: 4 };
    };
    const got = await inBox("Dashboard hero", { entry: VIEWS.countdown() }, (page) =>
      page.$eval(".lanstage-region--hero > .lanstage-widget--countdown", (w) => ({
        fit: getComputedStyle(w).getPropertyValue("--lanstage-fit").trim(),
        wide: w.scrollWidth > w.clientWidth,
      })),
      css, narrow); // prettier-ignore
    expect(got.wide, got.fit).toBe(false);
    // One of the fit's own steps (fit-text.ts), not a size the theme pins.
    expect([1, 0.85, 0.72, 0.6, 0.5]).toContain(Number(got.fit));
  });
  it("the hour by day's ring round the busiest hour is drawn whole, in the last row too", async () => {
    // A week, the busiest hour in its last row, over the hours' labels.
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day_text, d) => ({
      day_text,
      cells: Array.from({ length: 24 }, (_, h) => ({ level: h % 10, state: d === 6 && h === 12 ? "peak" : "past" })), // prettier-ignore
    }));
    const view = { type: "hour_by_day", metric: "online", label: "Online · hour by day", meta: "busiest Sat 12:00", shape: "bars", days, scale: [], points: [] }; // prettier-ignore
    for (const [box, css] of [
      ["Pulse hero", ""],
      ["Pulse rail", ""],
      ["Dashboard box", ""],
      ["Dashboard box", await synthwaveCss()],
    ] as const) {
      const out = await inBox(box, { entry: entry("activity_graph", view) }, (page) =>
        page.$eval(".lanstage-widget__cell--peak", (cell) => {
          const s = getComputedStyle(cell);
          const reach = parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset);
          const r = cell.getBoundingClientRect();
          // Every ancestor that clips: the ring must lie inside each.
          const cut: string[] = [];
          for (let el = cell.parentElement; el !== null; el = el.parentElement) {
            const c = getComputedStyle(el);
            if (c.overflow === "visible" && c.overflowY === "visible" && c.overflowX === "visible") continue;
            const a = el.getBoundingClientRect();
            if (r.bottom + reach > a.bottom + 0.5 || r.top - reach < a.top - 0.5 || r.left - reach < a.left - 0.5 || r.right + reach > a.right + 0.5)
              cut.push(el.className);
          }
          return cut;
        }),
        css,
      ); // prettier-ignore
      expect(out, box).toEqual([]);
    }
  });
  it("the hour by day over a day's window fills the Pulse hero as one centred group", async () => {
    const days = ["Fri", "Sat"].map((day_text, d) => ({
      day_text,
      cells: Array.from({ length: 24 }, (_, h) => ({ level: h % 10, state: d === 1 && h === 12 ? "peak" : "past" })), // prettier-ignore
    }));
    const view = { type: "hour_by_day", metric: "online", label: "Online · hour by day", meta: "busiest Sat 12:00", shape: "bars", days, scale: [], points: [] }; // prettier-ignore
    const f = await filled("Pulse hero", { entry: entry("activity_graph", view) });
    // Two rows of a week's grid are this graph's sparse case: player-box-sparse's limit (0.43 before).
    expect(f.emptyDown).toBeLessThanOrEqual(0.4);
    expect(f.whole).toBe(true);
  });
});
