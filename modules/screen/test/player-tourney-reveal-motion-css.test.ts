/**
 * Reduced motion keeps the reveal's frames still (#1090): every animation of the reveal's looks
 * plays only under `.lanstage-layout:not([data-motion="none"])`, so at the `none` level the slam, the
 * podium's rise, the cards' deal, the medal's ripple and the standings' slide stay put.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const DIR = new URL("../player/src/", import.meta.url);
const GATE = '.lanstage-layout:not([data-motion="none"])';

/** Each `animation` or `animation-name` declaration with the selectors of the rules around it. */
function animated(css: string): { decl: string; selectors: string[] }[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: { decl: string; selectors: string[] }[] = [];
  const open: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "{") open.push(text.slice(start, i).trim());
    else if (c === "}") open.pop();
    else if (c !== ";") continue;
    const decl = text.slice(start, i).trim();
    if (c !== "{" && /^animation(-name)?\s*:/.test(decl)) out.push({ decl, selectors: [...open] });
    start = i + 1;
  }
  return out;
}

/** A selector list's selectors: its commas outside brackets (`:is(a, b)` is one). */
function selectorsOf(list: string): string[] {
  const out: string[] = [];
  let [depth, start] = [0, 0];
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    depth += c === "(" ? 1 : c === ")" ? -1 : 0;
    if (c === "," && depth === 0) [out[out.length], start] = [list.slice(start, i), i + 1];
  }
  return [...out, list.slice(start)];
}

describe("the reveal's looks at the `none` motion level", () => {
  const files = readdirSync(DIR).filter((f) => /^tourney-reveal.*\.css$/.test(f));

  it("reads every look of the reveal", () => {
    expect(files.sort()).toEqual([
      "tourney-reveal-awards.css",
      "tourney-reveal-board.css",
      "tourney-reveal-recap.css",
      "tourney-reveal-winner.css",
      "tourney-reveal.css",
    ]);
  });

  it("plays each animation only under the motion gate", () => {
    const all = files.flatMap((f) => animated(readFileSync(new URL(f, DIR), "utf8")).map((a) => ({ f, ...a }))); // prettier-ignore
    // The slam, the rise, the deal, the ripple, the lift and the standings' slide at least.
    expect(all.length).toBeGreaterThanOrEqual(7);
    for (const { f, decl, selectors } of all)
      expect(selectors.some((s) => selectorsOf(s).every((one) => one.includes(GATE))), `${f}: ${decl}`).toBe(true); // prettier-ignore
  });

  it("finds an ungated animation", () => {
    const css = `@layer x { .a { animation: spin 1s; } ${GATE} .b { animation: spin 1s; } }`;
    expect(animated(css).map((a) => a.selectors.some((s) => s.includes(GATE)))).toEqual([false, true]); // prettier-ignore
  });
});
