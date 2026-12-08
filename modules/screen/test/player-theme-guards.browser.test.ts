/// <reference lib="dom" />
/**
 * Themes may style the boxes, but they must not be able to break them (#1006, the PO's rule, from
 * Synthwave on a 2560 × 1440 screen). In Chromium, with the Dashboard as the PO saw it, in the
 * default look and in Synthwave with its fonts, at 1920 × 1080 and 2560 × 1440, and under a theme
 * that tries to undo each guard with plain rules of its layer:
 * - both header boxes keep the other boxes' inner padding;
 * - every box heading is drawn alike, one font and one size;
 * - the graph's heading stays on one line, its peak beside it, nothing cut;
 * - no name is cut: it wraps or steps down, whole;
 * - the Dashboard's hero is headless in every theme.
 */
import { readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, screenPage, themeCss } from "./player-browser.js";

const STATE = JSON.parse(
  await readFile(new URL("fixtures/dashboard-state.json", import.meta.url), "utf8"),
) as Record<string, unknown> & { time: string };

const FONTS = new URL("../../theming/fonts/audiowide-titillium/", import.meta.url);
const face = async (file: string, family: string, weight: number) => {
  const bytes = await readFile(new URL(file, FONTS));
  return `@font-face{font-family:"${family}";font-weight:${String(weight)};src:url(data:font/woff2;base64,${bytes.toString("base64")})}`;
};
/** The platform's Synth pair, Synthwave's: pinned, so the browser's own fonts do not decide. */
const PAIR = Promise.all([
  face("audiowide-400.woff2", "t-heading", 400),
  face("titillium-web-400.woff2", "t-body", 400),
  face("titillium-web-700.woff2", "t-body", 700),
]).then((faces) => faces.join(""));

const SYNTHWAVE_TOKENS =
  ':root{--canccu-font-body:"t-body";--canccu-font-heading:"t-heading";--canccu-font-display:"t-heading";' +
  "--canccu-color-background:#120724;--canccu-color-surface:#1f0d3a;--canccu-color-border:#4a2a7a;" +
  "--canccu-color-text:#fbefff;--canccu-color-text-muted:#c9b3e6;--canccu-color-primary:#ff4fd8;" +
  "--canccu-color-accent:#22e4ff;--canccu-box-opacity:0.8}";
const DEFAULT_TOKENS = ':root{--canccu-font-body:"t-body";--canccu-font-heading:"t-body";--canccu-font-display:"t-body"}'; // prettier-ignore

/** A theme taking away what the system guards, with plain rules as any theme writes them. */
const BREAKER =
  "@layer canccu-theme{" +
  ".canccu-surface--screen .canccu-region > .canccu-widget{padding:0}" +
  ".canccu-surface--screen .canccu-widget__kicker{display:block}" +
  ".canccu-surface--screen .canccu-widget__name{white-space:nowrap;overflow:hidden}" +
  ".canccu-surface--screen .canccu-widget__head{display:block}" +
  ".canccu-surface--screen .canccu-widget__title{white-space:normal;font-size:2.4rem}}";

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

const row = (id: string, name: string, at: number, location: string | null) => ({
  id, name, state: "next", starts_text: "17:00", ends_text: null, starts_at: iso(at), location, delay_minutes: 0,
}); // prettier-ignore
const points = Array.from({ length: 24 }, (_, i) => {
  const level = [3, 6, 9, 5, 2, 4, 7, 8, 4, 2, 3, 9][i % 12] ?? 1;
  return { time_text: `${String(i).padStart(2, "0")}:00`, tick_text: i % 8 === 0 ? "Sat" : "", value: level * 4, level, from: level }; // prettier-ignore
});

