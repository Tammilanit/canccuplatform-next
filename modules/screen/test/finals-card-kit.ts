/**
 * Finals' news cards in Chromium (#1723): the cases (each kind of a format, first time it comes),
 * the card's fonts and themes, and what a drawn card is measured by, for the card's browser tests
 * (player-finals-card.browser.test.ts in the Pulse hero, player-finals-card-boxes.browser.test.ts
 * in the smaller main boxes).
 */
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { finalsCard } from "../src/compose/finals-card.js";
import type { FinalsRead } from "../src/compose/finals.js";
import { words } from "../src/compose/words.js";
import { expect } from "vitest";
import { measure } from "./box-fill-kit.js";
import type { State } from "./box-fill-kit.js";
import { synthwaveCss, tick } from "./player-browser.js";
import { collectSamples, judgePage } from "./stack/readability.mjs";

export const FIXTURE = JSON.parse(
  readFileSync(new URL("fixtures/finals-formats.json", import.meta.url), "utf8"),
) as { formats: Record<string, FinalsRead[]>; stages: Record<string, FinalsRead> };
export const SHOTS = process.env.FINALS_SHOTS;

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
export function cardsOf(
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

export type Case = [string, string, FinalsRead, Record<string, unknown>];

/** The sign-up card and every kind of each format; `FINALS_ONLY=<kind>` keeps only that kind. */
export function casesOf(formats: string[]): Case[] {
  const all: Case[] = [
    ["open", "signup", FIXTURE.stages.signup as FinalsRead, { news: "open", season: FIXTURE.stages.signup?.season.id }], // prettier-ignore
    ...formats.flatMap((format) => Object.entries(cardsOf(format)).map(([kind, c]) => [kind, format, c.read, c.content] as Case)), // prettier-ignore
  ];
  const only = process.env.FINALS_ONLY;
  return all.filter((c) => only === undefined || c[0] === only);
}

async function dinish(): Promise<string> {
  const face = async (weight: number) => {
    const bytes = await readFile(new URL(`../player/fonts/dinish-${weight}-italic.woff2`, import.meta.url)); // prettier-ignore
    return `@font-face{font-family:"lanstage-dinish";font-style:italic;font-weight:${weight};src:url(data:font/woff2;base64,${bytes.toString("base64")})}`; // prettier-ignore
  };
  return (await face(700)) + (await face(800));
}
export const THEMES: Record<string, () => Promise<string>> = {
  default: dinish,
  synthwave: async () => (await dinish()) + (await synthwaveCss()),
};

export const speak = (lang: string) => (state: State) => {
  if (lang === "fi") (state as { tenant?: Record<string, unknown> }).tenant = { language: "fi" };
};

export interface Drawn {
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
  /** Each turn's page mark ("1 / 2") and its type size; "" while the matches take no pages. */
  marks: { text: string; size: number }[];
  /** Each turn: the shown lists of matches without their label above them. */
  unlabelled: number[];
  /** The wins boxes' widths, and how far the widest is from its row's inner edge, in px. */
  wins: { widths: number[]; gap: number };
  /** Players' dots that start a drawn line. */
  dotsFirst: string[];
}

/** The page mark, the labels, the wins boxes and the dots of the shown page. */
function details() {
  const card = document.querySelector(".lanstage-region--hero > .lanstage-widget--finals_card");
  const shown = (e: Element) => e.getClientRects().length > 0;
  const mark = card?.querySelector(".lanstage-widget__finals-card-page");
  const text = mark !== null && mark !== undefined && shown(mark) ? getComputedStyle(mark, "::after").content.replace(/"/g, "") : ""; // prettier-ignore
  const size = mark ? parseFloat(getComputedStyle(mark).fontSize) : 0;
  const unlabelled = [...(card?.querySelectorAll(".lanstage-widget__finals-card-match") ?? [])].filter((m) => shown(m) && !m.querySelector(":scope > .lanstage-widget__finals-card-label")).length; // prettier-ignore
  const scores = [...(card?.querySelectorAll(".lanstage-widget__finals-card-score") ?? [])].filter(shown); // prettier-ignore
  const gap = Math.max(0, ...scores.map((e) => {
    const row = e.closest("li") as HTMLElement;
    return row.getBoundingClientRect().right - row.clientLeft - e.getBoundingClientRect().right;
  })); // prettier-ignore
  const dotsFirst: string[] = [];
  for (const players of card?.querySelectorAll(".lanstage-widget__finals-card-players") ?? []) {
    if (!shown(players)) continue;
    const walk = document.createTreeWalker(players, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
      const s = n.textContent ?? "";
      for (let i = s.indexOf("·"); i > 0; i = s.indexOf("·", i + 1)) {
        const at = (a: number) => { const r = document.createRange(); r.setStart(n, a); r.setEnd(n, a + 1); return r.getBoundingClientRect(); }; // prettier-ignore
        let before = i - 1;
        while (before > 0 && /\s/.test(s[before] ?? "")) before -= 1;
        if (Math.abs(at(i).top - at(before).top) > at(i).height / 2)
          dotsFirst.push(s.slice(i, i + 20));
      }
    }
  }
  return { mark: { text, size }, unlabelled, wins: { widths: scores.map((e) => e.getBoundingClientRect().width), gap }, dotsFirst }; // prettier-ignore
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

export async function look(page: Page): Promise<Drawn> {
  const shown: string[][] = [];
  const overlaps: string[] = [];
  const marks: Drawn["marks"] = [];
  const unlabelled: number[] = [];
  let wins: Drawn["wins"] = { widths: [], gap: 0 };
  const dotsFirst: string[] = [];
  let whole = true;
  let smallest = Number.POSITIVE_INFINITY;
  const problems: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    const m = await measure(page, "hero");
    whole &&= m.whole;
    smallest = Math.min(smallest, ...m.parts.map((p) => p.size));
    problems.push(...judgePage(await page.evaluate(collectSamples)));
    overlaps.push(...(await page.evaluate(overlapsIn)));
    const d = await page.evaluate(details);
    marks.push(d.mark);
    unlabelled.push(d.unlabelled);
    wins = d.wins;
    dotsFirst.push(...d.dotsFirst);
    shown.push(await page.$$eval(".lanstage-region--hero .lanstage-widget__finals-card-match:not([data-page-away]) .lanstage-widget__finals-card-name", (els) => els.map((e) => e.textContent))); // prettier-ignore
    await tick(page, 10_000);
  }
  const per = Number(await page.getAttribute(".lanstage-region--hero > .lanstage-widget--finals_card", "data-fcard-per")); // prettier-ignore
  const counts = await page.$$eval(".lanstage-region--hero .lanstage-widget__finals-card-matches, .lanstage-region--hero .lanstage-widget__finals-card-results", (els) => els.filter((e) => e.getClientRects().length > 0).map((e) => e.children.length)); // prettier-ignore
  const most = Math.max(1, ...counts);
  return { whole, smallest, problems, per, most, overlaps, pages: Math.max(1, ...counts.map((n) => Math.ceil(n / Math.max(1, per)))), shown, marks, unlabelled, wins, dotsFirst }; // prettier-ignore
}

type View = Record<string, unknown> | null;

/** What every drawn card must be, in any main box: never cut, never small, every team shown. */
export function expectWhole(drawn: Drawn, at: string, view: View): void {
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
  // A card that takes pages says which page shows, at 33 px at the least; one page says nothing.
  const want = drawn.pages > 1 ? /^[1-3] \/ [2-3]$/ : /^$/;
  for (const m of drawn.marks) expect(m.text, `${at}: the page mark`).toMatch(want);
  if (drawn.pages > 1) expect(Math.min(...drawn.marks.map((m) => m.size)), at).toBeGreaterThanOrEqual(33); // prettier-ignore
  expect(drawn.unlabelled, `${at}: each list under its match's label`).toEqual([0, 0, 0]);
  const [a, b] = drawn.wins.widths;
  if (a !== undefined && b !== undefined) expect(Math.abs(a - b), `${at}: the wins boxes as wide`).toBeLessThan(0.5); // prettier-ignore
  expect(drawn.wins.gap, `${at}: the wins box flush with the row`).toBeLessThan(1);
  expect(drawn.dotsFirst, `${at}: no dot first on a line`).toEqual([]);
}
