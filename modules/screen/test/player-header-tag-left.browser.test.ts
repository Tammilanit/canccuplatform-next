/// <reference lib="dom" />
/**
 * The header's tags stand at the left of the clock's box (#1744, the product owner): the first
 * shown tag starts at the box's inner left edge, the date and the time stay at the right where
 * they stand with no tag, and the free room lies between the tags and the date, so "Round 1" and
 * "Sat 14 Mar" never read as one line of text. In Chromium, in every built-in theme, on the Pulse
 * and the Dashboard at 1920 × 1080 and the Pulse's portrait: one tag, two tags, the longest
 * Finnish words, and offline (the date hidden, the time at the right). `TAG_SHOTS=<dir>` also
 * writes each header as a PNG there, for the PR.
 */
import { mkdir, readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bundle,
  draw,
  entrancesDone,
  launch,
  presetCss,
  screenPage,
  synthwaveCss,
  tick,
} from "./player-browser.js";

type Json = Record<string, unknown>;
interface State {
  time: string;
  tenant?: Json;
  regions: { id: string; widgets: { widget: string; view: Json }[] }[];
}

const read = async (file: string) =>
  JSON.parse(await readFile(new URL(`fixtures/${file}`, import.meta.url), "utf8")) as unknown;
const PULSES = (await read("pulse-states.json")) as { landscape: State; portrait: State };
const LAYOUTS: Record<string, { state: State; size: [number, number] }> = {
  pulse: { state: PULSES.landscape, size: [1920, 1080] },
  dashboard: { state: (await read("dashboard-state.json")) as State, size: [1920, 1080] },
  portrait: { state: PULSES.portrait, size: [1080, 1920] },
};
const SHOTS = process.env.TAG_SHOTS;

/** Finals' tag in its own face (finals.css), as the player serves it. */
async function dinish(): Promise<string> {
  const face = async (weight: number) => {
    const bytes = await readFile(new URL(`../player/fonts/dinish-${String(weight)}-italic.woff2`, import.meta.url)); // prettier-ignore
    return `@font-face{font-family:"lanstage-dinish";font-style:italic;font-weight:${String(weight)};src:url(data:font/woff2;base64,${bytes.toString("base64")})}`; // prettier-ignore
  };
  return (await face(700)) + (await face(800));
}

/** Every built-in theme (events/demo/themes): its tokens and its CSS, Synthwave with its faces. */
const THEMES: Record<string, () => Promise<string>> = {
  default: () => presetCss("default"),
  arcade: () => presetCss("arcade", ["arcade.css"]),
  "cozy-lan": () => presetCss("cozy-lan"),
  daylight: () => presetCss("daylight"),
  esports: () => presetCss("esports", ["esports.css"]),
  "level-up": () => presetCss("level-up", ["base.css", "cards.css", "widgets.css"]),
  synthwave: () => synthwaveCss(),
  terminal: () => presetCss("terminal", ["theme.css"]),
};

const finals = (text: string, extra: Json = {}): Json => ({ kind: "finals", label: "The Finals", text, time: "", detail: null, at: "", ...extra }); // prettier-ignore
const quiet = (text: string, time: string): Json => ({ kind: "quiet_hours", label: "Quiet", text, time, detail: null, at: "2026-03-14T22:00:00Z" }); // prettier-ignore
const food = (text: string, time: string): Json => ({ kind: "food", label: "Food", text, time, detail: "Demo Pizzeria", at: "2026-03-14T20:00:00Z" }); // prettier-ignore

/**
 * The header's cases: which tags, in which language, online or not, and how many tags the Pulse's
 * and the Dashboard's header show (the portrait header has no room for one beside the date and the
 * time: there the fallbacks show none, and nothing moves).
 */
