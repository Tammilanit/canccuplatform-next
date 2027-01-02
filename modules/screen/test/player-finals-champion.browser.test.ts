/// <reference lib="dom" />
/**
 * The Finals champions on the whole screen (#1724), in Chromium at 1920 × 1080: the team, the
 * season and three players never cut and never under 33 px, with long team and player names too,
 * in the default theme and Synthwave (THE FINALS' own look in both) and in a Finnish event's
 * words; the effects play behind the card and the bar drains over the hold. `FINALS_SHOTS=<dir>`
 * also writes the start and the middle of the hold as PNGs there, for the PR beside the drawing,
 * and `FINALS_VIDEO=<dir>` a few seconds of the effects as a video.
 */
import { mkdir, readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { finalsChampion } from "../src/compose/finals-champion.js";
import type { FinalsRead } from "../src/compose/finals.js";
import { words } from "../src/compose/words.js";
import { measure } from "./box-fill-kit.js";
import { THEMES } from "./finals-card-kit.js";
import { bundle, draw, entrancesDone, launch, screenPage, tick } from "./player-browser.js";
import { collectSamples, judgePage } from "./stack/readability.mjs";

interface Region {
  id: string;
  role?: string | null;
  claim: unknown;
}
interface State {
  time: string;
  regions: Region[];
  tenant?: Record<string, unknown>;
}
const ZONES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as { landscape: State };
const FIXTURE = JSON.parse(
  await readFile(new URL("fixtures/finals-formats.json", import.meta.url), "utf8"),
) as { stages: Record<string, FinalsRead> };
const SHOTS = process.env.FINALS_SHOTS;
const VIDEO = process.env.FINALS_VIDEO;
const NOW = Date.parse("2027-01-08T18:01:00Z");
const HOLD = 180_000;

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** The read with its champions, their names as given (made up, as everywhere in Finals). */
function readWith(team: string, players: string[], season = "Winter Cup"): FinalsRead {
  const r = structuredClone(FIXTURE.stages.done as FinalsRead);
  r.season = { ...r.season, name: season };
  r.champions = { id: "7", name: team, players };
  r.teams = r.teams.map((t) => (t.id === "7" ? { ...t, name: team, players } : t));
  return r;
}
const NAMES: Record<string, FinalsRead> = {
  drawn: readWith("Team 7", ["Routa", "Karhu", "Majava"]),
  long: readWith(
    "The Unstoppable Frostbitten Squad",
    ["Supercalifragilistic", "Xx_NightOwl_Sniper_xX", "Lumiukko Pakkasherra"],
    "Midwinter Invitational Showdown",
  ),
};

/** The demo zone with the champions' claim in its full screen, `elapsed` into its hold. */
function stateOf(view: Record<string, unknown>, elapsed: number, lang: string): State {
  const s = structuredClone(ZONES.landscape);
  s.time = new Date(NOW).toISOString();
  const until = NOW - elapsed + HOLD;
  const content = {
    news: "champions",
    season: "1",
    ...view,
    fx: { kinds: "confetti-fireworks-streamers-sparkles", from: new Date(NOW - elapsed).toISOString() }, // prettier-ignore
    drain: { at: new Date(until).toISOString(), end: new Date(until + HOLD).toISOString() },
  };
  s.regions = s.regions.map((r) =>
    r.role === "full"
      ? { ...r, claim: { override_id: "ov_champ", hidden: false, role: "full", rank: 65, template: "finals_champion", content, steps: null, sound: null, on_end: "resume", starts_at: new Date(NOW - elapsed).toISOString(), ends_at: null, expires_at: new Date(until).toISOString() } } // prettier-ignore
      : r,
  );
  if (lang === "fi") s.tenant = { ...s.tenant, language: "fi" };
  return s;
}

/** The claim as drawn: every part inside, its smallest type, the players' lines, the problems. */
async function look(page: Page) {
  const m = await measure(page, "_full");
  const players = await page.$$eval(".lanstage-widget__finals-champion-players > li", (els) =>
    els.map((e) => ({ text: e.textContent, shown: e.getClientRects().length > 0 })),
  );
  const fx = await page.$$eval(".lanstage-region--_full .lanstage-widget__fx canvas", (c) => c.length); // prettier-ignore
  const bar = await page.$$eval(".lanstage-region--_full .lanstage-widget__drain", (c) => c.length);
  return {
    whole: m.whole,
    smallest: Math.min(...m.parts.map((p) => p.size)),
    players,
    fx,
    bar,
    problems: judgePage(await page.evaluate(collectSamples)),
  };
}

describe.skipIf(browser === undefined)("the Finals champions on the whole screen", () => {
  const cases = Object.keys(THEMES).flatMap((theme) =>
    Object.keys(NAMES).flatMap((names) =>
      (theme === "default" ? ["en", "fi"] : ["en"]).map((lang) => [theme, names, lang] as const),
    ),
  );
  it.each(cases)(
    "%s, %s names, %s",
    async (theme, names, lang) => {
      if (browser === undefined || code === undefined) return;
      const view = finalsChampion(NAMES[names], { season: "1" }, words(lang as "en" | "fi"));
      expect(view).not.toBeNull();
      const css = await (THEMES[theme] as () => Promise<string>)();
      for (const [at, elapsed] of [
        ["start", 1000],
        ["middle", HOLD / 2],
      ] as const) {
        const page = await screenPage(browser, code, [1920, 1080], NOW, css);
        try {
          await draw(page, stateOf(view ?? {}, elapsed, lang));
          await page.waitForTimeout(400);
          await tick(page, 0);
          // The effects' canvas comes with the screen's frame loop.
          await page.evaluate(() => { (window as unknown as { lanstageScreen: { start(): void } }).lanstageScreen.start(); }); // prettier-ignore
          await page.waitForSelector(".lanstage-region--_full .lanstage-widget__fx canvas", { state: "attached" }); // prettier-ignore
          await entrancesDone(page);
          const drawn = await look(page);
          const where = `${theme} ${names} ${lang} ${at}`;
          expect(drawn.whole, `${where}: every part inside`).toBe(true);
          expect(drawn.smallest, where).toBeGreaterThanOrEqual(33);
          expect(drawn.problems, `${where}: ${drawn.problems.join("\n")}`).toEqual([]);
          // Three lines at the least: each player on a line of their own, all shown.
          expect(
            drawn.players.map((p) => p.shown),
            where,
          ).toEqual([true, true, true]);
          expect(drawn.fx, `${where}: the effects play`).toBe(1);
          expect(drawn.bar, `${where}: the bar of the hold`).toBe(1);
          if (SHOTS !== undefined) {
            await mkdir(SHOTS, { recursive: true });
            await page.screenshot({ path: `${SHOTS}/champion-${names}-${theme}-${at}${lang === "fi" ? "-fi" : ""}.png` }); // prettier-ignore
          }
        } finally {
          await page.close();
        }
      }
    },
    60_000,
  );

  it.skipIf(VIDEO === undefined)(
    "a few seconds of the effects, as a video",
    async () => {
      if (browser === undefined || code === undefined || VIDEO === undefined) return;
      const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: { dir: VIDEO, size: { width: 1280, height: 720 } },
      });
      const page = await context.newPage();
      await page.setContent(
        `<!doctype html><html><head><style>${code.css}</style><style>${await (THEMES.default as () => Promise<string>)()}</style></head><body class="lanstage-surface--screen"></body></html>`, // prettier-ignore
      );
      await page.addScriptTag({ content: code.js });
      // The server's clock runs with the page's, so the effects move as on a screen.
      await page.evaluate((now) => {
        const w = window as unknown as Record<string, unknown>;
        const start = performance.now();
        const { Screen } = w.lanstagePlayer as { Screen: new (host: unknown) => unknown };
        w.lanstageScreen = new Screen({ serverNow: () => now + performance.now() - start, reducedMotion: () => false }); // prettier-ignore
      }, NOW);
      const view = finalsChampion(NAMES.drawn, { season: "1" }, words("en")) ?? {};
      await draw(page, stateOf(view, 0, "en"));
      await page.evaluate(() => { (window as unknown as { lanstageScreen: { start(): void } }).lanstageScreen.start(); }); // prettier-ignore
      for (let i = 0; i < 8; i += 1) {
        await page.evaluate(() => { (window as unknown as { lanstageScreen: { tick(): void } }).lanstageScreen.tick(); }); // prettier-ignore
        await page.waitForTimeout(1000);
      }
      await context.close();
    },
    60_000,
  );
});
