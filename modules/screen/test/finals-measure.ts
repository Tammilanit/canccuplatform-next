/**
 * The Finals box's page measures for player-finals.browser.test.ts: what the lead checked by eye
 * (#1730's fix rounds) as numbers, on the shown page of the box in the Right now region.
 */
import type { Page } from "playwright-core";

export interface Foot {
  legend: boolean;
  /** Its shown words, one string per drawn line. */
  lines: string[];
}

export interface Shape {
  /** The gold pill's room at its text's nearer end, in its font sizes; null: no pill. */
  pill: number | null;
  /** The most lines a drawn road name takes. */
  roadLines: number;
  /** The tallest shown team row less the lowest, in px. */
  rowSpread: number;
  /** The most that side-by-side columns' first rows start apart, in px. */
  columnSpread: number;
  /** How far down the box its text reaches, the foot's pill aside: 0 to 1. */
  fill: number;
}

/** What the lead checked by eye (#1730's second fix round), measured on the shown page. */
export const shapeOf = (page: Page): Promise<Shape> =>
  page.$eval(".lanstage-region--right_now .lanstage-widget--finals", (box) => {
    const shown = (e: Element) => e.getClientRects().length > 0;
    const lines = (e: Element) => {
      const range = document.createRange();
      range.selectNodeContents(e);
      return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size; // prettier-ignore
    };
    const pill = [...box.querySelectorAll(".lanstage-widget__finals-chip")].find(shown);
    let room: number | null = null;
    if (pill !== undefined) {
      const range = document.createRange();
      range.selectNodeContents(pill);
      const text = range.getBoundingClientRect();
      const r = pill.getBoundingClientRect();
      room = Math.min(text.left - r.left, r.right - text.right) / parseFloat(getComputedStyle(pill).fontSize); // prettier-ignore
    }
    const rows = [...box.querySelectorAll(".lanstage-widget__finals-match:not([data-page-away]) .lanstage-widget__finals-team")].map((t) => t.getBoundingClientRect().height); // prettier-ignore
    const firsts = [...box.querySelectorAll(".lanstage-widget__finals-match:not([data-page-away])")].map((m) => [m.getBoundingClientRect().top, m.querySelector(".lanstage-widget__finals-team")?.getBoundingClientRect().top ?? 0] as const); // prettier-ignore
    const spread = (xs: number[]) => (xs.length === 0 ? 0 : Math.max(...xs) - Math.min(...xs));
    const columns = Math.max(0, ...firsts.map(([top]) => spread(firsts.filter(([t]) => Math.abs(t - top) < 2).map(([, f]) => f)))); // prettier-ignore
    const inner = box.querySelector(".lanstage-widget__finals")?.getBoundingClientRect();
    const foot = ".lanstage-widget__finals-chip, .lanstage-widget__finals-champ, .lanstage-widget__finals-players, .lanstage-widget__finals-season"; // prettier-ignore
    const bottom = Math.max(...[...box.querySelectorAll(".lanstage-widget__finals p, .lanstage-widget__finals li")].filter((e) => shown(e) && !e.matches(foot)).map((e) => e.getBoundingClientRect().bottom)); // prettier-ignore
    return {
      pill: room,
      roadLines: Math.max(0, ...[...box.querySelectorAll(".lanstage-widget__finals-road-name")].filter(shown).map(lines)), // prettier-ignore
      rowSpread: spread(rows),
      columnSpread: columns,
      fill: inner === undefined ? 0 : (bottom - inner.top) / inner.height,
    };
  });

/** The shown team names that wrap beside their mark rather than stand whole above it. */
export const splitNames = (page: Page) =>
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
/** The shown through line and legend under the matches, each as its drawn lines' words. */
export const footOf = (page: Page): Promise<Foot[]> =>
  page.$$eval(
    ".lanstage-region--right_now :is(.lanstage-widget__finals-through, .lanstage-widget__finals-legend)",
    (els) =>
      els
        .filter((e) => e.getClientRects().length > 0)
        .map((p) => {
          const rows = new Map<number, string[]>();
          const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
            for (const m of (n.textContent ?? "").matchAll(/\S+/g)) {
              const r = document.createRange();
              r.setStart(n, m.index);
              r.setEnd(n, m.index + m[0].length);
              const box = r.getClientRects()[0];
              if (box === undefined || box.width === 0) continue; // a hidden part draws no words
              const top = [...rows.keys()].find((k) => Math.abs(k - box.top) < box.height / 2) ?? box.top; // prettier-ignore
              rows.set(top, [...(rows.get(top) ?? []), m[0]]);
            }
          }
          const lines = [...rows.entries()].sort((x, y) => x[0] - y[0]).map(([, w]) => w.join(" "));
          return { legend: p.matches(".lanstage-widget__finals-legend"), lines };
        }),
  );
