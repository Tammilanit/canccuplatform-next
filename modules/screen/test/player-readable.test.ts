import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (file: string) =>
  readFileSync(new URL(`../player/src/${file}`, import.meta.url), "utf8");
const css = read("screen.css");
/** The built-in look's sheets: the frame and unit, each widget's look, the claims. */
const SHEETS = [
  "screen.css",
  "widgets.css",
  "games.css",
  "pops.css",
  "logo.css",
  "rail.css",
  "food.css",
  "claims.css",
  "overlay.css",
  "announce.css",
  "announce-box.css",
  "box-fill.css",
  "sparse-lists.css",
] as const;
const looks = SHEETS.map(read).join("\n");
/** The rules alone: the comments name what the rules must not hold. */
const rules = looks.replace(/\/\*[\s\S]*?\*\//g, "");

describe("the screen's stylesheet", () => {
  it("sizes all text relative to the layout's short side, at least 2.6 % of it (readable at 20 m)", () => {
    // theming.md, Advanced mode: under 2.5 % of the screen height (27 px at 1080p) is hard to read
    // across a hall. `--lanstage-u` is 1 % of the layout's short side, so 1080p and 4K, landscape and
    // portrait read alike.
    // One line however the formatter breaks a long value.
    const sizes = [...looks.matchAll(/font-size:\s*([^;]+);/g)].map((m) =>
      (m[1] ?? "").replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim(),
    );
    expect(sizes.length).toBeGreaterThan(5);
    for (const size of sizes) {
      // An announcement card may carry `--lanstage-fit` (fit.ts, E17): the stepped size sits inside
      // a `max()` whose floor is the readability floor, so the smallest step still reads.
      // An announcement's `--lanstage-ann-u` is the unit or more: 1 % of the screen's height, also in
      // portrait (announce.css, #780).
      const stepped =
        /^max\(([\d.]+) \* var\(--lanstage-(?:ann-)?u\), calc\(([\d.]+) \* var\(--lanstage-(?:ann-)?u\) \* var\(--lanstage-fit, 1\)\)\)$/.exec(
          size,
        );
      const plain = /^calc\(([\d.]+) \* var\(--lanstage-(?:ann-)?u\)\)$/.exec(size);
      // A size fitted to its box (#980) is capped by the box (`cqh`, `cqw`, a share of its
      // number's `em`), never under its floor in the unit: a small box, or a theme's container
      // inside the widget, shrinks it no further than that.
      const boxed = /^max\(([\d.]+) \* var\(--lanstage-(?:ann-)?u\), (.+)\)$/.exec(size);
      const cap = (boxed?.[2] ?? "")
        .replace(/var\(--lanstage-(?:ann-)?u\)|var\(--lanstage-fit, 1\)|\b(?:min|calc)\(/g, "")
        .replace(/[\d.]+(?:cqh|cqw|em)?/g, "");
      const capped = boxed !== null && /^[\s()*/,]*$/.test(cap) ? boxed : null;
      const found = stepped ?? plain ?? capped;
      expect(found, size).not.toBeNull();
      expect(Number(found?.[1]), size).toBeGreaterThanOrEqual(2.6);
      if (stepped !== null) expect(Number(stepped[2]), size).toBeGreaterThanOrEqual(2.6);
    }
  });

  it("measures its unit on the layout, so a theme's own containers do not shrink the text", () => {
    // A bare `cqmin` would read the nearest container: a theme's widget, if the theme makes it one.
    expect(css).toMatch(/@property --lanstage-u \{[^}]*syntax: "<length>";[^}]*inherits: true;/);
    expect(css).toMatch(/\.lanstage-layout > \* \{\s*--lanstage-u: 1cqmin;\s*\}/);
    // The one-row bands (#779) cap it by the band, read on the band's children: a theme's own
    // container is a child of the band, so it never shrinks the text either.
    const band = String.raw`--lanstage-u: min\(var\(--lanstage-band-u\), 100cqh / 6\.2\)`;
    expect(css).toMatch(new RegExp(`\\[data-role="ticker"\\]\\) > \\* \\{\\s*${band};\\s*\\}`));
    const others = rules.replace(/--lanstage-u: 1cqmin/, "").replace(new RegExp(band), "");
    expect(others).not.toMatch(/--lanstage-(?:ann-)?u:[^;]*\dcq/);
    // Text reads its box (#980) only above a floor in the unit (the sizes' test above); a size
    // that reads a container with no floor would shrink with a theme's own container.
    for (const [, size] of others.matchAll(/font-size:\s*([^;]+);/g)) {
      if (/\dcq(min|w|h|i|b|max)\b/.test(size ?? ""))
        expect(size).toMatch(/^max\(\s*[\d.]+ \* var/);
    }
  });

  it("sits in the platform's base layer, so a theme's CSS overrides it without !important", () => {
    const comment = String.raw`\/\*[\s\S]*?\*\/\s*`;
    const unit = String.raw`@property --lanstage-u \{[^}]*\}\s*`;
    const layered = String.raw`@layer lanstage-base \{[\s\S]*\}\s*$`;
    expect(css).toMatch(new RegExp(`^(${comment})*${unit}(${comment})*${layered}`));
    for (const file of SHEETS.slice(1)) {
      expect(read(file), file).toMatch(new RegExp(`^(${comment})*${layered}`));
    }
    expect(rules).not.toContain("!important");
  });

  it("lets every widget fill its region: no widget rule takes it out of absolute, inset 0", () => {
    // A region is a grid cell with no content height of its own; a widget set back to `relative`
    // (or given its own inset) collapses to its content, and a playlist of absolute media is 0 px.
    const rules = [...looks.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
      selector: (m[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, "").trim(),
      body: m[2] ?? "",
    }));
    // The widget's own rules: those whose subject is the widget, not a part inside it.
    const subjects = (selector: string): string[] => {
      let flat = selector.replace(/\s+/g, " ");
      while (/\([^()]*\)/.test(flat)) flat = flat.replace(/\([^()]*\)/g, "");
      return flat.split(",").map((s) => s.trim());
    };
    const widgetRules = rules.filter((r) =>
      subjects(r.selector).some((s) => /\.lanstage-region ?> ?\.lanstage-widget[^\s>+~]*$/.test(s)),
    );
    expect(widgetRules.some((r) => r.selector.includes("--playlist"))).toBe(true);
    expect(widgetRules.some((r) => r.selector.includes("--embed"))).toBe(true);
    for (const { selector, body } of widgetRules) {
      for (const [, value] of body.matchAll(/(?:^|;)\s*position:\s*([^;]+)/g)) {
        expect(value?.trim(), selector).toBe("absolute");
      }
      if (selector === ".lanstage-region > .lanstage-widget") continue;
      expect(body, selector).not.toMatch(/(?:^|;)\s*(inset|top|right|bottom|left|height):/);
    }
  });

  it("has a look for every ticker appearance and every motion", () => {
    for (const appearance of ["high_contrast", "minimal", "broadcast"]) {
      expect(looks).toContain(`[data-ticker="${appearance}"]`);
    }
    for (const motion of ["moderate", "calm"]) expect(looks).toContain(`[data-motion="${motion}"]`);
  });

  it("colours its text with the theme's tokens, never ui.css's oklab inks (#416)", () => {
    // ui.css's inks are fixed and do not follow a theme's grounds. The rendered readability check,
    // which read only rgb and srgb colours until #549, took one as black and failed every
    // Dashboard shot at 1.44:1.
    expect(rules).not.toMatch(/var\(--lanstage-ink-/);
  });

  it("draws a QR glyph where a mirror's or preview's code has no image, never a blank square (#414)", () => {
    // A session's mirror or preview of a zone gets its check-in widget as a sample without its code
    // (contracts/screen.md, A zone for a session): the zone page (`data-page="zone"`) draws it.
    // A kiosk's code without an image stays blank, so a broken live code never passes for one.
    const rule = /\[data-page="zone"\] \.lanstage-widget__code:not\(\[src\]\)\s*\{([^}]*)\}/.exec(
      rules,
    );
    expect(rules).not.toMatch(/(^|[{},])\s*\.lanstage-widget__code:not\(\[src\]\)/m);
    expect(rule).not.toBeNull();
    const data = /url\("data:image\/svg\+xml,([^"]+)"\)/.exec(rule?.[1] ?? "");
    expect(data).not.toBeNull();
    const svg = decodeURIComponent(data?.[1] ?? "");
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+">/);
    expect(svg).toMatch(/<\/svg>$/);
    // The three finder squares that make it read as a QR at a glance, drawn dark on the white card.
    expect(svg.match(/<path [^>]*fill="#[0-9a-f]{3,6}"/g)?.length).toBeGreaterThanOrEqual(1);
    expect(svg.match(/M\d+ \d+h7v7h-7z/g)?.length).toBe(3);
  });

  it("lets the statistics row take the box's free height, against screen.css's list reset", () => {
    // `.lanstage-widget ul { margin: 0 }` (0,1,1) beat a bare `.lanstage-widget__stats` (0,1,0).
    const rule = /(^|\})\s*\.lanstage-widget \.lanstage-widget__stats\s*\{([^}]*)\}/.exec(rules);
    expect(rule?.[2]).toContain("margin: auto 0;");
    expect(css).toMatch(/\.lanstage-widget ul,[^{]*\{[^}]*margin: 0;/);
  });

  it("keeps a popped photo out of the clear band its rotation marks sit in (change 6)", () => {
    const wall = read("wall.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const band =
      /\.lanstage-region > \.lanstage-widget--photo\s*\{[^}]*padding: [^;]* (calc\([^;]*\));/.exec(
        wall,
      )?.[1];
    expect(band).toBe("calc(7 * var(--lanstage-u))");
    const pop = /\.lanstage-widget__pop\s*\{[^}]*inset: ([^;]*);/.exec(wall)?.[1];
    expect(pop).toBe(`0 0 ${band ?? ""}`);
  });
});

