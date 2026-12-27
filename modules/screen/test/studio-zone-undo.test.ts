// @vitest-environment happy-dom
/** The zone editor's widget remove (#1603): only the page changes until Save, so it goes at once
 * and Undo, in the shell's undo bar, puts the same row back at its place. */
import type { HTMLButtonElement, HTMLElement } from "happy-dom";
import { describe, expect, it, vi } from "vitest";
import { document, open, t, zone } from "./studio-zone-page.js";

describe("a widget removed in the zone editor", () => {
  it("puts a removed widget back at its place on Undo, until Save (#1603)", async () => {
    const { region } = await open(zone());
    const names = () =>
      [...region("venue_rail").querySelectorAll(".lanstage-studio-widget__name")].map((n) =>
        n.textContent.trim(),
      );
    const before = names();
    (region("venue_rail").querySelector('[data-widget-move="remove"]') as HTMLElement).click();
    expect(names()).toEqual(before.slice(1));
    const bar = document.querySelector(".lanstage-undo") as HTMLElement;
    expect(bar.querySelector(".lanstage-undo__text")?.textContent).toBe(t("widget.removed"));
    // Said in the live region the page holds from the start (#1650).
    const said = document.querySelector('.lanstage-undo-region [role="status"]');
    expect(said?.textContent).toBe(t("widget.removed"));
    (bar.querySelector("button") as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(names()).toEqual(before);
    });
  });
});
