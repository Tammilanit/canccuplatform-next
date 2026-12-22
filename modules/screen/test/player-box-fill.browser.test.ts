/// <reference lib="dom" />
/**
 * Every widget fills its box as one balanced composition (#980), in Chromium, where the sizes are
 * real: no band of a box's inner area over a quarter of its height left empty (the clear-screen
 * rule of test/stack/clear.mjs, here for every box and without counting the glow band behind the
 * text), none over two fifths of its width (a left-aligned title's ragged right is no void), and each widget's main thing the largest: the countdown's
 * digits, the hot game's count and name, a trend arrow at its number's size.
 */
import { afterAll, describe, expect, it } from "vitest";
import { GAME, VIEWS, WIDE_FONT, claim, filled, partsOf, start, stop } from "./box-fill-kit.js";
import type { Box, Filled, Part } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

/** The box holds one composition: no empty band over a quarter down or two fifths across. */
function balanced(f: Filled, where: string): void {
  expect(f.emptyDown, `${where}: the widest empty band down`).toBeLessThanOrEqual(0.25);
  expect(f.emptyAcross, `${where}: the widest empty band across`).toBeLessThanOrEqual(0.4);
  // And reads across the hall, as the screen shots judge it: nothing cut, small or faint.
  expect(f.problems, `${where}: the screen's text`).toEqual([]);
  expect(overlaps(f), `${where}: parts drawn over each other`).toEqual([]);
}

/**
 * The pairs of parts drawn over each other: by over a third of the smaller one's height, as a text
 * part's box holds its font's whole ascent and descent, which lines set tight touch.
 */
function overlaps(f: Filled): string[] {
  const out: string[] = [];
  f.parts.forEach((a, i) => {
    for (const b of f.parts.slice(i + 1)) {
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      const short = Math.min(a.bottom - a.top, b.bottom - b.top);
      if (across > 1 && down > short / 3) out.push(`${a.classes} × ${b.classes}`);
    }
  });
  return out;
}

const largest = (parts: Part[]): number => Math.max(0, ...parts.map((p) => p.size));

