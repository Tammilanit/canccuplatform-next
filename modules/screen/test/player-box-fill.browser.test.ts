/// <reference lib="dom" />
/**
 * Every widget fills its box as one balanced composition (#980), in Chromium, where the sizes are
 * real: no band of a box's inner area over a quarter of its height left empty (the clear-screen
 * rule of test/stack/clear.mjs, here for every box and without counting the glow band behind the
 * text), none over a third of its width, and each widget's main thing the largest: the countdown's
 * digits, the hot game's cover and name, a trend arrow at its number's size.
 */
import { afterAll, describe, expect, it } from "vitest";
import { GAME, VIEWS, claim, filled, partsOf, start, stop } from "./box-fill-kit.js";
import type { Box, Filled, Part } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

/** The box holds one composition: no empty band over a quarter down or a third across. */
function balanced(f: Filled, where: string): void {
  expect(f.emptyDown, `${where}: the widest empty band down`).toBeLessThanOrEqual(0.25);
  expect(f.emptyAcross, `${where}: the widest empty band across`).toBeLessThanOrEqual(0.34);
}

const area = (p: Part): number => (p.right - p.left) * (p.bottom - p.top);
const largest = (parts: Part[]): number => Math.max(0, ...parts.map((p) => p.size));

describe.skipIf(browser === undefined)("a widget in its box", { timeout: 120_000 }, () => {
  it.each<Box>(["Pulse hero", "Pulse rail", "Dashboard hero", "Dashboard box"])(
    "draws the countdown as one group in the %s, its digits the largest",
    async (box) => {
      const f = await filled(box, { entry: VIEWS.countdown() });
      balanced(f, box);
      const digits = partsOf(f, "big");
      expect(digits.length, "the digits are drawn").toBeGreaterThan(0);
      const others = f.parts.filter((p) => !digits.includes(p));
      expect(largest(digits)).toBeGreaterThan(largest(others));
    },
  );

  it.each<Box>(["Pulse hero", "Pulse rail", "Dashboard box"])(
    "gives the hot game's cover the room in the %s, and its name large",
    async (box) => {
      const f = await filled(box, { entry: VIEWS.hot_game() });
      balanced(f, box);
      const [cover] = partsOf(f, "image");
      expect(cover, "the cover is drawn").toBeDefined();
      const share = box === "Pulse hero" ? 0.3 : 0.2;
      expect(area(cover as Part) / (f.width * f.height)).toBeGreaterThanOrEqual(share);
      const [name] = partsOf(f, "big");
      expect((name?.size ?? 0) / f.unit).toBeGreaterThanOrEqual(box === "Pulse hero" ? 11 : 6);
    },
  );

  it("draws Moments' surging game in the hero as the widget is drawn: its cover large", async () => {
    const content = { game: GAME, players: 14, since: new Date(Date.now()).toISOString() };
    const f = await filled("Pulse hero", { claim: claim("hero", "hot_game", content) });
    balanced(f, "the hero's claim");
    const [cover] = partsOf(f, "image");
    expect(area(cover as Part) / (f.width * f.height)).toBeGreaterThanOrEqual(0.3);
  });

  it("scales an announcement in the rail to the box", async () => {
    const content = { title: "Dinner is served", body: "Café, until 19:15", level: "info" };
    const f = await filled("Pulse rail", { claim: claim("rail", "announcement", content) });
    balanced(f, "the rail's announcement");
    const [title] = partsOf(f, "title");
    expect((title?.size ?? 0) / f.unit).toBeGreaterThanOrEqual(7);
  });

  it.each<Box>(["Pulse hero", "Pulse rail", "Dashboard box"])(
    "balances the food box in the %s",
    async (box) => {
      balanced(await filled(box, { entry: VIEWS.food() }), box);
    },
  );

  it.each<Box>(["Pulse hero", "Pulse rail", "Dashboard box"])(
    "sets each trend arrow beside its number at its size in the %s",
    async (box) => {
      const f = await filled(box, { entry: VIEWS.stats() });
      balanced(f, box);
      const numbers = partsOf(f, "big");
      const arrows = f.parts.filter((p) => p.classes.includes("canccu-widget__trend--"));
      expect(arrows).toHaveLength(2);
      for (const arrow of arrows) {
        const number = numbers.find((n) => n.bottom > arrow.top && n.top < arrow.bottom);
        expect(number, "a number on the arrow's line").toBeDefined();
        const n = number as Part;
        expect(arrow.size / n.size, "the arrow's size to its number's").toBeGreaterThanOrEqual(0.4);
        expect((arrow.left - n.right) / n.size, "the gap to its number").toBeLessThanOrEqual(0.3);
      }
    },
  );
});
