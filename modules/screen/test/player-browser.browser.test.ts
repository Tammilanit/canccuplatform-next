/// <reference lib="dom" />
/**
 * The browser tests' own helpers, where a wrong one would make the tests flaky rather than wrong.
 */
import { afterAll, describe, expect, it } from "vitest";
import { entrancesDone, launch } from "./player-browser.js";

const browser = await launch();
afterAll(async () => {
  await browser?.close();
});

describe.skipIf(browser === undefined)("entrancesDone", { timeout: 20_000 }, () => {
  it("ends when an entrance is cut short, as a roll is when its class goes (#1126)", async () => {
    if (browser === undefined) throw new Error("no browser");
    const page = await browser.newPage();
    try {
      await page.setContent(`<style>
        @keyframes in { from { opacity: 0 } }
        .in { animation: in 2s }
        .loop { animation: in 1s infinite }
      </style><p class="in">cut</p><p class="in">whole</p><p class="loop">loop</p>`);
      // motion.ts takes a roll's class away on a timer, which may fire before the roll's own end.
      await page.evaluate(() => {
        setTimeout(() => document.querySelector(".in")?.classList.remove("in"), 100);
      });
      await expect(entrancesDone(page)).resolves.toBeUndefined();
      const left = await page.evaluate(() =>
        document.getAnimations().map((a) => `${(a as CSSAnimation).animationName} ${a.playState}`),
      );
      expect(left).toEqual(["in running"]);
    } finally {
      await page.close();
    }
  });
});
