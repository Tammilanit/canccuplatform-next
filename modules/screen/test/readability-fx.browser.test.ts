/// <reference lib="dom" />
/**
 * The shots' readability check (test/stack/readability.mjs) and a value mid change effect: a clock
 * whose minute turned during the shot flaps its new time in (motion.ts, `lanstage-fx--flap`, 600 ms
 * from `scaleY(0.1)`), and that frame read as text cut off by its box
 * (tourney-last-call-final, #1326).
 */
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./player-browser.js";
import { collectSamples } from "./stack/readability.mjs";

const browser = await launch();
afterAll(async () => {
  await browser?.close();
});

/** The text of `html` the check finds cut off, in a box that clips it. */
async function cut(html: string): Promise<string[]> {
  if (browser === undefined) throw new Error("no browser");
  const page = await browser.newPage({ viewport: { width: 800, height: 400 } });
  try {
    await page.setContent(
      `<style>body{margin:0;background:#000;color:#fff;font:60px/72px sans-serif}` +
        `.box{margin:100px;height:80px;overflow:hidden}` +
        `.turning{display:inline-block;transform-origin:50% 0;transform:scaleY(0.1)}</style>` +
        `<div class="box"><p style="margin:0">${html}</p></div>`,
    );
    const { samples } = await page.evaluate(collectSamples);
    return samples.filter((s) => s.clipped).map((s) => s.text);
  } finally {
    await page.close();
  }
}

describe.skipIf(browser === undefined)("a value mid change effect in the readability check", () => {
  it("is not cut while its flap plays", async () => {
    expect(await cut('<span class="turning lanstage-fx lanstage-fx--flap">11:30</span>')).toEqual(
      [],
    );
  });

  it("is still cut when squashed so with no change effect playing", async () => {
    expect(await cut('<span class="turning">11:30</span>')).toEqual(["11:30"]);
  });
});
