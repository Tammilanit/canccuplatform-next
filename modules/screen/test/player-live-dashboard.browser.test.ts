/// <reference lib="dom" />
/**
 * The lead's paired screen of #1023 (Synthwave, 2560 × 1440, after #1020), its words placeholders:
 * Top games with a long first name, an Info box whose heading takes three lines in Audiowide, the
 * graph, the coming hours and Right now. In Chromium, in the default look and in Synthwave, at
 * 1920 × 1080 and 2560 × 1440, the layout guard (packages/ui) finds nothing: no text cut or past
 * its box, and every box heading in one face, one size and at one height in its box.
 */
import { readFile } from "node:fs/promises";
import { layoutProblems, screenStill } from "@lanstage/ui/layout-guard.js";
import type { LayoutProblem } from "@lanstage/ui/layout-guard.js";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { timelineFields } from "../src/compose/timeline.js";
import {
  bundle,
  draw,
  launch,
  plainCss,
  screenPage,
  synthwaveCss,
  tick,
} from "./player-browser.js";

const STATE = JSON.parse(
  await readFile(new URL("fixtures/dashboard-state.json", import.meta.url), "utf8"),
) as Record<string, unknown> & { time: string };
const T = Date.parse(STATE.time);
const iso = (minutes: number) => new Date(T + minutes * 60_000).toISOString();

const widget = (type: string, view: Record<string, unknown>) => ({
  widget: type, template: null, embed: null, dwell_seconds: 30, stale_after_seconds: null,
  view: { qr: null, stale: false, empty: false, ...view },
}); // prettier-ignore
const region = (id: string, role: string | null, [column, row, columns, rows]: number[], w: unknown) => ({
  id, role, area: { column, row, columns, rows }, layer: 0, rotation: "sequence", order: [0],
  cycle_started_at: STATE.time, indicator: "line", idle: "logo", idle_view: null, widgets: [w], claim: null,
}); // prettier-ignore

/** Chat by the hour: one busy hour in a quiet day, as on the live screen. */
const points = Array.from({ length: 24 }, (_, i) => {
  const level = i === 6 ? 10 : 1;
  return { time_text: `${String(i).padStart(2, "0")}:00`, tick_text: "", value: level, level, from: level }; // prettier-ignore
});
const item = (n: number, title: string, start: number, location: string | null) => ({
  id: `ai_${String(n)}`, title, kind: "other", starts_at: iso(start), ends_at: iso(start + 60),
  delay_minutes: 0, location, visibility: "public", status: "scheduled", zone: null,
}); // prettier-ignore
const timeline = timelineFields(
  [item(1, "Tournament: group stage", 12, "Main hall"), item(2, "Demo Game", 12, null), item(3, "Pizza order", 72, "Food table")], // prettier-ignore
  { nowMs: T, timeZone: "UTC", zoneKey: undefined, unitsWide: 4, orders: [], time: (at) => at.slice(11, 16) }, // prettier-ignore
);
if (timeline === null) throw new Error("the coming hours drew nothing");

/** The live Dashboard: a long name (the bot's own "World of Warcraft: Forever"), a long info. */
const LIVE = {
  ...STATE,
  regions: [
    region("header", "header", [1, 1, 6, 1], widget("logo", { url: null, name: "Demo Event 2027 (demo event)", zone_name: "Main" })), // prettier-ignore
    region("header-2", "header", [7, 1, 6, 1], widget("clock", { iso: STATE.time, time: "16:48", date: "Tue 8 Dec" })), // prettier-ignore
    region("hero", "hero", [1, 2, 4, 5], widget("countdown", { label: "Tournament: group stage", target_at: iso(12), ends_text: null, kind: "tournament", description: null, game: null, chip: null })), // prettier-ignore
    region("online", null, [5, 2, 4, 5], widget("activity_graph", { metric: "chat", type: "bars", shape: "bars", label: "Chat · 24 h", meta: null, scale: [{ value: "3" }, { value: "2" }, { value: "1" }, { value: "0" }], points })), // prettier-ignore
    region("voice", null, [9, 2, 4, 5], widget("agenda_timeline", timeline)),
    region("top_games", null, [1, 7, 4, 5], widget("top_games", {
      window_hours: 96, others: { hours: 234 },
      games: [
        { game_id: "g_1", rank: 1, name: "Demo Quest: The Long Winter Campaign", hours: 53, level: 10, peak_players: 4 },
        { game_id: "g_2", rank: 2, name: "Demo Stats", hours: 33, level: 6, peak_players: 1 },
      ],
    })), // prettier-ignore
    region("right_now", null, [5, 7, 4, 5], widget("stats", { online: 17, online_peak: { count: 26, time_text: "20:32" }, in_voice: 0, in_voice_peak: { count: 2, time_text: "22:28" }, checked_in: 0 })), // prettier-ignore
    region("rail", "rail", [9, 7, 4, 5], widget("announcement", { title: "Tournament: group stage at 17:00", body: "Teams to the stage desk to check in.", level: "info", icon: "clock" })), // prettier-ignore
    region("ticker", "ticker", [1, 12, 12, 1], widget("ticker", { text: "Tournament: group stage at 17:00 · Teams to the stage desk to check in." })), // prettier-ignore
  ],
};

