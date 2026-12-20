import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The gutters and the header's padding (#900 A, B): read from the player's sheets, as
// player-readable.test.ts reads them; the stack's screenshots measure them drawn (scripts/
// demo-screenshots-looks.mjs).
const dir = new URL("../player/src/", import.meta.url);
const read = (file: string) =>
  readFileSync(new URL(file, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const one = (s: string) => s.replace(/\s+/g, " ");
const screen = one(read("screen.css"));

describe("the screen's gutters (#900 A)", () => {
  it("scales the theme's gap and safe inset with the screen, as the type scales", () => {
    // At 4K a 1rem gap was a hairline between two framed boxes: the tokens are 1080p lengths.
    expect(screen).toContain(
      "--lanstage-screen-gap: calc(var(--lanstage-gap) * var(--lanstage-screen-scale, 1));",
    );
    expect(screen).toContain(
      "--lanstage-screen-inset: calc(var(--lanstage-safe-inset) * var(--lanstage-screen-scale, 1));",
    );
    const layout = /\.lanstage-layout \{([^}]*)\}/.exec(screen)?.[1] ?? "";
    expect(layout).toContain("gap: var(--lanstage-screen-gap);");
    expect(layout).toContain("padding: var(--lanstage-screen-inset);");
    expect(layout).toMatch(/transform: translate\( calc\(var\(--lanstage-screen-inset\) \* 0\.25/);
  });

  it("uses the scaled lengths everywhere in the zone's sheets, never the bare tokens", () => {
    // player.css draws the frames (pairing, refused, …), which are no layout of boxes.
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".css") && f !== "player.css")) {
      const rules = read(file)
        .replace(/--lanstage-screen-gap: calc\(var\(--lanstage-gap\)/, "")
        .replace(/--lanstage-screen-inset: calc\(var\(--lanstage-safe-inset\)/, "");
      expect(rules, file).not.toMatch(/var\(--lanstage-(gap|safe-inset)\)/);
    }
  });
});

describe("the header's boxes (#900 B)", () => {
  it("pad their sides as the other boxes do, so the logo and the clock leave the edges", () => {
    const box = /\.lanstage-region > \.lanstage-widget \{([^}]*)\}/.exec(screen)?.[1] ?? "";
    const side =
      /padding: calc\([\d.]+ \* var\(--lanstage-u\)\) calc\(([\d.]+) \* var\(--lanstage-u\)\);/.exec(
        box,
      )?.[1];
    expect(side).toBeDefined();
    const widgets = one(read("widgets.css"));
    const header = /\.lanstage-region\[data-role="header"\] > \.lanstage-widget \{([^}]*)\}/.exec(
      widgets,
    )?.[1];
    // In the screen's unit: the band's own (`--lanstage-u` there) may be smaller (screen.css).
    expect(header).toContain(`padding: 0 calc(${side ?? ""} * var(--lanstage-band-u));`);
  });
});
