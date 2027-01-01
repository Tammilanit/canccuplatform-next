/**
 * Finals' small box and tag drawn in Chromium (#1730): every state in one box, two wide and two
 * high, in the default theme and Synthwave, never cut and never under 33 px (the meta step at
 * 1080p); three matches of long names in the biggest format take pages rather than shrink below
 * it. `FINALS_SHOTS=<dir>` also writes each view as a PNG there, for the PR beside the drawings.
 */
import { readFileSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { finalsModel } from "../src/compose/finals.js";
import type { FinalsRead } from "../src/compose/finals.js";
import { finalsFields, finalsTag } from "../src/compose/finals-view.js";
import { headerChips } from "../src/compose/chips.js";
import { words } from "../src/compose/words.js";
import { BOXES, entry, inBox, measure, start, stop } from "./box-fill-kit.js";
import type { State } from "./box-fill-kit.js";
import { entrancesDone, synthwaveCss, tick } from "./player-browser.js";
import { POOL_NOW } from "./pool-facts.js";
import { collectSamples, judgePage } from "./stack/readability.mjs";

const FIXTURE = JSON.parse(
  readFileSync(new URL("fixtures/finals-formats.json", import.meta.url), "utf8"),
) as { formats: Record<string, FinalsRead[]>; stages: Record<string, FinalsRead> };
const NOW = POOL_NOW.getTime();
const SHOTS = process.env.FINALS_SHOTS;

function read(base: FinalsRead, patch: Partial<FinalsRead["season"]> = {}): FinalsRead {
  const r = structuredClone(base);
  r.season = { ...r.season, ...patch };
  if (r.season.state === "finished") r.season.finished_at = new Date(NOW - 3600_000).toISOString();
  return { ...r, last_activity_at: new Date(NOW - 60_000).toISOString() };
}

/** Made-up team names as long as an admin might type them. */
function longNames(r: FinalsRead): FinalsRead {
  const out = structuredClone(r);
  const names = ["Kettujen Kuningaskunta", "Revontulten Ratsastajat", "Pakkasen Puolustajat", "Tuiskun Taistelijat"]; // prettier-ignore
  out.teams = out.teams.map((t, i) => ({ ...t, name: `${names[i % names.length] ?? ""} ${t.id}` }));
  return out;
}

const twelve = FIXTURE.formats.twelve as FinalsRead[];
const STATES: Record<string, FinalsRead> = {
  "sign-up": read(FIXTURE.stages.signup as FinalsRead),
  full: read(FIXTURE.stages.signup as FinalsRead, { signed_up: 24 }),
  live: read(FIXTURE.stages.start as FinalsRead),
  "to-play": read(FIXTURE.stages.live3 as FinalsRead),
  "three-matches": read(twelve[2] as FinalsRead),
  "three-long": longNames(read(twelve[1] as FinalsRead)),
  final: read(FIXTURE.stages.live5 as FinalsRead),
  champions: read(FIXTURE.stages.done as FinalsRead),
};

/** One box, two wide, two high (the Dashboard's right-hand column, the boxes under it cleared). */
const SIZES = {
  one: { box: "Dashboard box", area: null },
  wide: { box: "Dashboard grown box", area: null },
  high: { box: "Dashboard box", area: { column: 9, row: 2, columns: 4, rows: 10 } },
} as const;

async function dinish(): Promise<string> {
  const face = async (weight: number) => {
    const bytes = await readFile(new URL(`../player/fonts/dinish-${weight}-italic.woff2`, import.meta.url)); // prettier-ignore
    return `@font-face{font-family:"lanstage-dinish";font-style:italic;font-weight:${weight};src:url(data:font/woff2;base64,${bytes.toString("base64")})}`; // prettier-ignore
  };
  return (await face(700)) + (await face(800));
}

const THEMES: Record<string, () => Promise<string>> = {
  default: async () => dinish(),
  synthwave: async () => (await dinish()) + (await synthwaveCss()),
};

const place = (area: Record<string, number> | null) => (state: State) => {
  if (area === null) return;
  const r = state.regions.find((x) => x.id === "right_now");
  if (r === undefined) return;
  r.area = area;
  // The boxes the tall one covers give it their cells.
  state.regions = state.regions.filter((x) => !["voice", "rail"].includes(x.id));
};

/** A Finnish event: the player says its template words in the state's language. */
const speak = (lang: string) => (state: State) => {
  if (lang === "fi") (state as { tenant?: Record<string, unknown> }).tenant = { ...((state as { tenant?: Record<string, unknown> }).tenant ?? {}), language: "fi" }; // prettier-ignore
};

interface Drawn {
  whole: boolean;
  smallest: number;
  problems: string[];
  pages: string[][];
  /** Names broken over lines beside their mark ("TEAM WIN" over "1"). */
  split: string[];
  /** The road's drawn step names. */
  road: string[];
}

/** The shown team names that wrap beside their mark rather than stand whole above it. */
const splitNames = (page: Page) =>
  page.$$eval(
    ".lanstage-region--right_now .lanstage-widget__finals-match:not([data-page-away]) .lanstage-widget__finals-team",
    (teams) =>
      // prettier-ignore
      teams.flatMap((t) => {
      const name = t.querySelector(".lanstage-widget__finals-team-name");
      const mark = t.querySelector(".lanstage-widget__finals-mark");
      if (name === null || mark === null || mark.getClientRects().length === 0) return [];
      const range = document.createRange();
      range.selectNodeContents(name);
      const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      const below = mark.getBoundingClientRect().top >= name.getBoundingClientRect().bottom - 1;
      return lines > 1 && !below ? [name.textContent] : [];
    }),
  );

/** The box's parts, its smallest type, and the teams each page shows as the pages turn. */
async function look(page: Page): Promise<Drawn> {
  const m = await measure(page, "right_now");
  const problems = judgePage(await page.evaluate(collectSamples));
  const pages: string[][] = [];
  const split: string[] = [];
  const road = await page.$$eval(".lanstage-region--right_now .lanstage-widget__finals-road-name", (els) => els.filter((e) => e.getClientRects().length > 0).map((e) => e.textContent)); // prettier-ignore
  for (let i = 0; i < 3; i += 1) {
    split.push(...(await splitNames(page)));
    pages.push(
      await page.$$eval(
        ".lanstage-region--right_now .lanstage-widget__finals-match:not([data-page-away]) .lanstage-widget__finals-team-name", // prettier-ignore
        (els) => els.map((e) => e.textContent),
      ),
    );
    await tick(page, 8000);
  }
  return { whole: m.whole, smallest: Math.min(...m.parts.map((p) => p.size)), problems, pages, split, road }; // prettier-ignore
}

const browser = await start();

describe.skipIf(browser === undefined)("Finals' small box in Chromium", () => {
  beforeAll(async () => {
    if (SHOTS !== undefined) await mkdir(SHOTS, { recursive: true });
  });
  afterAll(stop);

  const cases = Object.keys(THEMES).flatMap(
    (theme) =>
    Object.keys(SIZES).flatMap((size) => Object.keys(STATES).map((state) => [theme, size, state] as const)), // prettier-ignore
  );

  it.each(cases)("%s, %s box: %s", async (theme, size, name) => {
    const lang = name === "full" || name === "to-play" ? ["en", "fi"] : ["en"];
    for (const l of lang) {
      const say = words(l as "en" | "fi");
      const view = finalsFields(finalsModel(STATES[name], NOW), say) ?? {};
      const css = await (THEMES[theme] as () => Promise<string>)();
      const { box, area } = SIZES[size as keyof typeof SIZES];
      const drawn = await inBox(
        box,
        { entry: entry("finals", view) },
        async (page) => {
          await entrancesDone(page);
          if (SHOTS !== undefined) {
            await page.locator(".lanstage-region--right_now").screenshot({ path: `${SHOTS}/box-${name}-${size}-${theme}${l === "fi" ? "-fi" : ""}.png` }); // prettier-ignore
          }
          return look(page);
        },
        css,
        (state) => {
          place(area)(state);
          speak(l)(state);
        },
      );
      expect(drawn.whole, `${BOXES[box].id}: every part inside the box`).toBe(true);
      expect(drawn.problems, drawn.problems.join("\n")).toEqual([]);
      expect(drawn.smallest).toBeGreaterThanOrEqual(33);
      expect(drawn.split, "a name stays whole beside its mark, or the mark goes under it").toEqual([]); // prettier-ignore
      // Twelve teams' seven steps: the present one keeps its word where the box has room for it.
      if (name === "three-matches" && size === "high") expect(drawn.road).toEqual(["Round 1"]);
      // Every team of the round is shown on one page or another: paged, never left out.
      const teams = new Set(drawn.pages.flat());
      const expected = ((view.playing as { matches?: { teams: { name: string }[] }[] } | null)?.matches ?? []).flatMap((x) => x.teams.map((t) => t.name)); // prettier-ignore
      for (const t of expected) expect(teams.has(t), t).toBe(true);
    }
  });

  it("the tag beside the clock, after a food and a quiet hours tag, taking turns", async () => {
    for (const [theme, lang] of [
      ["default", "en"],
      ["synthwave", "en"],
      ["default", "fi"],
    ] as const) {
      // prettier-ignore
      const say = words(lang);
      const shown: string[] = [];
      for (const name of ["sign-up", "to-play"]) {
        const chips = headerChips({
          orders: [{ id: "o1", seq: 2, state: "arrived", arrived_at: new Date(NOW - 60_000).toISOString(), pickup: null, pizzeria_name: "" } as never], // prettier-ignore
          items: [{ id: "q", title: say("chips.quiet.label"), kind: "quiet_hours", starts_at: new Date(NOW + 600_000).toISOString(), ends_at: new Date(NOW + 7200_000).toISOString(), delay_minutes: 0, location: null, visibility: "public" }], // prettier-ignore
          nowMs: NOW,
          zoneKey: "main",
          time: () => "20:10",
          say,
          finals: finalsTag(finalsModel(STATES[name], NOW), say),
        });
        // As player-header-chips' test: chips drawn small, so the three have room side by side and
        // the order and the turns show; at their own size Pulse's header holds one at a time.
        const css = (await (THEMES[theme] as () => Promise<string>)()) + ".lanstage-widget__chip { font-size: 16px !important; }"; // prettier-ignore
        // Pulse's whole header: the Dashboard's half header has room for a short chip only.
        const texts = await inBox(
          "Pulse rail",
          { entry: entry("finals", finalsFields(finalsModel(STATES[name], NOW), say) ?? {}) }, // prettier-ignore
          async (page) => {
            await entrancesDone(page);
            const seen: string[] = [];
            // THE FINALS in the mini tourney's own face, not the theme's.
            const face = await page.$eval(".lanstage-widget__chip--finals > .lanstage-widget__chip-label", (l) => getComputedStyle(l).fontFamily); // prettier-ignore
            expect(face).toMatch(/^"?lanstage-dinish/);
            for (let turn = 0; turn < 8; turn += 1) {
              // Only what is drawn: a hidden chip's innerText is its whole text.
              seen.push(await page.$eval(".lanstage-widget--clock", (c) => c.hasAttribute("data-chips-none") ? "" : [...c.querySelectorAll(".lanstage-widget__chip:not([data-chip-away])")].map((x) => [...x.querySelectorAll(":scope > *, .lanstage-widget__chip-turn")].filter((y) => getComputedStyle(y).display !== "none" && y.children.length === 0).map((y) => (y as HTMLElement).innerText).join(" ")).join(" | "))); // prettier-ignore
              if (SHOTS !== undefined && turn < 2) await page.screenshot({ path: `${SHOTS}/tag-${name}-${theme}-${lang}-turn${turn}.png`, clip: { x: 0, y: 0, width: 1920, height: 200 } }); // prettier-ignore
              await tick(page, 8000);
            }
            return seen;
          },
          css,
          (state) => {
            const header = state.regions.find((r) => (r.widgets as { widget: string }[]).some((x) => x.widget === "clock")); // prettier-ignore
            const clock = (header?.widgets as { widget: string; view: Record<string, unknown> }[] | undefined)?.find((x) => x.widget === "clock"); // prettier-ignore
            if (clock !== undefined) clock.view = { ...clock.view, chips };
            speak(lang)(state);
          },
        );
        shown.push(...texts);
      }
      const all = shown.join(" / ");
      expect(all.toUpperCase(), all).toContain(say("chips.finals.label").toUpperCase());
      expect(all, all).toContain(say("finals.places_left", { n: 7 }));
      expect(all, all).toContain(say("chips.finals.round", { n: 2 }));
      // Food first, quiet hours next, Finals after them.
      for (const s of shown) if (/finals/i.test(s) && s.includes("|")) expect(s.toUpperCase().indexOf("THE FINALS")).toBeGreaterThan(s.indexOf("|")); // prettier-ignore
      // One of the sign-up's words at a time, never both.
      for (const s of shown) expect(s.includes(say("chips.finals.join")) && s.includes(say("finals.places_left", { n: 7 })), s).toBe(false); // prettier-ignore
    }
  });
});
