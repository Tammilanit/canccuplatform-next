/// <reference lib="dom" />
/**
 * The redesign's polish on every widget in every theme (#1088; docs/design/screen-redesign/
 * r2-style.md, Boxes, Text and glow): a box is a tinted gradient with a border of the primary and a
 * soft glow, and its heading glows. The demo presets that draw their own boxes (Arcade, Esports,
 * Level up, Terminal) carry it through their own tokens and keep their character; Arcade's boxes
 * stay opaque.
 */
import { afterAll, describe, expect, it } from "vitest";
import { VIEWS, entry, inBox, poolEntry, start, stop } from "./box-fill-kit.js";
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

/**
 * The polish's knobs (#1592; contracts/theming.md, Box looks): the theme's token CSS sets how
 * strong the glow and the tint are; their low ends draw no glow and no tint, their high ends both
 * stronger than the default look. Opaque boxes are the box opacity 1 (theming's token CSS).
 */
describe.skipIf(browser === undefined)("the polish's knobs", { timeout: 300_000 }, () => {
  /** A computed colour's alpha: `rgba(r, g, b, a)`, `color(srgb r g b / a)`, else opaque. */
  const alpha = (colour: string): number => {
    const slash = /\/\s*([\d.]+)\s*\)$/.exec(colour);
    if (slash !== null) return Number(slash[1]);
    const parts = /^rgba\(([^)]*)\)$/.exec(colour)?.[1]?.split(",");
    return parts === undefined ? 1 : Number(parts[3]);
  };
  const COLOUR = /(?:rgba?|color)\([^)]*\)/g;
  /** The highest alpha among a computed shadow list's or gradient's colours (0 for none). */
  const most = (value: string): number =>
    Math.max(0, ...[...value.matchAll(COLOUR)].map((m) => alpha(m[0])));
  const knobs = (vars: string) => `:root{${vars}}`;

  for (const [name, css] of [
    ["the default look", plainCss],
    ["synthwave", synthwaveCss],
  ] as const) {
    it(`${name}: glow and tint off at their low end, stronger at their high end`, async () => {
      const entry = VIEWS.stats();
      const base = await lookOf(await css(), entry);
      const off = await lookOf(
        await css(knobs("--lanstage-polish-glow-strength:0;--lanstage-polish-tint-strength:0")),
        entry,
      );
      const strong = await lookOf(
        await css(knobs("--lanstage-polish-glow-strength:1.6;--lanstage-polish-tint-strength:2")),
        entry,
      );
      expect(most(off.shadow), `no glow: ${off.shadow}`).toBe(0);
      expect(most(off.heading), `no heading glow: ${off.heading}`).toBe(0);
      expect(most(off.image), `no tint: ${off.image}`).toBe(0);
      expect(most(strong.shadow)).toBeGreaterThan(most(base.shadow));
      expect(most(strong.heading)).toBeGreaterThan(most(base.heading));
      expect(most(strong.image)).toBeGreaterThan(most(base.image));
    });
  }

  /**
   * Synthwave's own glows (synthwave.css): the announcement's frame and headline, the big numbers
   * (the header's clock; the countdown shares its rule) and the ticker's edge.
   */
  const glowsOf = (css: string) =>
    inBox(
      "Dashboard box",
      { entry: entry("announcement", { title: "Doors open", body: "Bring your ticket.", level: "info" }) }, // prettier-ignore
      (page) =>
        page.evaluate(() => {
          const style = (selector: string, prop: "boxShadow" | "textShadow") => {
            const el = document.querySelector<HTMLElement>(selector);
            if (el === null) throw new Error(`no ${selector}`);
            return getComputedStyle(el)[prop];
          };
          const box = ".lanstage-region--right_now > .lanstage-widget--announcement";
          return {
            "announcement frame": style(box, "boxShadow"),
            "announcement headline": style(`${box} .lanstage-widget__title`, "textShadow"),
            clock: style(".lanstage-widget--clock", "textShadow"),
            ticker: style(".lanstage-widget--ticker", "boxShadow"),
          };
        }),
      css,
    );

  it("synthwave: Glow None leaves no glow on the announcement, the big numbers or the ticker", async () => {
    const base = await glowsOf(await synthwaveCss());
    const none = await glowsOf(await synthwaveCss(knobs("--lanstage-polish-glow-strength:0")));
    for (const [part, shadow] of Object.entries(base))
      expect(most(shadow), `${part} glows by default: ${shadow}`).toBeGreaterThan(0);
    for (const [part, shadow] of Object.entries(none))
      expect(most(shadow), `${part} at Glow None: ${shadow}`).toBe(0);
  });
});
