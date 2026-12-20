/// <reference lib="dom" />
/**
 * The tournament shots' "taller than its stage" (test/stack/handed-tourney.mjs, pastFoot): what a
 * frame draws past its stage's foot, measured from its parts' boxes and lines, never the body's
 * `scrollHeight`, which held a card's mid-rise place after it came to rest (#1326). That stale
 * overflow showed only in the player's own frame on the stack, not in a bare page, so these cases
 * hold the measure itself.
 */
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { launch } from "./player-browser.js";
import { pastFoot, tallBody } from "./stack/handed-tourney.mjs";

const browser = await launch();
afterAll(async () => {
  await browser?.close();
});

const STAGE = "#body{height:200px;display:flex;flex-direction:column;font:20px/24px sans-serif}";

/** What `pastFoot` finds in a page holding `html` as the stage's body. */
async function over(html: string, css = ""): Promise<string[]> {
  if (browser === undefined) throw new Error("no browser");
  const page: Page = await browser.newPage();
  try {
    await page.setContent(`<style>${STAGE}${css}</style><div id="body">${html}</div>`);
    return await page.$eval("#body", pastFoot);
  } finally {
    await page.close();
  }
}

describe.skipIf(browser === undefined)("what a frame draws past its stage's foot", () => {
  it("is nothing when its parts end inside the stage", async () => {
    expect(await over('<p class="a" style="margin:0;height:150px">Nova</p>')).toEqual([]);
  });

  it("names a part that ends past the foot, and by how far", async () => {
    expect(await over('<p class="card" style="margin:0;flex:none;height:230px">Nova</p>')).toEqual([
      "card 30",
    ]);
  });

  it("names a line of text that runs past its own box and the foot", async () => {
    const lines = Array.from({ length: 12 }, (_, i) => `Line ${String(i)}`).join("\n");
    const found = await over(`<p class="lines" style="margin:0;height:40px;white-space:pre-line">${lines}</p>`); // prettier-ignore
    // 12 lines of 24 px from the stage's top: the last ends some 88 px past its 200.
    expect(found).toHaveLength(1);
    expect(Number(/^lines (\d+)$/.exec(found[0] ?? "")?.[1])).toBeGreaterThan(80);
  });

  it("leaves out what a clipping part hides", async () => {
    const tall = '<span class="row" style="display:block;height:400px">Nova</span>';
    expect(
      await over(`<div class="panel" style="height:150px;overflow:hidden">${tall}</div>`),
    ).toEqual([]);
  });

  // #1344: the fit check still fails a frame that really is taller than its stage.
  it("fails the frame whose card really runs past its stage", async () => {
    if (browser === undefined) throw new Error("no browser");
    const page: Page = await browser.newPage();
    try {
      await page.setContent(
        `<style>.lanstage-widget__tourney-body{height:200px;display:flex;flex-direction:column}</style>` +
          `<div class="frame"><div class="lanstage-widget__tourney-body"><p class="card" style="margin:0;flex:none;height:260px">Nova</p></div></div>`,
      );
      expect(await tallBody(page, ".frame", "the frame")).toEqual([
        "the frame: taller than its stage (past its foot: card 60)",
      ]);
    } finally {
      await page.close();
    }
  });
});