interface Case {
  chips: Json[];
  lang: "en" | "fi";
  shows: number;
  offline?: boolean;
  css?: string;
}
/** Finals' sign-up tag, its turns in Finnish: the longest words it says (i18n/fi.json). */
const signUpFi = finals("", { turns: [{ text: "Mukaan: /finals Discordissa", short: "Mukaan: /finals" }, { text: "7 paikkaa jäljellä" }] }); // prettier-ignore
const CASES: Record<string, Case> = {
  "one tag": { chips: [finals("Round 1")], lang: "en", shows: 1 },
  // Room for two: chips drawn small (as player-header-chips' test), the Pulse's header at 1920 has
  // room for one at their own size.
  "two tags": {
    chips: [quiet("Quiet hours", "from 22:00"), finals("Final")],
    lang: "en",
    shows: 2,
    css: ".lanstage-widget__chip { font-size: 16px !important; }",
  },
  "Finnish tag": { chips: [signUpFi], lang: "fi", shows: 1 },
  // Food's longest Finnish words beside it: no room for either on one line with the date, so none
  // shows, and nothing wraps or is cut.
  "Finnish two": { chips: [food("Pizzatilaus 12", "sulkeutuu klo 20.10"), signUpFi], lang: "fi", shows: 0 }, // prettier-ignore
  offline: { chips: [finals("Round 1")], lang: "en", shows: 1, offline: true },
};

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

interface Header {
  /** The clock box's inner (content) left and right edges. */
  innerLeft: number;
  innerRight: number;
  /** The shown tags' edges, left to right, and the gap inside the first one. */
  tags: { left: number; right: number }[];
  tagGap: number;
  /** The date's and the time's drawn text, the date null where it is hidden. */
  date: { left: number; right: number } | null;
  time: { left: number; right: number };
  /** Whether every shown part shares one line and nothing spills out of the clock or a tag. */
  oneLine: boolean;
  cut: string[];
}

/** The header's clock as drawn (in the page). */
const measure = (): Header => {
  const clock = document.querySelector<HTMLElement>('.lanstage-region[data-role="header"] > .lanstage-widget--clock'); // prettier-ignore
  if (clock === null) throw new Error("no header clock");
  const cs = getComputedStyle(clock);
  const box = clock.getBoundingClientRect();
  const visible = (el: Element | null): el is HTMLElement => el !== null && el.getClientRects().length > 0; // prettier-ignore
  const text = (el: Element) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect();
  };
  const tags = [...clock.querySelectorAll(":scope > .lanstage-widget__chip")].filter(visible);
  const meta = clock.querySelector(":scope > .lanstage-widget__meta");
  const big = clock.querySelector(":scope > .lanstage-widget__big");
  if (big === null) throw new Error("no time");
  const label = tags[0]?.querySelector(".lanstage-widget__chip-label");
  const words = tags[0]?.querySelector(".lanstage-widget__chip-text");
  const parts = [...tags.map((t) => t.getBoundingClientRect()), ...(visible(meta) ? [text(meta)] : []), text(big)]; // prettier-ignore
  const line = text(big);
  const mid = (r: DOMRect) => r.top + r.height / 2;
  const cut: string[] = [];
  if (clock.scrollWidth > clock.clientWidth + 1) cut.push("the clock spills sideways");
  for (const t of tags) {
    const r = t.getBoundingClientRect();
    for (const d of t.querySelectorAll("*"))
      if (visible(d) && d.getBoundingClientRect().right > r.right + 1) cut.push(`${t.textContent} is cut`); // prettier-ignore
    if (r.left < box.left - 0.5 || r.right > box.right + 0.5) cut.push(`${t.textContent} leaves the box`); // prettier-ignore
  }
  return {
    innerLeft: box.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft),
    innerRight: box.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight),
    tags: tags.map((t) => t.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right })),
    tagGap: label && words ? words.getBoundingClientRect().left - label.getBoundingClientRect().right : 0, // prettier-ignore
    date: visible(meta) ? { left: text(meta).left, right: text(meta).right } : null,
    time: { left: line.left, right: line.right },
    oneLine: parts.every((r) => Math.abs(mid(r) - mid(line)) < Math.min(r.height, line.height) / 2),
    cut,
  };
};