/** The PO's Dashboard of 2026-12-08, its words placeholders; `highlight` puts a kicker in the hero. */
function dashboard(highlight = false) {
  const hero = { label: "Doors open", target_at: iso(400), ends_text: null, kind: "other", description: null, game: null, chip: null }; // prettier-ignore
  return {
    ...STATE,
    regions: [
      region("header", "header", [1, 1, 6, 1], widget("logo", { url: null, name: "Demo Event 2027 (demo event)", zone_name: "Main" })), // prettier-ignore
      region("header-2", "header", [7, 1, 6, 1], widget("clock", { iso: STATE.time, time: "09:22", date: "Tue 8 Dec" })), // prettier-ignore
      region("hero", "hero", [1, 2, 4, 5], widget("countdown", highlight ? { ...hero, highlight: true } : hero)), // prettier-ignore
      region("graph", null, [5, 2, 4, 5], widget("activity_graph", {
        metric: "online", type: "area", shape: "area", label: "Online · whole event", meta: "peak 34 · Fri 22:00",
        scale: [{ value: "40" }, { value: "20" }, { value: "0" }], points,
      })), // prettier-ignore
      region("now", null, [9, 2, 4, 5], widget("now_playing", { games: [{ name: "Roguebook", players: 1 }, { name: "World of Warcraft: Forever", players: 1 }] })), // prettier-ignore
      region("top", null, [1, 7, 4, 5], widget("top_games", {
        window_hours: 96, others: { hours: 243 },
        games: [
          { game_id: "g_1", rank: 1, name: "World of Warcraft: Forever", hours: 52, level: 10, peak_players: 4 },
          { game_id: "g_2", rank: 2, name: "stats.cc", hours: 36, level: 7, peak_players: 1 },
        ],
      })), // prettier-ignore
      region("stats", null, [5, 7, 4, 5], widget("stats", { online: 8, online_peak: { count: 26, time_text: "20:32" }, in_voice: 0, in_voice_peak: { count: 2, time_text: "22:28" }, checked_in: 0 })), // prettier-ignore
      region("rail", "rail", [9, 7, 4, 5], widget("agenda_now", {
        title: "Now and next", heading: "Coming next",
        items: [row("it_doors", "Doors open", 400, "Main entrance")],
        later: [row("it_groups", "Tournament: group stage", 460, "Main hall"), row("it_warm", "Demo Game Warm-up", 460, null)],
      })), // prettier-ignore
      region("ticker", "ticker", [1, 12, 12, 1], widget("ticker", { text: "Today's run of show is in the hub" })), // prettier-ignore
    ],
  };
}

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

type Look = "default" | "synthwave";
const LOOKS: Look[] = ["default", "synthwave"];
const SIZES: [number, number][] = [
  [1920, 1080],
  [2560, 1440],
];

async function page(
  look: Look,
  size: [number, number],
  breaker: boolean,
  highlight = false,
): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const theme = look === "synthwave" ? SYNTHWAVE_TOKENS + (await themeCss("synthwave", ["synthwave.css"])) : DEFAULT_TOKENS; // prettier-ignore
  const css = (await PAIR) + theme + (breaker ? BREAKER : "");
  const p = await screenPage(browser, code, size, T, css);
  await draw(p, dashboard(highlight));
  await p.waitForTimeout(300);
  await draw(p, dashboard(highlight));
  return p;
}

const cases = LOOKS.flatMap((look) => SIZES.flatMap((size) => [false, true].map((breaker) => [look, size, breaker] as const))); // prettier-ignore
const name = ([look, [w, h], breaker]: readonly [Look, [number, number], boolean]) =>
  `${look} at ${String(w)}×${String(h)}${breaker ? ", a theme undoing the guards" : ""}`;