describe("the box's background on older kiosks", () => {
  const screen = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const supports = /@supports\s*\(background:\s*color-mix\([^)]*\)\)\s*\{/.exec(screen);

  it("keeps the plain surface background outside the color-mix @supports block", () => {
    expect(supports).not.toBeNull();
    const at = supports?.index ?? 0;
    const before = screen.slice(0, at);
    const inside = screen.slice(at);
    // The widget's own rule paints the surface plainly, so a browser without color-mix() draws it.
    expect(before).toMatch(
      /\.lanstage-region > \.lanstage-widget \{[^}]*background:\s*var\(--lanstage-color-surface\);/,
    );
    // The var()-bearing color-mix() declaration is only inside the block, never outside it.
    expect(before).not.toMatch(/background:\s*color-mix\(/);
    expect(inside).toMatch(/background:\s*color-mix\([^;]*--lanstage-box-opacity/);
  });
});

describe("the milestone number's glow on older kiosks", () => {
  const celebrate = read("celebrate.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const supports = /@supports\s*\(color:\s*oklch\(from [^{]*\)\s*\{/.exec(celebrate);

  it("keeps the color-mix() glow outside the relative-colour @supports block", () => {
    // A var()-bearing oklch(from …) cannot be dropped at parse time: outside @supports it would
    // leave a kiosk without relative colours with no glow at all instead of the fallback.
    expect(supports).not.toBeNull();
    const at = supports?.index ?? 0;
    const before = celebrate.slice(0, at);
    const inside = celebrate.slice(at);
    expect(before).toMatch(/text-shadow:[^;]*color-mix\(/);
    expect(before).not.toMatch(/oklch\(\s*from/);
    expect(inside).toMatch(/text-shadow:[^;]*oklch\(\s*from/);
  });
});
