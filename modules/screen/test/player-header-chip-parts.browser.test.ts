/// <reference lib="dom" />
/**
 * A header chip's parts on the header's line (#1740, the PO on 2027-01-02): the words beside a
 * tag ("Join: /finals", "Round 2", "Pizza order 2 here now") stood about 3 px above the tag's own
 * words and the date in Synthwave, since the fit moved a chip as one item by its pill's words
 * alone. At 1920 × 1080, in the default look, Synthwave and Arcade: every shown text part of a
 * chip has its capitals' middle within 1 px of the clock box's middle, the pill's ground too; the
 * date, the time, the logo and the event's name stand where they stand without a chip; and the
 * layout guard's header check finds nothing.
 */
import { readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { screenStill } from "@lanstage/ui/layout-guard.js";
import type { LayoutProblem } from "@lanstage/ui/layout-guard.js";
import { headerProblems } from "@lanstage/ui/layout-guard-lines.js";
import { headerChips } from "../src/compose/chips.js";
import { finalsTag } from "../src/compose/finals-view.js";
import type { FinalsModel } from "../src/compose/finals.js";
import { words } from "../src/compose/words.js";
import { lookCss } from "./fold-table.js";
import {
  bundle,
  draw,
  launch,
  plainCss,
  screenPage,
  synthwaveCss,
  tick,
} from "./player-browser.js";

type Json = Record<string, unknown>;
interface State {
  time: string;
  regions: { id: string; widgets: { widget: string; view: Json }[] }[];
}

const read = async (file: string) =>
  JSON.parse(await readFile(new URL(`fixtures/${file}`, import.meta.url), "utf8")) as unknown;
const PULSE = ((await read("pulse-states.json")) as { landscape: State }).landscape;
const DASHBOARD = (await read("dashboard-state.json")) as State;
const NOW = Date.parse(PULSE.time);
const say = words("en");

/** The Finals tag's face, as finals.css serves it (the bundle's url() does not resolve here). */
async function dinish(): Promise<string> {
  const face = async (weight: number) => {
    const bytes = await readFile(new URL(`../player/fonts/dinish-${String(weight)}-italic.woff2`, import.meta.url)); // prettier-ignore
    return `@font-face{font-family:"lanstage-dinish";font-style:italic;font-weight:${String(weight)};src:url(data:font/woff2;base64,${bytes.toString("base64")})}`; // prettier-ignore
  };
  return (await face(700)) + (await face(800));
}

type Look = "default" | "synthwave" | "arcade";
const CSS: Record<Look, () => Promise<string>> = {
  default: async () => (await dinish()) + (await plainCss()),
  synthwave: async () => (await dinish()) + (await synthwaveCss()),
  arcade: async () => (await dinish()) + (await lookCss("arcade")),
};

const FOOD = headerChips({
  orders: [{ id: "o1", seq: 2, state: "arrived", arrived_at: new Date(NOW - 60_000).toISOString(), pickup: null, pizzeria_name: "" } as never], // prettier-ignore
  items: [],
  nowMs: NOW,
  zoneKey: "main",
  time: () => "20:10",
  say,
});
const QUIET = headerChips({
  orders: [],
  items: [{ id: "q", title: say("chips.quiet.label"), kind: "quiet_hours", starts_at: new Date(NOW + 600_000).toISOString(), ends_at: new Date(NOW + 7200_000).toISOString(), delay_minutes: 0, location: null, visibility: "public" }], // prettier-ignore
  nowMs: NOW,
  zoneKey: "main",
  time: () => "20:10",
  say,
});
const finals = (m: Json) =>
  headerChips({ orders: [], items: [], nowMs: NOW, zoneKey: "main", time: () => "20:10", say, finals: finalsTag(m as unknown as FinalsModel, say) }); // prettier-ignore
const SIGN_UP = finals({ state: "signup", places: { left: 7 } });
const ROUND_2 = finals({ state: "round", round: { kind: "round", number: 2 } });

/**
 * The chips each case draws, the layout (the Dashboard's half header takes the short forms) and
 * words the two turns show between them: both of the sign-up's turns, both chips of two.
 */
const CHIPS: [string, Json[], "pulse" | "dashboard", string[]][] = [
  ["food", FOOD as unknown as Json[], "pulse", []],
  ["quiet hours", QUIET as unknown as Json[], "pulse", []],
  ["food and quiet hours", [...FOOD, ...QUIET] as unknown as Json[], "pulse", ["Food", "Quiet"]],
  ["Finals sign-up", SIGN_UP as unknown as Json[], "pulse", ["/finals", "7 places left"]],
  ["Finals sign-up, short", SIGN_UP as unknown as Json[], "dashboard", ["Join: /finals", "7 places left"]], // prettier-ignore
  ["Finals round 2", ROUND_2 as unknown as Json[], "pulse", ["Round 2"]],
];

function withChips(base: State, chips: Json[]): State {
  const state = structuredClone(base);
  for (const r of state.regions)
    for (const w of r.widgets) {
      if (w.widget === "logo") w.view = { ...w.view, zone_name: "Main hall" };
      if (w.widget === "clock") w.view = { ...w.view, chips };
    }
  return state;
}

interface Part {
  part: string;
  /** Its capitals' middle (a pill: also its ground's) less the clock box's middle, in px. */
  off: number;
}

/**
 * Every shown chip's parts as drawn: each leaf with text of its own by its capitals' middle over
 * its baseline (a text's range box is its font's ascent and descent), the pill also by its box.
 */
function chipParts(): Part[] {
  const clock = document.querySelector<HTMLElement>(".lanstage-widget--clock");
  if (clock === null) return [];
  const card = clock.getBoundingClientRect();
  const middle = (card.top + card.bottom) / 2;
  const pen = document.createElement("canvas").getContext("2d");
  const out: Part[] = [];
  for (const chip of clock.querySelectorAll<HTMLElement>(":scope > .lanstage-widget__chip")) {
    if (chip.getClientRects().length === 0) continue;
    const pill = chip.querySelector(".lanstage-widget__chip-label");
    if (pill !== null) {
      const r = pill.getBoundingClientRect();
      out.push({ part: "pill's ground", off: (r.top + r.bottom) / 2 - middle });
    }
    const walker = document.createTreeWalker(chip, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      const el = n.parentElement;
      if (el === null || (n.textContent ?? "").trim() === "" || pen === null) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const line = [...range.getClientRects()].find((r) => r.height > 0 && r.width > 0);
      if (line === undefined) continue;
      const s = getComputedStyle(el);
      pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const m = pen.measureText("H");
      const caps = line.top + m.fontBoundingBoxAscent - m.actualBoundingBoxAscent / 2;
      out.push({ part: `${el.className} "${(n.textContent ?? "").trim()}"`, off: caps - middle });
    }
  }
  return out;
}

/**
 * The header's other items, the logo, the event's name, the date and the time: each one's font size
 * and top. A time the chips' fit steps down to make room (header-chips.ts) is drawn at another size.
 */
const others = (): [string, number][] =>
  [
    ...document.querySelectorAll(
      '.lanstage-region[data-role="header"] > .lanstage-widget > :not(.lanstage-widget__chip)',
    ),
  ]
    .filter((e) => e.getClientRects().length > 0)
    .map((e) => [
      getComputedStyle(e).fontSize,
      Math.round(e.getBoundingClientRect().top * 10) / 10,
    ]);

/** The items of `now` at the size they had in `bare`, where they stood then. */
const unmoved = (bare: [string, number][], now: [string, number][]) =>
  now.length === bare.length &&
  now.every(([size, top], i) => {
    const was = bare[i];
    return was === undefined || was[0] !== size || was[1] === top;
  });

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** The state drawn and settled, as player-header-centre's test draws it; `run` reads the page. */
async function drawn<T>(look: Look, state: State, run: (page: Page) => Promise<T>): Promise<T> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), await CSS[look]()); // prettier-ignore
  try {
    await draw(page, state);
    await page.waitForFunction(screenStill, undefined, { timeout: 20_000, polling: 100 });
    await tick(page, 0);
    return await run(page);
  } finally {
    await page.close();
  }
}

