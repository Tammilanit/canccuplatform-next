/**
 * Finals' news cards drawn in Chromium at 1920 × 1080 (#1723): each kind with 3, 8 and 12 teams,
 * in the default theme and Synthwave, and in a Finnish event's words; never cut, never under
 * 33 px (the meta step at 1080p), at most three pages. `FINALS_SHOTS=<dir>` also writes each as a
 * PNG there, for the PR beside the drawings.
 */
import { readFileSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { finalsCard } from "../src/compose/finals-card.js";
import type { FinalsRead } from "../src/compose/finals.js";
import { words } from "../src/compose/words.js";
import { claim, inBox, measure, start, stop } from "./box-fill-kit.js";
import type { State } from "./box-fill-kit.js";
import { entrancesDone, synthwaveCss, tick } from "./player-browser.js";
import { collectSamples, judgePage } from "./stack/readability.mjs";

const FIXTURE = JSON.parse(
  readFileSync(new URL("fixtures/finals-formats.json", import.meta.url), "utf8"),
) as { formats: Record<string, FinalsRead[]>; stages: Record<string, FinalsRead> };
const SHOTS = process.env.FINALS_SHOTS;

/** The match a snapshot decided that the one before had open. */
function decided(before: FinalsRead, after: FinalsRead): { round: number; match: string } | null {
  for (const round of after.rounds)
    for (const m of round.matches) {
      const was = before.rounds.find((x) => x.round === round.round)?.matches.find((x) => x.id === m.id); // prettier-ignore
      if (m.result !== null && (was === undefined || was.result === null)) return { round: round.round, match: m.id ?? "" }; // prettier-ignore
    }
  return null;
}

/** Each card kind of a format, first time it comes: the read and the claim's content. */
function cardsOf(
  format: string,
): Record<string, { read: FinalsRead; content: Record<string, unknown> }> {
  // prettier-ignore
  const steps = FIXTURE.formats[format] as FinalsRead[];
  const out: Record<string, { read: FinalsRead; content: Record<string, unknown> }> = {};
  const first = steps[0] as FinalsRead;
  out.drawn = { read: { ...first, left_out: format === "twelve" ? 3 : 0 }, content: { news: "drawn", season: first.season.id } }; // prettier-ignore
  for (let i = 1; i < steps.length; i += 1) {
    const r = steps[i] as FinalsRead;
    const d = decided(steps[i - 1] as FinalsRead, r);
    const content = { news: "result", season: r.season.id, ...d };
    const kind = finalsCard(r, content, words("en"))?.kind as string;
    out[kind] ??= { read: r, content };
  }
  return out;
}

const ONLY = process.env.FINALS_ONLY;
const ALL: [string, string, FinalsRead, Record<string, unknown>][] = [
  ["open", "signup", FIXTURE.stages.signup as FinalsRead, { news: "open", season: FIXTURE.stages.signup?.season.id }], // prettier-ignore
  ...["three", "eight", "twelve"].flatMap(
    (format) =>
    Object.entries(cardsOf(format)).map(([kind, c]) => [kind, format, c.read, c.content] as [string, string, FinalsRead, Record<string, unknown>]), // prettier-ignore
  ),
];

/** `FINALS_ONLY=<kind>` draws only that kind, to repeat one quickly. */
const CASES = ALL.filter((c) => ONLY === undefined || c[0] === ONLY);

async function dinish(): Promise<string> {
  const face = async (weight: number) => {
    const bytes = await readFile(new URL(`../player/fonts/dinish-${weight}-italic.woff2`, import.meta.url)); // prettier-ignore
    return `@font-face{font-family:"lanstage-dinish";font-style:italic;font-weight:${weight};src:url(data:font/woff2;base64,${bytes.toString("base64")})}`; // prettier-ignore
  };
  return (await face(700)) + (await face(800));
}
const THEMES: Record<string, () => Promise<string>> = {
  default: dinish,
  synthwave: async () => (await dinish()) + (await synthwaveCss()),
};

const speak = (lang: string) => (state: State) => {
  if (lang === "fi") (state as { tenant?: Record<string, unknown> }).tenant = { language: "fi" };
};

interface Drawn {
  whole: boolean;
  smallest: number;
  problems: string[];
  pages: number;
  per: number;
  /** Each page's shown team names, three turns of the page clock. */
  shown: string[][];
  /** The most matches of one list, and lines of words drawn over one another. */
  most: number;
  overlaps: string[];
}

/** Text boxes of the card that cross one another (a row under a note, as a squeezed grid drew). */
function overlapsIn(): string[] {
  const boxes =
    [...document.querySelectorAll<HTMLElement>(".lanstage-region--hero .lanstage-widget--finals_card :is(p, li)")] // prettier-ignore
      .filter((e) => e.getClientRects().length > 0 && !e.querySelector("p, li"))
      .map((e) => ({ e, r: e.getBoundingClientRect() }));
  const out: string[] = [];
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1)) {
      if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
      const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (x > 2 && y > 2) out.push(`${a.e.textContent} × ${b.e.textContent}`);
    }
  return out;
}

