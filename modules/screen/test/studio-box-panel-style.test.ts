/**
 * The zone editor's box panel has no box in a box (#1699): its widget rows are divided by lines,
 * not framed; a widget's settings (the photo wall, the graph, the tournament) are a subheading
 * over a line, not a fieldset's frame; and a row's seconds start with no stray dot when they wrap.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { graphPart } from "../src/studio/graph-settings.js";
import { translator } from "../src/studio/messages.js";
import { tourneyPart } from "../src/studio/tourney-settings.js";
import type { ViewContext } from "../src/studio/views.js";
import { photoWallPart } from "../src/studio/widget-settings.js";

const css = readFileSync(new URL("../static/studio-zone.css", import.meta.url), "utf8");
const rule = (selector: string): string => {
  const at = css.indexOf(`\n${selector} {`);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
};

describe("the box panel's rows and groups", () => {
  it("divides the widget rows with a line instead of framing each", () => {
    const row = rule(".lanstage-studio-widget");
    expect(row).toContain("border-bottom:");
    expect(row).not.toMatch(/\n\s*border:|border-radius|background:/);
  });

  it("puts no dot before a row's seconds", () => {
    expect(css).not.toContain(".lanstage-studio-widget__meta::before");
  });

  it("draws each widget's settings as a subheading over a line, in the shared style", () => {
    const group = rule(".lanstage-studio-wall");
    expect(group).toContain("border: 0;");
    expect(group).toContain("border-top: var(--lanstage-border-width) solid var(--lanstage-color-border);");
    const c: ViewContext = {
      t: translator("en"),
      rights: new Set(),
      nowMs: 0,
      timeZone: "UTC",
      startUrl: null,
    };
    const entries = [
      { widget: "photo" },
      { widget: "activity_graph" },
      { widget: "leaderboard" },
    ];
    for (const html of [
      String(photoWallPart(c, "hero", entries)),
      String(graphPart(c, "hero", entries)),
      String(tourneyPart(c, "hero", entries, [])),
    ]) {
      expect(html).toMatch(/^<fieldset\s+class="lanstage-studio-wall"/);
    }
  });
});