describe.skipIf(browser === undefined)("what no theme can break", { timeout: 120_000 }, () => {
  it.each(cases.map((c) => [name(c), c] as const))("%s", async (_, [look, size, breaker]) => {
    const p = await page(look, size, breaker);
    // The other boxes' side padding in the look itself (2.8 units), the breaker's 0 aside.
    const plain = breaker ? await page(look, size, false) : p;
    const inner = await plain.$eval(".canccu-region--top > .canccu-widget", (b) => parseFloat(getComputedStyle(b).paddingLeft)); // prettier-ignore
    if (plain !== p) await plain.close();
    const found = await p.evaluate(() => {
      const box = (id: string) => document.querySelector<HTMLElement>(`.canccu-region--${id} > .canccu-widget`); // prettier-ignore
      const px = (el: Element, prop: string) => parseFloat(getComputedStyle(el).getPropertyValue(prop)); // prettier-ignore
      const pad = (id: string) => {
        const el = box(id);
        return el === null ? [-1, -1] : [px(el, "padding-left"), px(el, "padding-right")];
      };
      const headings = ["graph", "now", "top", "stats", "rail"].map((id) => {
        const shown = [...(box(id)?.querySelectorAll<HTMLElement>(".canccu-widget__title") ?? [])].filter((t) => t.getClientRects().length > 0); // prettier-ignore
        // A heading fitHeads stepped down to keep its line carries its size inline (fit.ts).
        return shown.map((t) => {
          const s = getComputedStyle(t);
          const size = t.style.fontSize === "" ? `${s.fontSize} ${s.letterSpacing}` : "fitted";
          return { face: `${s.fontFamily} ${s.textTransform} ${s.fontWeight}`, size };
        });
      });
      const lines = (el: Element) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
      };
      const graph = box("graph");
      const title = graph?.querySelector<HTMLElement>(
        ".canccu-widget__head > .canccu-widget__title",
      );
      const meta = graph?.querySelector<HTMLElement>(".canccu-widget__head > .canccu-widget__meta");
      const t = title?.getBoundingClientRect();
      const m = meta?.getBoundingClientRect();
      const g = graph?.getBoundingClientRect();
      const head = title && meta && t && m && g ? {
        lines: lines(title),
        cut: title.scrollWidth > title.clientWidth + 1,
        beside: m.left >= t.right - 1 && m.top < t.bottom && m.bottom > t.top,
        inside: m.right <= g.right + 1 && t.left >= g.left - 1,
      } : null; // prettier-ignore
      const names =
        [...document.querySelectorAll<HTMLElement>(":is(.canccu-region--now, .canccu-region--top) .canccu-widget__name")] // prettier-ignore
          .filter((n) => n.getClientRects().length > 0)
          .map((n) => ({
            text: n.textContent,
            lines: lines(n),
            cut: n.scrollWidth > n.clientWidth + 1,
          }));
      return { logo: pad("header"), clock: pad("header-2"), headings, head, names };
    });
    await p.close();

    // Both header boxes: the other boxes' inner padding (2.8 units), whatever the theme says.
    expect(inner).toBeGreaterThan(0);
    for (const side of [...found.logo, ...found.clock]) expect(side).toBeCloseTo(inner, 0);
    // One heading per box, every one drawn alike: one face, and one size but where the graph's
    // was stepped down to keep its line.
    expect(found.headings.map((h) => h.length)).toEqual([1, 1, 1, 1, 1]);
    const all = found.headings.flat();
    expect(new Set(all.map((h) => h.face)).size).toBe(1);
    expect(new Set(all.slice(1).map((h) => h.size)).size).toBe(1);
    expect([all[1]?.size, "fitted"]).toContain(all[0]?.size);
    // The graph's heading on one line, whole, its peak beside it inside the box.
    expect(found.head).toEqual({ lines: 1, cut: false, beside: true, inside: true });
    // Every name whole, on at most two lines.
    expect(found.names.map((n) => n.text)).toContain("World of Warcraft: Forever");
    for (const n of found.names) expect({ ...n, lines: Math.min(n.lines, 2) }).toEqual({ ...n, cut: false }); // prettier-ignore
  });

  it.each(LOOKS)(
    "keeps the Dashboard's hero headless in %s, also under a theme that shows kickers",
    async (look) => {
      const p = await page(look, [1920, 1080], true, true);
      const shown = await p.$$eval(".canccu-region--hero .canccu-widget__kicker, .canccu-region--hero .canccu-widget__title", (els) => els.filter((e) => e.getClientRects().length > 0).map((e) => e.textContent)); // prettier-ignore
      await p.close();
      expect(shown).toEqual([]);
    },
  );
});