async function look(page: Page): Promise<Drawn> {
  const shown: string[][] = [];
  const overlaps: string[] = [];
  let whole = true;
  let smallest = Number.POSITIVE_INFINITY;
  const problems: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    const m = await measure(page, "hero");
    whole &&= m.whole;
    smallest = Math.min(smallest, ...m.parts.map((p) => p.size));
    problems.push(...judgePage(await page.evaluate(collectSamples)));
    overlaps.push(...(await page.evaluate(overlapsIn)));
    shown.push(await page.$$eval(".lanstage-region--hero .lanstage-widget__finals-card-match:not([data-page-away]) .lanstage-widget__finals-card-name", (els) => els.map((e) => e.textContent))); // prettier-ignore
    await tick(page, 10_000);
  }
  const per = Number(await page.getAttribute(".lanstage-region--hero > .lanstage-widget--finals_card", "data-fcard-per")); // prettier-ignore
  const counts = await page.$$eval(".lanstage-region--hero .lanstage-widget__finals-card-matches, .lanstage-region--hero .lanstage-widget__finals-card-results", (els) => els.map((e) => e.children.length)); // prettier-ignore
  const most = Math.max(1, ...counts);
  return { whole, smallest, problems, per, most, overlaps, pages: Math.max(1, ...counts.map((n) => Math.ceil(n / Math.max(1, per)))), shown }; // prettier-ignore
}

const browser = await start();

describe.skipIf(browser === undefined)("Finals' news cards in Chromium", () => {
  beforeAll(async () => {
    if (SHOTS !== undefined) await mkdir(SHOTS, { recursive: true });
  });
  afterAll(stop);

  const cases = Object.keys(THEMES).flatMap((theme) => CASES.map((c) => [theme, ...c] as const));
  it.each(cases)(
    "%s: %s card, %s",
    async (theme, kind, format, read, content) => {
      // The Finnish words in the default theme, with 8 and 12 teams, where they are longest.
      const langs = theme === "default" && format !== "three" ? ["en", "fi"] : ["en"];
      for (const l of langs) {
        const view = finalsCard(read, content, words(l as "en" | "fi"));
        expect(view, `${kind} ${format}`).not.toBeNull();
        const css = await (THEMES[theme] as () => Promise<string>)();
        const drawn = await inBox(
          "Pulse hero",
          { claim: claim("hero", "finals_card", { ...content, ...view }) },
          async (page) => {
            await entrancesDone(page);
            if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/card-${kind}-${format}-${theme}${l === "fi" ? "-fi" : ""}.png` }); // prettier-ignore
            return look(page);
          },
          css,
          speak(l),
        );
        const at = `${theme} ${kind} ${format} ${l}`;
        expect(drawn.whole, `${at}: every part inside the card`).toBe(true);
        expect(drawn.problems, `${at}: ${drawn.problems.join("\n")}`).toEqual([]);
        expect(drawn.smallest, at).toBeGreaterThanOrEqual(33);
        expect(drawn.pages, at).toBeLessThanOrEqual(3);
        // Every match on one page, or a page per match (9 and 12 teams): never two on some pages.
        expect([1, drawn.most], at).toContain(drawn.per);
        expect(drawn.overlaps, `${at}: no words over others`).toEqual([]);
        // Every match shows on some page inside three turns of the page clock (30 s < 90 s).
        const names = new Set(drawn.shown.flat());
        const teams = ((view?.drawn ?? view?.round_done) as { matches?: { teams: { name: string }[] }[] } | undefined)?.matches?.flatMap((m) => m.teams.map((t) => t.name)) ?? []; // prettier-ignore
        for (const t of teams) expect(names.has(t), `${at}: ${t} shown`).toBe(true);
      }
    },
    60_000,
  );
});
