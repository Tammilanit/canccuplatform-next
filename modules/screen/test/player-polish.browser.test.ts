/// <reference lib="dom" />
/**
 * The redesign's polish on every widget in every theme (#1088; docs/design/screen-redesign/
 * r2-style.md, Boxes, Text and glow): a box is a tinted gradient with a border of the primary and a
 * soft glow, and its heading glows. The demo presets that draw their own boxes (Arcade, Esports,
 * Level up, Terminal) carry it through their own tokens and keep their character; Arcade's boxes
 * stay opaque.
 */
import { afterAll, describe, expect, it } from "vitest";
import { VIEWS, inBox, poolEntry, start, stop } from "./box-fill-kit.js";
import { plainCss, presetCss, synthwaveCss } from "./player-browser.js";

const browser = await start();
afterAll(stop);

const PRESETS: [string, () => Promise<string>][] = [
  ["the default look", () => plainCss()],
  ["default", () => presetCss("default")],
  ["daylight", () => presetCss("daylight")],
  ["cozy-lan", () => presetCss("cozy-lan")],
  ["synthwave", () => synthwaveCss()],
  ["arcade", () => presetCss("arcade", ["arcade.css"])],
  ["esports", () => presetCss("esports", ["esports.css"])],
  ["terminal", () => presetCss("terminal", ["theme.css"])],
  ["level-up", () => presetCss("level-up", ["base.css", "cards.css", "widgets.css"])],
];

interface Look {
  image: string;
  colour: string;
  shadow: string;
  border: string;
  plainBorder: string;
  heading: string;
  clip: string;
}

const lookOf = (css: string, entry: Record<string, unknown>): Promise<Look> =>
  inBox(
    "Dashboard box",
    { entry },
    (page) =>
      page.evaluate(() => {
        const box = document.querySelector<HTMLElement>(
          ".lanstage-region--right_now > .lanstage-widget",
        );
        if (box === null) throw new Error("no box");
        const heading = box.querySelector<HTMLElement>(".lanstage-widget__title");
        // The theme's own border colour, resolved the way the box's would be.
        const probe = document.createElement("i");
        probe.style.color = "var(--lanstage-color-border)";
        document.body.append(probe);
        const plainBorder = getComputedStyle(probe).color;
        probe.remove();
        const s = getComputedStyle(box);
        return {
          image: s.backgroundImage,
          colour: s.backgroundColor,
          shadow: s.boxShadow,
          border: s.borderTopColor,
          plainBorder,
          heading: heading === null ? "" : getComputedStyle(heading).textShadow,
          clip: s.clipPath,
        };
      }),
    css,
  );

/**
 * Whether a computed shadow list holds a soft one, a blur radius above zero; `inset` asks for one
 * inside the box, the only glow a box cut by its own `clip-path` (Esports' slabs) still shows.
 */
const soft = (shadow: string, inset = false): boolean =>
  shadow
    .split(/,(?![^(]*\))/)
    .some(
      (one) =>
        (!inset || one.includes("inset")) &&
        Number(/-?[\d.]+px -?[\d.]+px ([\d.]+)px/.exec(one)?.[1] ?? 0) > 0,
    );

describe.skipIf(browser === undefined)("the polish", { timeout: 300_000 }, () => {
  for (const [name, css] of PRESETS) {
    it(`${name}: a tinted gradient box, a primary border, a soft glow, a glowing heading`, async () => {
      for (const entry of [VIEWS.stats(), poolEntry("voice_rooms", 3)]) {
        const look = await lookOf(await css(), entry);
        expect(look.image, "the box's fill").toContain("linear-gradient");
        const cut = look.clip !== "none";
        expect(soft(look.shadow, cut), `the box's glow: ${look.shadow}`).toBe(true);
        expect(look.border, "the box's border takes the primary").not.toBe(look.plainBorder);
        expect(soft(look.heading), `the heading's glow: ${look.heading}`).toBe(true);
        if (name === "arcade")
          expect(look.colour, "Arcade's boxes stay opaque").not.toMatch(/rgba|\/ 0?\.\d/);
      }
    });
  }
});
