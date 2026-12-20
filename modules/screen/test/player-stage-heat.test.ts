// @vitest-environment happy-dom
// The hype's heat and the Theme studio's preview of the draft's background (#895): the chips How
// busy and Time of day must change the screen preview at once, and the preview must draw the
// draft's own background, its picture at the Studio's draft address included.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { StageLayer, pictureOf, videoOf } from "../player/src/stage.js";
import type { BackdropView, StageLife } from "../player/src/stage.js";

const NOW = Date.parse("2026-03-14T12:10:30Z");
const BACKDROP: BackdropView = { looks: ["glows"], game_art: true, daylight: true, hype: true };
const LIFE: StageLife = { zone: "main", timeZone: "UTC", hype: null };
// A path, not a URL: happy-dom puts its own URL class in place of node's.
const css = readFileSync(
  fileURLToPath(import.meta.url).replace(/test\/[^/]+$/, "player/src/stage-looks.css"),
  "utf8",
);

const stage = (): HTMLElement => document.querySelector(".lanstage-stage") as HTMLElement;
const layers = (): string[] => [...stage().children].map((c) => c.className);

describe("the stage's heat", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    delete document.body.dataset.lanstageScene;
  });

  it("is a layer of its own over the looks and the picture, under the time of day", () => {
    new StageLayer(document.body).apply(undefined, "lively", NOW, BACKDROP, LIFE);
    const order = layers();
    expect(order).toContain("lanstage-stage__heat");
    expect(order.indexOf("lanstage-stage__heat")).toBeGreaterThan(
      order.indexOf("lanstage-stage__look"),
    );
    expect(order.indexOf("lanstage-stage__heat")).toBeGreaterThan(
      order.indexOf("lanstage-stage__backdrop"),
    );
    expect(order.indexOf("lanstage-stage__heat")).toBeLessThan(
      order.indexOf("lanstage-stage__daylight"),
    );
  });

  it("follows the Studio's posted How busy chip on the next draw", () => {
    const layer = new StageLayer(document.body);
    document.body.dataset.lanstageScene = "quiet";
    layer.apply(undefined, "lively", NOW, BACKDROP, LIFE);
    expect(stage().style.getPropertyValue("--lanstage-hype")).toBe("0.1");
    document.body.dataset.lanstageScene = "live";
    layer.apply(undefined, "lively", NOW + 1000, BACKDROP, LIFE);
    expect(stage().style.getPropertyValue("--lanstage-hype")).toBe("1");
    expect(stage().classList.contains("lanstage-stage--hype-live")).toBe(true);
  });

  it("shows no heat where the theme keeps the stage still", () => {
    document.body.dataset.lanstageScene = "live";
    new StageLayer(document.body).apply(
      undefined,
      "lively",
      NOW,
      { ...BACKDROP, hype: false },
      LIFE,
    );
    expect(stage().style.getPropertyValue("--lanstage-hype")).toBe("");
    // Without a hype the heat's opacity falls back to none.
    expect(css).toMatch(/\.lanstage-stage__heat \{[^}]*opacity: calc\(var\(--lanstage-hype, 0\)/);
  });

  it("fades in seconds, never over the looks' 40 s crossfade", () => {
    const rule = /^ {2}\.lanstage-stage__heat \{([^}]*)\}/m.exec(css)?.[1] ?? "";
    expect(rule).toMatch(/background-image:/);
    // The platform's colours only: the box opacity rule holds text over the primary and accent.
    for (const colour of rule.matchAll(/var\(--lanstage-color-([a-z_]+)\)/g)) {
      expect(["primary", "accent"]).toContain(colour[1]);
    }
    const fade = /transition: opacity (\d+(?:\.\d+)?)s/.exec(rule)?.[1];
    expect(Number(fade)).toBeGreaterThan(0);
    expect(Number(fade)).toBeLessThanOrEqual(2);
    expect(rule).not.toMatch(/animation|look-fade/);
  });
});

describe("the draft's own picture in the Studio's preview", () => {
  const hash = "c".repeat(64);

  it("is taken at the Studio's draft address, as a revision's and a preview key's are", () => {
    for (const url of [`/theming/a/${hash}.png`, `/theming/draft/${hash}.png`]) {
      expect(pictureOf({ image_url: url, scrim: 0.6 }), url).toEqual({ url, scrim: 0.6 });
    }
    const video = `/theming/draft/${"e".repeat(64)}.mp4`;
    expect(
      videoOf({ image_url: `/theming/draft/${hash}.webp`, video_url: video, scrim: 0.6 }, "party"),
    ).toBe(video);
  });

  it("refuses any other address", () => {
    for (const url of [
      `/theming/draft/${hash}.gif`,
      `/theming/draft/x/${hash}.png`,
      `https://example.org/theming/draft/${hash}.png`,
      `/theming/drafts/${hash}.png`,
    ]) {
      expect(pictureOf({ image_url: url, scrim: 0.6 }), url).toBeNull();
    }
  });
});
