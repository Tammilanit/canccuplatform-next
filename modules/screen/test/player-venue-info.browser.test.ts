/// <reference lib="dom" />
/**
 * The venue card's Wi-Fi in the narrow part of a split rail (#985), in Chromium, where the widths
 * are real: guests type the network's name and password, so neither is ever cut. A long one is
 * drawn smaller, never under the readability floor, and past it takes lines of its own.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, fontFace, launch, screenPage, tick } from "./player-browser.js";

const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as {
  landscape: {
    time: string;
    regions: { id: string; order: number[]; widgets: { view: Record<string, unknown> }[] }[];
  };
};

/**
 * One font on every machine: the card's `system-ui` is a different face on the CI runner than in
 * the Playwright image, wide enough there to wrap a name that fits here at a step.
 */
const FONT = fontFace("level-up", "exo-2-500.woff2", "t-body").then(
  (face) => `${face}:root{--lanstage-font-body:"t-body";--lanstage-font-heading:"t-body";--lanstage-font-display:"t-body"}`,
); // prettier-ignore

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** The fixture's split venue rail with the card alone, its Wi-Fi as given; what each text shows. */
async function wifiOf(wifi: Record<string, unknown>) {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(STATES.landscape);
  const rail = state.regions.find((r) => r.id === "venue_rail");
  const card = rail?.widgets[0];
  if (rail === undefined || card === undefined) throw new Error("the fixture has no venue card");
  rail.widgets = [{ ...card, view: { ...card.view, wifi: [{ note: null, ...wifi }] } }];
  rail.order = [0];
  const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), await FONT);
  await draw(page, state);
  await page.waitForTimeout(300);
  await tick(page, 0);
  const drawn = await page.$eval(".lanstage-widget--venue_info", (box) => {
    // The look's unit as the card resolves it (screen.css).
    const probe = document.createElement("div");
    probe.style.width = "calc(100 * var(--lanstage-u))";
    box.append(probe);
    const unit = probe.getBoundingClientRect().width / 100;
    probe.remove();
    const outer = box.getBoundingClientRect();
    return [".lanstage-widget__name", ".lanstage-widget__password"].map((sel) => {
      const el = box.querySelector<HTMLElement>(sel);
      if (el === null) return null;
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const text = document.createRange();
      text.selectNodeContents(el);
      return {
        text: el.textContent,
        // The whole text across its own box (a glyph's ink may pass a line's height), and that
        // box inside the card.
        whole: el.scrollWidth <= el.clientWidth,
        lines: new Set([...text.getClientRects()].map((l) => Math.round(l.top))).size,
        inCard: r.left >= outer.left - 0.5 && r.right <= outer.right + 0.5 && r.bottom <= outer.bottom + 0.5,
        ellipsis: style.textOverflow === "ellipsis" && style.whiteSpace === "nowrap",
        size: parseFloat(style.fontSize) / unit,
      };
    });
  }); // prettier-ignore
  await page.close();
  return drawn;
}

describe.skipIf(browser === undefined)("the venue card's Wi-Fi", { timeout: 60_000 }, () => {
  // #1030: the name steps down the type scale (title → row → meta), never between, and never under
  // meta (3.4u, was 2.6u): "demo-guest-network" now takes two lines (the test below), so this
  // name is one that fits at a lower step.
  it("draws a name too long for the line a step smaller, whole and on one line", async () => {
    const [name] = await wifiOf({ ssid: "demo-guest-wifi", password: null });
    expect(name?.text).toBe("demo-guest-wifi");
    expect(name?.whole).toBe(true);
    expect(name?.inCard).toBe(true);
    expect(name?.lines).toBe(1);
    expect(name?.ellipsis).toBe(false);
    expect([4, 3.4].map((n) => n.toFixed(1))).toContain(name?.size.toFixed(1));
  });

  it("keeps a short name at the look's size", async () => {
    const [name] = await wifiOf({ ssid: "demo", password: null });
    expect(name?.whole).toBe(true);
    expect(name?.lines).toBe(1);
    // The type scale's title step (#1030), was 5.1u.
    expect(name?.size).toBeCloseTo(5.5, 1);
  });

  it("gives a name that is too long even at the floor lines of its own, never cut", async () => {
    const ssid = "demo-guest-network-upstairs-5ghz";
    const [name] = await wifiOf({ ssid, password: null });
    expect(name?.text).toBe(ssid);
    expect(name?.whole).toBe(true);
    expect(name?.lines).toBeGreaterThan(1);
    expect(name?.ellipsis).toBe(false);
    expect(name?.inCard).toBe(true);
    expect(name?.size).toBeGreaterThanOrEqual(2.6);
  });

  it("never cuts the password either", async () => {
    const [, password] = await wifiOf({ ssid: "demo", password: "demo-password-for-guests" });
    expect(password?.text).toBe("demo-password-for-guests");
    expect(password?.whole).toBe(true);
    expect(password?.ellipsis).toBe(false);
    expect(password?.inCard).toBe(true);
    expect(password?.size).toBeGreaterThanOrEqual(2.6);
  });
});
