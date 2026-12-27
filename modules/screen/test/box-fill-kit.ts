/// <reference lib="dom" />
/**
 * A widget drawn in one box of a built-in layout, in Chromium, and how it fills that box (#980):
 * the widest band of the box's inner area that nothing is drawn in, down and across, the shares
 * of its parts and their type sizes. The tests of player-box-fill and player-box-sparse hold each
 * widget to one balanced composition at every box size, with full and with sparse data.
 */
import { readFile } from "node:fs/promises";
import type { Browser, Page } from "playwright-core";
import { buildRegions } from "../src/compose/build.js";
import { ALL_LIVE, POOL_NOW, liveFacts, playing } from "./pool-facts.js";
import { bundle, draw, fontFace, launch, screenPage, tick } from "./player-browser.js";
import type { Bundle } from "./player-browser.js";
import { collectSamples, judgePage } from "./stack/readability.mjs";

type Json = Record<string, unknown>;
interface Region extends Json {
  id: string;
  role: string | null;
  area: Json;
  order: number[];
  rotation: string;
  widgets: unknown[];
  claim: unknown;
}
export interface State extends Json {
  time: string;
  regions: Region[];
}

const fixture = async (name: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(`fixtures/${name}`, import.meta.url), "utf8")) as unknown;
const PULSE = ((await fixture("pulse-states.json")) as { landscape: State }).landscape;
const DASHBOARD = (await fixture("dashboard-state.json")) as State;

/**
 * One font on every machine (as player-venue-info's): the screen's `system-ui` is another face on
 * the CI runner, and the sizes here are measured against the box.
 */
const FONT = fontFace("level-up", "exo-2-500.woff2", "t-body").then(
  (face) => `${face}:root{--lanstage-font-body:"t-body";--lanstage-font-heading:"t-body";--lanstage-font-display:"t-body"}`,
); // prettier-ignore

/** Arcade's display font (modules/theming's press-jersey pair): a whole em a figure, the widest. */
export const WIDE_FONT = readFile(
  new URL("../../theming/fonts/press-jersey/press-start-2p-400.woff2", import.meta.url),
).then(
  (bytes) =>
    `@font-face{font-family:"t-wide";src:url(data:font/woff2;base64,${bytes.toString("base64")})}` +
    ':root{--lanstage-font-display:"t-wide"}',
);

/** The boxes a widget lands in, at 1920 × 1080: the layout, the region's id, role and cells. */
export const BOXES = {
  "Pulse hero": { base: "pulse", id: "hero", role: "hero", area: null },
  "Pulse rail": { base: "pulse", id: "rail", role: "rail", area: null },
  "Dashboard box": {
    base: "dashboard",
    id: "right_now",
    role: null,
    area: { column: 5, row: 7, columns: 4, rows: 5 },
  },
  "Dashboard hero": { base: "dashboard", id: "hero", role: "hero", area: null },
  "Dashboard grown box": {
    base: "dashboard",
    id: "right_now",
    role: null,
    area: { column: 5, row: 2, columns: 8, rows: 5 },
  },
} as const;
export type Box = keyof typeof BOXES;

const NOW = POOL_NOW.getTime();
const at = (ms: number): string => new Date(NOW + ms).toISOString();
const QR = (
  PULSE.regions.find((r) => r.id === "venue_rail-2")?.widgets[0] as { view: { image_url: string } }
).view.image_url;
/** The demo game's cover (test/stack/handed.mjs keyArt, in short): card art 16:9. */
const COVER = `data:image/svg+xml;base64,${Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#343c66"/><path d="M0 124 46 94l32 16 44-42 36 30 40-40 38 36 34-18 50 32v72H0Z" fill="#b98cff"/></svg>',
).toString("base64")}`;
export const GAME = { id: "g_1", name: "Demo Game", cover_url: COVER };

/** A widget's composed entry with `view`. */
export const entry = (widget: string, view: Json): Json => ({
  widget,
  template: null,
  embed: null,
  dwell_seconds: 3600,
  stale_after_seconds: null,
  view: { qr: null, stale: false, empty: false, ...view },
});

/** A claim of Moments' in the region of `role`, started a second ago (test/stack/handed.mjs). */
export const claim = (role: string, template: string, content: Json): Json => ({
  override_id: `ov_${role}`,
  hidden: false,
  role,
  rank: 80,
  template,
  content,
  steps: null,
  sound: null,
  on_end: "resume",
  starts_at: at(-1000),
  ends_at: null,
  expires_at: null,
});

