/// <reference lib="dom" />
/**
 * The text profile of the fit cascade (#1088, plan Task 3): a box that is not a list grows or
 * steps down on the type scale's steps and never below its floor (meta, 3.4u); a heading or a
 * game name shrinks to its own floor and never breaks inside a word; and nothing is cut.
 */
import { afterAll, describe, expect, it } from "vitest";
import type { Box, Filled } from "./box-fill-kit.js";
import { GAME, claim, entry, filled, inBox, start, stop } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

const STEPS = [3.4, 4, 4.4, 5.5, 8, 16];
/** The longest an announcement may be: a 60-character title and a 140-character body (E17). */
const LONG_TITLE = "Dinner is served in the main hall for all who ordered pizza!";
const LONG_BODY =
  "Bring your own cup and plate, take one portion first and come back for more after 19:30. Vegetarian trays are on the left, by the windows!";
const LONG_GAME = "Demo Quest: The Long Winter Campaign";

/** Each drawn text's size in the screen's unit, where it is under the floor or off the scale. */
function offScale(f: Filled): string[] {
  return f.parts
    .filter((p) => !p.classes.includes("image") && p.size > 0)
    .filter(
      (p) =>
        p.size < 3.4 * f.unit - 0.5 || !STEPS.some((s) => Math.abs(p.size - s * f.unit) <= 0.5),
    ) // prettier-ignore
    .map((p) => `${p.classes} ${(p.size / f.unit).toFixed(2)}u`);
}

/** Every word of the region's texts that the browser broke across two lines. */
function brokenWords(id: string): string[] {
  const region = document.querySelector(`.lanstage-region--${id}`);
  const broken: string[] = [];
  if (region === null) return ["no region"];
  const walk = document.createTreeWalker(region, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) {
    const text = node.textContent ?? "";
    for (const m of text.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const tops = new Set(
        [...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)),
      );
      if (tops.size > 1) broken.push(m[0]);
    }
  }
  return broken;
}

describe.skipIf(browser === undefined)("the text profile", { timeout: 60_000 }, () => {
  it.each<[Box, string]>([
    ["Dashboard box", "rail"],
    ["Pulse rail", "rail"],
    ["Dashboard hero", "hero"],
    ["Pulse hero", "hero"],
  ])("a long announcement in the %s steps down to 3.4u and never below", async (box, role) => {
    const content = { title: LONG_TITLE, body: LONG_BODY, level: "info" };
    const f = await filled(box, { claim: claim(role, "announcement", content) });
    expect(offScale(f)).toEqual([]);
    expect(f.problems).toEqual([]);
    expect(f.whole).toBe(true);
  });

  it.each<Box>(["Dashboard box", "Pulse rail", "Dashboard hero", "Pulse hero"])(
    "a long game name in the %s shrinks to its floor and does not break mid-word",
    async (box) => {
      const holds = { entry: entry("hot_game", { game: { ...GAME, name: LONG_GAME }, players: 14, since: new Date().toISOString() }) }; // prettier-ignore
      const f = await filled(box, holds);
      expect(f.problems).toEqual([]);
      expect(f.whole).toBe(true);
      const id = box.endsWith("rail") ? "rail" : box.endsWith("hero") ? "hero" : "right_now";
      expect(await inBox(box, holds, (page) => page.evaluate(brokenWords, id))).toEqual([]);
    },
  );

  it("a short announcement in a Dashboard box grows a step above the row", async () => {
    const content = { title: "Doors open", body: null, level: "info" };
    const f = await filled("Dashboard box", { claim: claim("rail", "announcement", content) });
    const title = f.parts.find((p) => p.classes.includes("title"));
    expect(offScale(f)).toEqual([]);
    expect((title?.size ?? 0) / f.unit).toBeGreaterThan(4.4);
  });
});
