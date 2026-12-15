/// <reference lib="dom" />
/**
 * The motion levels look clearly apart (#1183, clips 01–04; contracts/theming.md, Motion
 * vocabulary): on the same still screen, calm runs fewer animations than lively and lively fewer
 * than party, not only the same ones at another pace. Calm drifts the stage; lively adds the
 * stage's beat; party adds the boxes' breath on that beat. The Pulse with no change to show.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, screenPage, synthwaveCss } from "./player-browser.js";

interface State {
  time: string;
  display: Record<string, unknown>;
}
const PULSE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    landscape: State;
  }
).landscape;

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** The names of the animations running on the still screen at `level`. */
async function running(level: string): Promise<Set<string>> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const now = Date.now();
  const state = { ...structuredClone(PULSE), time: new Date(now).toISOString() };
  state.display = { ...state.display, motion_level: level };
  const page = await screenPage(browser, code, [1920, 1080], now, await synthwaveCss());
  try {
    await draw(page, state);
    const names = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === "running" && a instanceof CSSAnimation)
        .map((a) => (a as CSSAnimation).animationName),
    );
    return new Set(names);
  } finally {
    await page.close();
  }
}

describe.skipIf(browser === undefined)("the motion levels", () => {
  it("run a different set of animations each, calm the fewest and party the most", async () => {
    const [calm, lively, party] = [await running("calm"), await running("lively"), await running("party")]; // prettier-ignore
    const within = (a: Set<string>, b: Set<string>) => [...a].every((n) => b.has(n));
    expect(calm.size).toBeGreaterThan(0);
    expect(within(calm, lively) && lively.size > calm.size, `${[...calm].join()} | ${[...lively].join()}`).toBe(true); // prettier-ignore
    expect(within(lively, party) && party.size > lively.size, `${[...lively].join()} | ${[...party].join()}`).toBe(true); // prettier-ignore
  });
});