const cases = (["default", "synthwave", "arcade"] as Look[]).flatMap(
  (look) =>
  CHIPS.map(([name, chips, layout, shows]) => [`${look}, ${name}`, look, chips, layout, shows] as const), // prettier-ignore
);

describe.skipIf(browser === undefined)("a header chip's parts", { timeout: 120_000 }, () => {
  it.each(cases)(
    "stand on the header's line, the rest of the header unmoved: %s",
    async (_, look, chips, layout, shows) => {
      const base = layout === "pulse" ? PULSE : DASHBOARD;
      const bare = await drawn(look, withChips(base, []), (page) => page.evaluate(others));
      await drawn(look, withChips(base, chips), async (page) => {
        const seen: string[] = [];
        // Each turn of a chip's words (Finals' sign-up) and each page of chips.
        for (let turn = 0; turn < 2; turn += 1) {
          const parts = await page.evaluate(chipParts);
          expect(parts.filter((p) => !p.part.startsWith("pill"))).not.toEqual([]);
          const off = parts.filter((p) => Math.abs(p.off) > 1);
          expect(off, JSON.stringify(parts)).toEqual([]);
          expect(await page.evaluate(headerProblems as () => LayoutProblem[])).toEqual([]);
          const now = await page.evaluate(others);
          expect(unmoved(bare, now), JSON.stringify({ bare, now })).toBe(true);
          seen.push(...parts.map((p) => p.part));
          await tick(page, 8000);
        }
        for (const w of shows) expect(seen.join(" / ")).toContain(w);
      });
    },
  );

  it.each(["default", "synthwave", "arcade"] as Look[])(
    "draws a quiet hours tag in the look's accent, not the food tag's colour: %s",
    async (look) => {
      const colours = await drawn(look, withChips(PULSE, QUIET as unknown as Json[]), (page) =>
        page.$eval(".lanstage-widget__chip-label", (l) => {
          const probe = document.createElement("span");
          probe.style.color = "var(--lanstage-color-accent)";
          l.append(probe);
          const accent = getComputedStyle(probe).color;
          probe.remove();
          return { pill: getComputedStyle(l).backgroundColor, accent };
        }),
      );
      expect(colours.pill).toBe(colours.accent);
    },
  );
});