/** `base` with `chips` beside its clock, in `lang`. */
function withChips(base: State, chips: Json[], lang: string): State {
  const state = structuredClone(base);
  state.tenant = { ...(state.tenant ?? {}), language: lang };
  for (const r of state.regions)
    for (const w of r.widgets) if (w.widget === "clock") w.view = { ...w.view, chips };
  return state;
}

/** The header drawn with `chips`, offline or not. */
async function header(page: Page, state: State, offline: boolean): Promise<Header> {
  await draw(page, state);
  if (offline)
    await page.evaluate(() => {
      // As live.ts marks the page offline: the class and the marker on `<body>`.
      document.body.classList.add("lanstage-is-offline");
      const mark = document.createElement("div");
      mark.className = "lanstage-offline-marker";
      mark.textContent = "offline since 14:30";
      document.body.append(mark);
    });
  await tick(page, 1000);
  await page.waitForTimeout(100);
  return page.evaluate(measure);
}

/** The header's band (every header region), its entrances ended, as a PNG at `path`. */
async function shot(page: Page, [width]: [number, number], path: string): Promise<void> {
  await entrancesDone(page);
  const bottom = await page.evaluate(
    () =>
    Math.max(...[...document.querySelectorAll('.lanstage-region[data-role="header"]')].map((r) => r.getBoundingClientRect().bottom)), // prettier-ignore
  );
  await page.screenshot({ path, clip: { x: 0, y: 0, width, height: Math.ceil(bottom) + 8 } });
}

describe.skipIf(browser === undefined)(
  "the header's tags at the left of the clock's box",
  { timeout: 300_000 },
  () => {
    beforeAll(async () => {
      if (SHOTS !== undefined) await mkdir(SHOTS, { recursive: true });
    });

    it.each(Object.keys(THEMES))("%s", async (theme) => {
      if (browser === undefined || code === undefined) throw new Error("no browser");
      const css = (await dinish()) + (await (THEMES[theme] as () => Promise<string>)());
      for (const [layout, { state: base, size }] of Object.entries(LAYOUTS)) {
        for (const [name, c] of Object.entries(CASES)) {
          const where = `${theme}, ${layout}, ${name}`;
          const look = css + (c.css ?? "");
          const page = await screenPage(browser, code, size, Date.parse(base.time), look);
          const bare = await header(page, withChips(base, [], c.lang), c.offline === true);
          await page.close();
          const tagged = await screenPage(browser, code, size, Date.parse(base.time), look);
          try {
            const got = await header(tagged, withChips(base, c.chips, c.lang), c.offline === true);
            if (SHOTS !== undefined) await shot(tagged, size, `${SHOTS}/${theme}-${layout}-${name.replace(" ", "-")}.png`); // prettier-ignore
            const info = `${where}: ${JSON.stringify(got)} bare ${JSON.stringify(bare)}`;
            expect(got.cut, info).toEqual([]);
            expect(got.oneLine, info).toBe(true);
            expect(got.tags, info).toHaveLength(layout === "portrait" ? 0 : c.shows);
            // The time stands where it stands with no tag (the date keeps the narrower gap a tag
            // gives, header-chips.css); offline on a landscape screen the date is hidden.
            expect(Math.abs(got.time.right - bare.time.right), info).toBeLessThanOrEqual(1);
            expect(got.date === null, info).toBe(c.offline === true && layout !== "portrait");
            const [first] = got.tags;
            const last = got.tags[got.tags.length - 1];
            if (first === undefined || last === undefined) {
              // With no tag shown nothing in the header moves.
              expect(Math.abs((got.date?.left ?? 0) - (bare.date?.left ?? 0)), info).toBeLessThanOrEqual(1); // prettier-ignore
              continue;
            }
            // The first tag at the box's inner left edge, the free room after the last one: a gap
            // before the date clearly wider than the tag's own.
            expect(Math.abs(first.left - got.innerLeft), info).toBeLessThanOrEqual(1);
            const next = got.date ?? got.time;
            expect(next.left - last.right, info).toBeGreaterThan(1.5 * got.tagGap);
          } finally {
            await tagged.close();
          }
        }
      }
    });
  },
);