/** The views of the box fixes, with full data as the demo stack has it. */
export const VIEWS = {
  countdown: () =>
    entry("countdown", {
      label: "Demo Game Cup, semis",
      target_at: at(3600_000 + 11_000),
      ends_text: "20:30",
      kind: "tournament",
      description: null,
      game: null,
      chip: null,
    }),
  hot_game: () => entry("hot_game", { game: GAME, players: 14, since: at(-60_000) }),
  food: () =>
    entry("food_status", {
      title: "Food",
      big_label: "Order closes at",
      big_text: "18:11",
      countdown_label: "Closes in",
      countdown_at: at(11 * 60_000),
      state: "open",
      seq: 1,
      pizzeria_name: "Demo Pizzeria",
      target_at: at(11 * 60_000),
      orders: [
        {
          state: "open",
          seq: 1,
          pizzeria_name: "Demo Pizzeria",
          status_text: "Open · closes 18:11 · 9 pizzas",
          detail_text: "9 pizzas",
        },
      ],
      join: { url: "https://demo.example/pizza/orders/o1", label: "Join the order", image_url: QR },
    }),
  stats: () =>
    // Three numbers and two peaks, as the demo's sample hands them (test/stack/handed.mjs).
    entry("stats", {
      online: 187,
      online_trend: "up",
      in_voice: 46,
      in_voice_trend: "down",
      checked_in: 164,
      online_peak: { count: 231, at: "2026-03-14T23:30:00Z", time_text: "01:30" },
      in_voice_peak: { count: 64, at: "2026-03-14T21:00:00Z", time_text: "23:00" },
    }),
} satisfies Record<string, () => Json>;

/** The Dashboard pool's entries as compose gives them, with `games` games and rooms playing. */
export function poolEntry(type: string, rows: number): Json {
  const facts = { ...liveFacts(ALL_LIVE, rows), playing: playing(rows) };
  const { regions } = buildRegions({
    zone: { key: "main", layoutId: "dashboard", regions: {} },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts,
  });
  const found = regions.flatMap((r) => r.widgets).find((w) => w.widget === type);
  if (found === undefined) throw new Error(`the pool has no ${type}`);
  const out = structuredClone(found) as unknown as { view: Json };
  const view = out.view;
  if (Array.isArray(view.games)) view.games = view.games.slice(0, rows);
  // The second room named as a match's room is (test/stack/handed.mjs): a name of three words.
  if (Array.isArray(view.rooms))
    view.rooms = view.rooms
      .slice(0, rows)
      .map((room: Json, i: number) => (i === 1 ? { ...room, name: "Match 3 · Team A" } : room));
  return { ...out, dwell_seconds: 3600 };
}

/** What a box holds: a widget's entry in its rotation, or a claim over it. */
export type Holds = { entry: Json } | { claim: Json };

export function stateFor(box: Box, holds: Holds): State {
  const shape = BOXES[box];
  const state = structuredClone(shape.base === "pulse" ? PULSE : DASHBOARD);
  state.time = POOL_NOW.toISOString();
  // A Dashboard box of no role: the rail's region moved and renamed, as compose names a box.
  const r =
    state.regions.find((x) => x.id === shape.id) ?? state.regions.find((x) => x.id === "rail");
  if (r === undefined) throw new Error(`the ${shape.base} state has no ${shape.id}`);
  r.id = shape.id;
  r.role = shape.role;
  if (shape.area !== null) r.area = shape.area;
  if ("entry" in holds) {
    r.widgets = [holds.entry];
    r.order = [0];
    r.rotation = "sequence";
    r.claim = null;
  } else {
    r.claim = holds.claim;
  }
  // The other boxes keep their own: nothing in them repeats what this box shows.
  for (const other of state.regions)
    if (other !== r && ["hero", "rail", "right_now"].includes(other.id)) {
      other.widgets = [];
      other.order = [];
      other.claim = null;
      (other as Json).idle_view = null;
    }
  return state;
}

/** A part of the box as drawn: its rectangle, its type size and its classes. */
export interface Part {
  left: number;
  right: number;
  top: number;
  bottom: number;
  size: number;
  classes: string;
}

export interface Filled {
  /** The widest empty band down the box's inner area, as a share of its height. */
  emptyDown: number;
  /** The widest empty band across it, as a share of its width. */
  emptyAcross: number;
  /** The screen's text that would not read across a hall: cut, too small, too faint (readability.mjs). */
  problems: string[];
  /** The inner area's width and height, and the screen's unit (screen.css). */
  width: number;
  height: number;
  unit: number;
  /** The drawn parts: each text's lines, and each image. */
  parts: Part[];
  /** Whether every part lies inside the widget's box (its padding included). */
  whole: boolean;
}

let browser: Browser | undefined;
let code: Bundle | undefined;

/** Chromium and the player's bundle, once; undefined where no browser starts. */
export async function start(): Promise<Browser | undefined> {
  browser ??= await launch();
  if (browser !== undefined) code ??= await bundle();
  return browser;
}

export async function stop(): Promise<void> {
  await browser?.close();
  browser = undefined;
}

/**
 * `holds` drawn in `box`, settled, and `fn` run on the page; `edit` changes the rest first. The
 * boxes scale with the screen: `size` other than 1920 × 1080 draws the same layout larger.
 */
