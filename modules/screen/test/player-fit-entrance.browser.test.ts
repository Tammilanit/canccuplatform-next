/// <reference lib="dom" />
/**
 * A list fitted while its box comes in (#1188): Arcade's entrance draws a new box at
 * `scale(0.94)` (screen.css), and the fit runs in the same tick as the draw. Its plan must be the
 * one the box gets unscaled, or names measured 6 % narrower than drawn end cut in "…" once the
 * entrance is over (the stack's guard, arcade 2560 × 1440 fit-preset-board-90-nick).
 */
import { afterAll, describe, expect, it } from "vitest";
import { inBox, start, stop } from "./box-fill-kit.js";
import type { State } from "./box-fill-kit.js";
import { tick } from "./player-browser.js";
import { NICK, fitEntry } from "./stack/fit-sweep.mjs";

const browser = await start();
afterAll(stop);

const GEOMETRY =
  ":root{--lanstage-radius:14px;--lanstage-border-width:2px;--lanstage-gap:1rem;--lanstage-safe-inset:48px}";

/** The motion pack `pack` on the zone's display: the entrance it draws a new box with. */
const packed = (pack: string) => (state: State) => {
  const display = state.display as { motion_style: Record<string, unknown> };
  display.motion_style = { ...display.motion_style, pack };
};

/** The leaderboard's plan as fitted, and its names still too wide, once the entrance is over. */
const planOf = (pack: string) =>
  inBox(
    "Dashboard box",
    { entry: fitEntry("leaderboard", 90, NICK) },
    async (page) => {
      // Past the entrance (its fade is the level's, under 2 s), then a tick, as the screen's timer.
      await page.waitForTimeout(2500);
      await tick(page, 0);
      return page.evaluate(() => {
        const box = document.querySelector<HTMLElement>(".lanstage-region--right_now > .lanstage-widget--leaderboard"); // prettier-ignore
        if (box === null) throw new Error("no leaderboard");
        const names = [...box.querySelectorAll<HTMLElement>(".lanstage-widget__row:not([data-fit-away]) .lanstage-widget__name")]; // prettier-ignore
        const cut = names.filter((n) => {
          const range = document.createRange();
          range.selectNodeContents(n);
          return n.getClientRects().length > 0 && range.getBoundingClientRect().width > n.clientWidth + 1; // prettier-ignore
        });
        return {
          scaled: Math.abs(box.getBoundingClientRect().width - box.offsetWidth) > 1,
          step: box.style.getPropertyValue("--lanstage-fit-step"),
          columns: box.style.getPropertyValue("--lanstage-fit-cols"),
          pages: box.dataset.fitPages,
          more: box.dataset.fitMore,
          cut: cut.map((n) => n.textContent),
        };
      });
    },
    GEOMETRY,
    packed(pack),
  );

describe.skipIf(browser === undefined)(
  "a list fitted during its entrance",
  { timeout: 60_000 },
  () => {
    it("gets the plan it gets with no scale, so no name ends cut after Arcade's entrance", async () => {
      const plain = await planOf("standard");
      const arcade = await planOf("arcade");
      expect(arcade.scaled).toBe(false);
      expect(plain.cut).toEqual([NICK]);
      expect(arcade).toEqual(plain);
    });
  },
);