describe.skipIf(browser === undefined)("a widget in its box", { timeout: 120_000 }, () => {
  it.each<Box>([
    "Pulse hero",
    "Pulse rail",
    "Dashboard hero",
    "Dashboard box",
    "Dashboard grown box",
  ])("draws the countdown as one group in the %s, its digits the largest", async (box) => {
    const f = await filled(box, { entry: VIEWS.countdown() });
    balanced(f, box);
    expect(f.whole, "nothing runs out of the box").toBe(true);
    const digits = partsOf(f, "big");
    expect(digits.length, "the digits are drawn").toBeGreaterThan(0);
    const others = f.parts.filter((p) => !digits.includes(p));
    expect(largest(digits)).toBeGreaterThan(largest(others));
  });

  it.each<Box>(["Pulse rail", "Dashboard box"])(
    "steps the count down to fit the %s in the widest display font, never cut",
    async (box) => {
      const f = await filled(box, { entry: VIEWS.countdown() }, await WIDE_FONT);
      expect(f.whole).toBe(true);
      const digits = partsOf(f, "big");
      expect(digits.length).toBeGreaterThan(0);
      expect(largest(digits)).toBeGreaterThan(largest(f.parts.filter((p) => !digits.includes(p))));
      // A whole step of the type scale, never one between (#1030).
      expect(["16.0", "8.0", "5.5", "4.0"]).toContain((largest(digits) / f.unit).toFixed(1));
      // On one line, never wrapped under itself (#918; the count was credited a check it lacked, #1328).
      const tops = digits.map((p) => p.top);
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(largest(digits) / 2);
    },
  );

  // The hot game as frames r6-01 and r6-02 draw it (#1265): its card art is the box's ground
  // (widget.ts), its count the largest thing in it and its name large, at the frames' sizes in the
  // hero and on the type scale in any other box.
  it.each<Box>(["Pulse hero", "Pulse rail", "Dashboard box", "Dashboard hero"])(
    "draws the hot game as one composition in the %s, its count the largest and its name large",
    async (box) => {
      const f = await filled(box, { entry: VIEWS.hot_game() });
      balanced(f, box);
      expect(f.whole, "nothing runs out of the box").toBe(true);
      const [count] = partsOf(f, "hot-players");
      const [name] = partsOf(f, "hot-title");
      expect(count, "the count is drawn").toBeDefined();
      expect(name, "the name is drawn").toBeDefined();
      const others = f.parts.filter((p) => p !== count && !p.classes.includes("image"));
      expect(count?.size).toBeGreaterThanOrEqual(largest(others));
      const floor = { "Pulse hero": 10 }[box as string] ?? 4;
      expect((name?.size ?? 0) / f.unit).toBeGreaterThanOrEqual(floor);
    },
  );

  it("draws Moments' surging game in the hero as the widget is drawn: its name at the frame's size", async () => {
    const content = { game: GAME, players: 14, since: new Date(Date.now()).toISOString() };
    const f = await filled("Pulse hero", { claim: claim("hero", "hot_game", content) });
    balanced(f, "the hero's claim");
    const [name] = partsOf(f, "hot-title");
    expect((name?.size ?? 0) / f.unit).toBeGreaterThanOrEqual(10);
  });

  /** The parts of `f` off the type scale's steps, art aside. */
  const offScale = (f: Filled): string[] =>
    f.parts
      .filter((p) => !p.classes.includes("image") && p.size > 0)
      .filter((p) => ![3.4, 4, 4.4, 5.5, 8, 16].some((s) => Math.abs(p.size - s * f.unit) <= 0.5))
      .map((p) => `${p.classes} ${(p.size / f.unit).toFixed(2)}u`);

  // Out of the hero the hot game keeps the type scale (#1030), a whole step down where it is short
  // of room; a hero with the frames' room draws their sizes (#1265, the layout guard lets it), a
  // smaller one, the Dashboard's, keeps the scale (hot-game.css), which the guard no longer checks.
  it.each<Box>(["Pulse rail", "Dashboard box", "Dashboard hero"])("draws the hot game in the %s on the type scale", async (box) => {
    const f = await filled(box, { entry: VIEWS.hot_game() });
    expect(offScale(f)).toEqual([]);
  }); // prettier-ignore

  // The hero is a box (#1030): an announcement there keeps the type scale, its label the box's
  // heading.
  it("draws an announcement in the Dashboard hero on the type scale", async () => {
    const content = { title: "Dinner is served", body: "Café, until 19:15", level: "info" };
    const f = await filled("Dashboard hero", { claim: claim("hero", "announcement", content) });
    expect(offScale(f)).toEqual([]);
    const kicker = f.parts.find((p) => p.classes.includes("kicker") || p.classes.includes("label-text")); // prettier-ignore
    expect(((kicker?.size ?? 0) / f.unit).toFixed(2)).toBe("4.00");
  });

  // The small showcase's card (stack/handed.mjs withSmallShowcase): crowded in the Dashboard's
  // hero, its line steps to row rather than clamp, its title stays at number (the hall's floors).
  it("shows a showcase in the Dashboard hero whole, its line a step down", async () => {
    const content = { title: "Grand final on the main stage", body: "Seats open 20:30 · bring your own headset", level: "info" }; // prettier-ignore
    const f = await filled("Dashboard hero", { claim: claim("hero", "announcement", content) });
    const [title] = partsOf(f, "title");
    const body = partsOf(f, "body");
    expect(((title?.size ?? 0) / f.unit).toFixed(2)).toBe("8.00");
    expect(body.map((p) => (p.size / f.unit).toFixed(2))).toContain("4.00");
    expect(f.problems).toEqual([]);
    expect(f.whole).toBe(true);
  });

  it("scales an announcement in the rail to the box", async () => {
    const content = { title: "Dinner is served", body: "Café, until 19:15", level: "info" };
    const f = await filled("Pulse rail", { claim: claim("rail", "announcement", content) });
    balanced(f, "the rail's announcement");
    const [title] = partsOf(f, "title");
    expect((title?.size ?? 0) / f.unit).toBeGreaterThanOrEqual(7);
  });

  it.each<Box>(["Pulse hero", "Pulse rail", "Dashboard box", "Dashboard hero"])(
    "balances the food box in the %s",
    async (box) => {
      const f = await filled(box, { entry: VIEWS.food() });
      balanced(f, box);
      expect(f.whole, "nothing runs out of the box").toBe(true);
      // The order's pizzeria is drawn, and nothing lies under the QR to join.
      expect(partsOf(f, "name").length).toBeGreaterThan(0);
      const [code] = partsOf(f, "code");
      const under = f.parts.filter(
        (p) =>
          code !== undefined &&
          p !== code &&
          Math.min(p.right, code.right) - Math.max(p.left, code.left) > 1 &&
          Math.min(p.bottom, code.bottom) - Math.max(p.top, code.top) > 1,
      );
      expect(under.map((p) => p.classes)).toEqual([]);
    },
  );

  it.each<Box>(["Pulse hero", "Pulse rail", "Dashboard box", "Dashboard hero"])(
    "sets each trend arrow beside its number at its size in the %s",
    async (box) => {
      const f = await filled(box, { entry: VIEWS.stats() });
      balanced(f, box);
      const numbers = partsOf(f, "big");
      const arrows = f.parts.filter((p) => p.classes.includes("lanstage-widget__trend--"));
      expect(arrows).toHaveLength(2);
      for (const arrow of arrows) {
        // Its number: the nearest on its line to its left.
        const number = numbers
          .filter((n) => n.bottom > arrow.top && n.top < arrow.bottom && n.right <= arrow.left)
          .sort((a, b) => b.right - a.right)[0];
        expect(number, "a number on the arrow's line").toBeDefined();
        const n = number as Part;
        expect(arrow.size / n.size, "the arrow's size to its number's").toBeGreaterThanOrEqual(0.4);
        expect((arrow.left - n.right) / n.size, "the gap to its number").toBeLessThanOrEqual(0.3);
      }
    },
  );
});