export async function inBox<T>(
  box: Box,
  holds: Holds,
  fn: (page: Page) => Promise<T>,
  css = "",
  edit: (state: State) => void = () => undefined,
  size: [number, number] = [1920, 1080],
): Promise<T> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const page = await screenPage(browser, code, size, NOW, (await FONT) + css);
  try {
    const state = stateFor(box, holds);
    edit(state);
    await draw(page, state);
    await page.waitForTimeout(400);
    await tick(page, 0);
    return await fn(page);
  } finally {
    await page.close();
  }
}

/** How the shown widget of `box` fills it. */
export const filled = (box: Box, holds: Holds, css = ""): Promise<Filled> =>
  inBox(
    box,
    holds,
    async (page) => ({
      ...(await measure(page, BOXES[box].id)),
      problems: judgePage(await page.evaluate(collectSamples)),
    }),
    css,
  );

/** The widget the region `id` shows (its claim, else its turn), measured in the page. */
export function measure(page: Page, id: string): Promise<Omit<Filled, "problems">> {
  return page.evaluate((regionId) => {
    const region = document.querySelector(`.lanstage-region--${regionId}`);
    const w =
      region?.querySelector(":scope > .lanstage-widget.lanstage-is-claim") ??
      region?.querySelector(":scope > .lanstage-widget.lanstage-is-active") ??
      region?.querySelector(":scope > .lanstage-widget");
    if (w === null || w === undefined) throw new Error(`the region ${regionId} shows no widget`);
    const cs = getComputedStyle(w);
    const box = w.getBoundingClientRect();
    const inner = {
      left: box.left + parseFloat(cs.paddingLeft),
      right: box.right - parseFloat(cs.paddingRight),
      top: box.top + parseFloat(cs.paddingTop),
      bottom: box.bottom - parseFloat(cs.paddingBottom),
    };
    // A box's art, the theme's glow band and the motion layers lie under or over the whole box:
    // they are its ground, not its content.
    const ground = ".lanstage-widget__art, .lanstage-widget__band--theme, .lanstage-fx-layer";
    const parts: {
      left: number;
      right: number;
      top: number;
      bottom: number;
      size: number;
      classes: string;
    }[] = [];
    const rect = (r: DOMRect, size: number, classes: string) => ({
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      size,
      classes,
    });
    for (const el of [w, ...w.querySelectorAll("*")]) {
      if (el.closest(ground) !== null) continue;
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      const classes = el.getAttribute("class") ?? "";
      if (el instanceof HTMLImageElement || el instanceof SVGSVGElement) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) parts.push(rect(r, size, classes));
        continue;
      }
      for (const n of el.childNodes) {
        if (n.nodeType !== Node.TEXT_NODE || (n.textContent ?? "").trim() === "") continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) if (r.width > 0) parts.push(rect(r, size, classes));
      }
      // A mark drawn by CSS alone (a trend arrow's `::before`): its own box.
      if (el.childNodes.length === 0 && getComputedStyle(el, "::before").content !== "none") {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) parts.push(rect(r, size, classes));
      }
    }
    const widest = (lo: number, hi: number, spans: [number, number][], ragged = false): number => {
      let reach = lo;
      let gap = 0;
      for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
        gap = Math.max(gap, Math.min(a, hi) - reach);
        reach = Math.max(reach, b);
      }
      return Math.max(gap, ragged ? 0 : hi - reach) / (hi - lo);
    };
    // A left-aligned title's ragged right is no void (player-box-fill.browser.test.ts, #980): an
    // announcement keeps the label's left edge (contracts/screen.md, Announcements; #1644), so the
    // band right of its block is not counted. Only there: every other widget keeps the whole rule.
    const title = w.querySelector(".lanstage-widget__title");
    const ragged =
      w.classList.contains("lanstage-widget--announcement") &&
      title !== null &&
      ["start", "left"].includes(getComputedStyle(title).textAlign);
    const unit = parseFloat(getComputedStyle(w).getPropertyValue("--lanstage-u"));
    const whole = parts.every(
      (p) =>
        p.left >= box.left - 1 &&
        p.right <= box.right + 1 &&
        p.top >= box.top - 1 &&
        p.bottom <= box.bottom + 1,
    );
    return {
      whole,
      emptyDown: widest(
        inner.top,
        inner.bottom,
        parts.map((p) => [p.top, p.bottom]),
      ),
      emptyAcross: widest(
        inner.left,
        inner.right,
        parts.map((p) => [p.left, p.right]),
        ragged,
      ),
      width: inner.right - inner.left,
      height: inner.bottom - inner.top,
      unit,
      parts,
    };
  }, id);
}

/** The parts whose classes hold `name` (a `lanstage-widget__<name>`). */
export const partsOf = (f: Filled, name: string): Part[] =>
  f.parts.filter((p) => p.classes.split(/\s+/).includes(`lanstage-widget__${name}`));
