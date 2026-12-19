import type { Page } from "playwright-core";
import { describe, expect, it, vi } from "vitest";
import { EXTRA_CHECKS } from "./stack/handed-extra.mjs";
import { TOURNEY_CHECKS } from "./stack/handed-tourney.mjs";

// screens.mjs calls each view's check as `(page, theme)` (#1112): a check whose second parameter
// means something else must not take the theme for it.
describe("the handed views' checks, called as the shots run calls them", () => {
  it("look for the tournament on the whole stage, not under the theme's name", async () => {
    const views = Object.keys(TOURNEY_CHECKS).filter((v) => !v.includes("footage"));
    expect(views.length).toBeGreaterThan(0);
    for (const view of views) {
      const waitForFunction = vi.fn<(fn: unknown, scope: unknown) => Promise<void>>(() =>
        Promise.resolve(),
      );
      const $$eval = vi.fn<(sel: string) => Promise<never[]>>(() => Promise.resolve([]));
      // The stage's body, for what it draws past its foot (pastFoot): none in this page.
      const $ = vi.fn<(sel: string) => Promise<null>>(() => Promise.resolve(null));
      const check = EXTRA_CHECKS[view];
      expect(check, view).toBeDefined();
      await check?.({ waitForFunction, $$eval, $ } as unknown as Page, "default");
      // The last call's box stage plays in the hero (#1184, r5-09b); every other on the stage.
      const scope = view === "tourney-last-call-box" ? ".lanstage-region--hero" : ".lanstage-region--_full"; // prettier-ignore
      expect(waitForFunction.mock.calls[0]?.[1], view).toBe(scope);
      expect($$eval.mock.calls[0]?.[0], view).toBe(`${scope} .lanstage-widget__tourney *`);
      expect($.mock.calls[0]?.[0], view).toBe(`${scope} .lanstage-widget__tourney-body`);
    }
  });
});
