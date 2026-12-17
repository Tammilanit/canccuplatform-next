/// <reference lib="dom" />
/**
 * The fast lane's screen-look follow-ups (#1256), in Chromium, where the cascade and the boxes are
 * real: each test names the line of the issue it holds.
 */
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { timelineFields } from "../src/compose/timeline.js";
import { GAME, VIEWS, entry, inBox, start, stop } from "./box-fill-kit.js";
import type { State } from "./box-fill-kit.js";
import { aroundNow } from "./stack/day.mjs";
import { unitsOf } from "./stack/coming-hours.mjs";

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
  page.$eval(`.canccu-region--${id} > .canccu-widget`, (w) =>
    parseFloat(getComputedStyle(w).getPropertyValue("--canccu-u")),
  );

describe.skipIf(browser === undefined)("the screen-look follow-ups", { timeout: 60_000 }, () => {
  it("a pizza rule in the overlay band draws its note in the band's words, not small and grey", async () => {
    const food = VIEWS.food() as { view: Record<string, unknown> };
    const put = (state: State): void => {
      const band = state.regions.find((x) => x.id === "_overlay");
      if (band === undefined) throw new Error("no overlay band");
      band.claim = {
        override_id: "ov_pizza",
        hidden: false,
        role: "overlay",
        rank: 80,
        template: "pizza_placed",
        content: food.view,
        steps: null,
        sound: null,
        on_end: "resume",
        starts_at: new Date(Date.parse(state.time) - 1000).toISOString(),
        ends_at: null,
        expires_at: null,
      };
    };
    const got = await inBox("Pulse hero", { entry: VIEWS.countdown() }, async (page) => {
      const u = await unitOf(page, "hero");
      return page.$eval(
        ".canccu-region--_overlay .canccu-widget__detail",
        (d, unit) => ({
          size: parseFloat(getComputedStyle(d).fontSize) / unit,
          same: getComputedStyle(d).color === getComputedStyle(d.closest(".canccu-widget") ?? d).color,
        }),
        u,
      );
    }, "", put); // prettier-ignore
    expect(got.same).toBe(true);
    expect(got.size).toBeCloseTo(4.4, 1);
  });

  it("a theme's food template that prints a status in __meta outside a row keeps it", async () => {
    const shown = await inBox("Pulse rail", { entry: VIEWS.food() }, (page) =>
      page.$eval(".canccu-region--rail > .canccu-widget--food_status", (w) => {
        const meta = document.createElement("p");
        meta.className = "canccu-widget__meta";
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
      page.$eval(".canccu-region--right_now .canccu-widget__slot", (s) => ({
        name: getComputedStyle(s.querySelector(".canccu-widget__name") ?? s).whiteSpace,
        where: getComputedStyle(s.querySelector(".canccu-widget__where") ?? s).display,
      })),
      "", toStrip); // prettier-ignore
    expect(slot.name).not.toBe("nowrap");
    expect(slot.where).not.toBe("none");
  });

  it("a countdown in a Dashboard strip says when and counts on one line", async () => {
    const dir = await inBox("Dashboard grown box", { entry: VIEWS.countdown() }, (page) =>
      page.$eval(
        ".canccu-region--right_now .canccu-widget__count",
        (c) => getComputedStyle(c).flexDirection,
      ),
      "", toStrip); // prettier-ignore
    expect(dir).toBe("row");
  });

  it("a countdown with game art stays centred while its tracing ring is on", async () => {
    const withArt = entry("countdown", { ...(VIEWS.countdown() as { view: object }).view, game: GAME }); // prettier-ignore
    const moved = await inBox("Pulse hero", { entry: withArt }, (page) =>
      page.$eval(".canccu-region--hero > .canccu-widget--countdown", (w) => {
        const count = w.querySelector(".canccu-widget__count") ?? w;
        const before = count.getBoundingClientRect().top;
        const ring = document.createElement("span");
        ring.className = "canccu-fx-layer canccu-fx-layer--trace";
        w.append(ring);
        return count.getBoundingClientRect().top - before;
      }),
    );
    expect(Math.abs(moved)).toBeLessThan(1);
  });
});