/** The guard as the page runs it: on its own document. */
const inPage: () => LayoutProblem[] = layoutProblems;
const still: () => boolean = screenStill;

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

type Look = "default" | "synthwave";
const CASES = (["default", "synthwave"] as Look[]).flatMap((look) =>
  ([[1920, 1080], [2560, 1440]] as [number, number][]).map((size) => [look, size] as const),
); // prettier-ignore

async function drawn(look: Look, size: [number, number]): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const css = look === "synthwave" ? await synthwaveCss() : await plainCss();
  const p = await screenPage(browser, code, size, T, css);
  await draw(p, LIVE);
  await p.waitForFunction(still, undefined, { timeout: 20_000, polling: 250 });
  await draw(p, LIVE);
  return p;
}

describe.skipIf(browser === undefined)("the live Dashboard of #1023", { timeout: 120_000 }, () => {
  it.each(CASES.map((c) => [`${c[0]} at ${c[1].join("×")}`, c] as const))(
    "passes the layout guard in %s",
    async (_, [look, size]) => {
      const p = await drawn(look, size);
      const problems = await p.evaluate(inPage);
      // The Info box's body: whole, or clamped with its "…" (the ticker carries the whole text).
      const body = await p.$eval(".lanstage-region--rail .lanstage-widget__body", (b) => {
        const s = getComputedStyle(b);
        return { shown: b.getClientRects().length > 0, clamp: s.webkitLineClamp };
      });
      await p.close();
      expect(problems).toEqual([]);
      expect(body.shown).toBe(true);
    },
  );

  it.each(CASES.map((c) => [`${c[0]} at ${c[1].join("×")}`, c] as const))(
    "Right now draws its counts at the number step in %s (#1030 D5)",
    async (_, [look, size]) => {
      const p = await drawn(look, size);
      const sizes = await p.$$eval(
        ".lanstage-region > .lanstage-widget--stats .lanstage-widget__big",
        (bigs) =>
          bigs.map((big) => {
            const u = parseFloat(getComputedStyle(big).getPropertyValue("--lanstage-u"));
            return (parseFloat(getComputedStyle(big).fontSize) / u).toFixed(1);
          }),
      );
      await p.close();
      // The 4 × 5 box fits all three at the number step; only a real overflow steps down.
      expect(sizes).toEqual(["8.0", "8.0", "8.0"]);
    },
  );

  it("steps the Info box's title and line by whole steps of the type scale (#1030 D3)", async () => {
    const p = await drawn("default", [1920, 1080]);
    const sizes = await p.$eval(".lanstage-region--rail .lanstage-widget--announcement", (box) => {
      const u = parseFloat(getComputedStyle(box).getPropertyValue("--lanstage-u"));
      const at = (part: string) => {
        const el = box.querySelector(`.lanstage-widget__${part}`);
        return el === null ? "" : (parseFloat(getComputedStyle(el).fontSize) / u).toFixed(1);
      };
      return { title: at("title"), body: at("body") };
    });
    await p.close();
    // number → title → row → meta for the title, row → meta for its line; never a size between.
    expect(["8.0", "5.5", "4.0", "3.4"]).toContain(sizes.title);
    expect(["4.0", "3.4"]).toContain(sizes.body);
  });

  it("a refit of the Info box comes back to the fit of a fresh one", async () => {
    const railFit = (p: Page) =>
      p.$eval(".lanstage-region--rail .lanstage-widget--announcement", (box) => ({
        fit: getComputedStyle(box).getPropertyValue("--lanstage-fit"),
        clamps: [...box.querySelectorAll("[data-clamp]")].map((e) => `${e.className}:${e.getAttribute("data-clamp") ?? ""}`), // prettier-ignore
      }));
    const p = await drawn("synthwave", [1920, 1080]);
    const fresh = await railFit(p);
    // A font load or a restyle drops the cached key; the last fit's clamps are still on the text.
    await p.$eval(".lanstage-region--rail .lanstage-widget--announcement", (box) => {
      (box as HTMLElement).dataset.fit = "";
    });
    await tick(p, 0);
    const refit = await railFit(p);
    await p.close();
    expect(refit).toEqual(fresh);
  });
});
