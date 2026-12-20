/// <reference lib="dom" />
/**
 * The logo's plate (contracts/theming.md, Brand kit; #1327): its padding comes on top of the
 * logo's height, and the largest still stays inside the shortest bands (the header, a short card),
 * as the image's `max-height` and the widget's flex shrink it there.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, entrancesDone, launch, screenPage, tick } from "./player-browser.js";

interface Region {
  id: string;
  role: string | null;
  widgets: { widget: string; view: Record<string, unknown> }[];
  order: number[];
  rotation: string;
}
type State = { time: string; regions: Region[] };
const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as { landscape: State; portrait: State };
const LOGO = `data:image/svg+xml;base64,${Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="#b98cff"/></svg>',
).toString("base64")}`;
/** The theme's largest plate (theming's logo-plate.ts): a light, rounded plate, padding 0.25. */
const PLATE =
  ":root{--lanstage-logo-plate:#f7f7f8;--lanstage-logo-plate-radius:8px;--lanstage-logo-plate-padding:0.25}";

const browser = await launch();
afterAll(async () => {
  await browser?.close();
});

const CASES: ["landscape" | "portrait", [number, number], string][] = [
  ["landscape", [1920, 1080], "header"],
  ["landscape", [1920, 1080], "venue_rail-2"],
  ["portrait", [1080, 1920], "right_now"],
];

describe.skipIf(browser === undefined)("the logo's plate", { timeout: 60_000 }, () => {
  it.each(CASES)(
    "stays inside the %s screen's %j %s box at its largest",
    async (kind, size, box) => {
      if (browser === undefined) return;
      const state = structuredClone(STATES[kind]);
      const header = state.regions.find((r) => r.widgets.some((w) => w.widget === "logo"));
      const logo = header?.widgets.find((w) => w.widget === "logo");
      if (header === undefined || logo === undefined) throw new Error("no logo in the fixture");
      logo.view = { ...logo.view, url: LOGO };
      const region = state.regions.find((r) => r.id === box) as Region;
      if (region !== header) {
        header.widgets = header.widgets.filter((w) => w !== logo);
        header.order = header.widgets.map((_, i) => i);
        Object.assign(region, { widgets: [logo], order: [0], rotation: "sequence" });
      }
      const page = await screenPage(browser, await bundle(), size, Date.parse(state.time), PLATE);
      try {
        await draw(page, state);
        await page.waitForTimeout(800);
        await tick(page, 0);
        const out = await page.$eval(`.lanstage-region--${box}`, (r) => {
          const image = r.querySelector(".lanstage-widget--logo .lanstage-widget__image");
          if (image === null) return "no image";
          // Against the widget, which a slide's transition moves with the image, and the widget
          // against the region's height.
          const box = (image.parentElement as HTMLElement).getBoundingClientRect();
          const b = image.getBoundingClientRect();
          const pad = parseFloat(getComputedStyle(image).paddingTop);
          return {
            pad: pad > 0,
            inside:
              b.top >= box.top - 1 &&
              b.bottom <= box.bottom + 1 &&
              box.height <= r.getBoundingClientRect().height + 1,
          };
        });
        expect(out).toEqual({ pad: true, inside: true });
      } finally {
        await page.close();
      }
    },
  );
});
